import { zip } from './zip';

export type XlsxCell = string | number | boolean | Date | null | undefined;

export interface XlsxColumn {
  header: string;
  width?: number;
  /** Excel number format code, e.g. `#,##0.00` or `yyyy-mm-dd`. */
  numFmt?: string;
}

export interface XlsxSheet {
  name: string;
  columns: XlsxColumn[];
  /** Header rows above the data. The last one gets the column headers by default. */
  headerRows?: Array<Array<{ text: string; span?: number }>>;
  rows: XlsxCell[][];
  /** Rows (0-based in `rows`) drawn bold, e.g. group rows and totals. */
  boldRows?: number[];
  /** Outline level per row, for grouped data. */
  outline?: number[];
}

const esc = (s: string) =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    // characters XML 1.0 does not allow
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');

export function colName(i: number): string {
  let s = '';
  for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s;
  return s;
}

/** Excel serial date (1900 date system), in local time. */
function excelDate(d: Date): number {
  const utc = Date.UTC(
    d.getFullYear(),
    d.getMonth(),
    d.getDate(),
    d.getHours(),
    d.getMinutes(),
    d.getSeconds(),
  );
  return utc / 86400000 + 25569;
}

/**
 * Builds an .xlsx file. Styles: 0 normal, 1 header, 2 bold, 3 date, 4+ custom number formats.
 */
export function buildXlsx(sheet: XlsxSheet): Uint8Array {
  const customFmts = [
    ...new Set(sheet.columns.map((c) => c.numFmt).filter((f): f is string => !!f)),
  ];
  const fmtId = (f: string) => 164 + customFmts.indexOf(f);
  // style index per column, for its numbers and dates
  const colStyle = sheet.columns.map((c) => (c.numFmt ? 4 + customFmts.indexOf(c.numFmt) : 0));

  const headerRows: Array<Array<{ text: string; span?: number }>> = sheet.headerRows ?? [
    sheet.columns.map((c) => ({ text: c.header })),
  ];
  const rowsXml: string[] = [];
  const merges: string[] = [];
  let r = 1;
  for (const hr of headerRows) {
    let c = 0;
    const cells: string[] = [];
    for (const h of hr) {
      const span = h.span ?? 1;
      cells.push(`<c r="${colName(c)}${r}" s="1" t="inlineStr"><is><t>${esc(h.text)}</t></is></c>`);
      for (let k = 1; k < span; k++) cells.push(`<c r="${colName(c + k)}${r}" s="1"/>`);
      if (span > 1) merges.push(`${colName(c)}${r}:${colName(c + span - 1)}${r}`);
      c += span;
    }
    rowsXml.push(`<row r="${r}">${cells.join('')}</row>`);
    r++;
  }
  const bold = new Set(sheet.boldRows ?? []);
  sheet.rows.forEach((row, i) => {
    const cells: string[] = [];
    row.forEach((v, c) => {
      const ref = `${colName(c)}${r}`;
      const b = bold.has(i);
      if (v === null || v === undefined || v === '') {
        if (b) cells.push(`<c r="${ref}" s="2"/>`);
        return;
      }
      if (typeof v === 'number' && Number.isFinite(v)) {
        const s = b ? 2 : colStyle[c];
        cells.push(`<c r="${ref}"${s ? ` s="${s}"` : ''}><v>${v}</v></c>`);
      } else if (typeof v === 'boolean') {
        cells.push(`<c r="${ref}" t="b"${b ? ' s="2"' : ''}><v>${v ? 1 : 0}</v></c>`);
      } else if (v instanceof Date && !Number.isNaN(v.getTime())) {
        const s = colStyle[c] || 3;
        cells.push(`<c r="${ref}" s="${s}"><v>${excelDate(v)}</v></c>`);
      } else {
        cells.push(
          `<c r="${ref}" t="inlineStr"${b ? ' s="2"' : ''}><is><t xml:space="preserve">${esc(String(v))}</t></is></c>`,
        );
      }
    });
    const lvl = sheet.outline?.[i];
    rowsXml.push(
      `<row r="${r}"${lvl ? ` outlineLevel="${Math.min(lvl, 7)}"` : ''}>${cells.join('')}</row>`,
    );
    r++;
  });

  const cols = sheet.columns
    .map(
      (c, i) =>
        `<col min="${i + 1}" max="${i + 1}" width="${Math.max(6, Math.round((c.width ?? 100) / 7))}" customWidth="1"/>`,
    )
    .join('');
  const frozen = headerRows.length;
  const sheetXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<sheetPr><outlinePr summaryBelow="0"/></sheetPr>` +
    `<sheetViews><sheetView workbookViewId="0"><pane ySplit="${frozen}" topLeftCell="A${frozen + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` +
    `<cols>${cols}</cols>` +
    `<sheetData>${rowsXml.join('')}</sheetData>` +
    (merges.length
      ? `<mergeCells count="${merges.length}">${merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>`
      : '') +
    `</worksheet>`;

  const numFmts = customFmts.length
    ? `<numFmts count="${customFmts.length}">${customFmts.map((f) => `<numFmt numFmtId="${fmtId(f)}" formatCode="${esc(f)}"/>`).join('')}</numFmts>`
    : '';
  const xfs = [
    `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>`,
    `<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="center" vertical="center"/></xf>`,
    `<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>`,
    `<xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>`,
    ...customFmts.map(
      (f) =>
        `<xf numFmtId="${fmtId(f)}" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>`,
    ),
  ];
  const styles =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${numFmts}` +
    `<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>` +
    `<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>` +
    `<fill><patternFill patternType="solid"><fgColor rgb="FFEFF2F6"/></patternFill></fill></fills>` +
    `<borders count="2"><border/><border><left style="thin"><color rgb="FFC8CDD5"/></left><right style="thin"><color rgb="FFC8CDD5"/></right>` +
    `<top style="thin"><color rgb="FFC8CDD5"/></top><bottom style="thin"><color rgb="FFC8CDD5"/></bottom></border></borders>` +
    `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
    `<cellXfs count="${xfs.length}">${xfs.join('')}</cellXfs>` +
    `</styleSheet>`;

  const name = esc(sheet.name.replace(/[[\]*?/\\:]/g, ' ').slice(0, 31) || 'Sheet1');
  return zip([
    {
      name: '[Content_Types].xml',
      data:
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
        `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
        `<Default Extension="xml" ContentType="application/xml"/>` +
        `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
        `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>` +
        `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
        `</Types>`,
    },
    {
      name: '_rels/.rels',
      data:
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
        `</Relationships>`,
    },
    {
      name: 'xl/workbook.xml',
      data:
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
        `<sheets><sheet name="${name}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      data:
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>` +
        `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
        `</Relationships>`,
    },
    { name: 'xl/worksheets/sheet1.xml', data: sheetXml },
    { name: 'xl/styles.xml', data: styles },
  ]);
}

export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
