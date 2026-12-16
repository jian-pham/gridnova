import type { CellFormat } from '../types/cells';
import { zip, type ZipEntry } from './zip';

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
  /**
   * Formats of single cells (`row` 0-based in `rows`, `col` 0-based). Colors must be
   * `#rgb`, `#rrggbb` or `rgb()`; other CSS colors are left out.
   */
  cellFormats?: Array<{ row: number; col: number; format: CellFormat }>;
  /** Notes (Excel comments) on cells (`row` 0-based in `rows`). */
  notes?: Array<{ row: number; col: number; text: string }>;
  /**
   * Merged cells of the data (`row` and `col` 0-based in `rows`, of `rows` × `cols` cells,
   * at least 2 in all). The value is the one of the top-left cell; the others should be empty.
   */
  merges?: Array<{ row: number; col: number; rows: number; cols?: number }>;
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

const XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`;
const NS_MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const NS_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const NS_PKG_REL = 'http://schemas.openxmlformats.org/package/2006/relationships';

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

/** A CSS color as Excel's ARGB (`FFRRGGBB`), or null when it is not hex or `rgb()`. */
export function toArgb(css: string | undefined): string | null {
  if (!css) return null;
  const s = css.trim().toLowerCase();
  let m = /^#([0-9a-f]{3,4})$/.exec(s);
  if (m) {
    const [r, g, b] = m[1];
    return `FF${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/.exec(s);
  if (m) return `FF${m[1]}`.toUpperCase();
  m = /^rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})/.exec(s);
  if (m) {
    const hex = m
      .slice(1, 4)
      .map((v) => Math.min(255, Number(v)).toString(16).padStart(2, '0'))
      .join('');
    return `FF${hex}`.toUpperCase();
  }
  return null;
}

/**
 * The styles part, shared by every sheet of a workbook. The first cell styles are fixed:
 * 0 normal, 1 header, 2 bold, 3 date; the rest are added as cells need them.
 */
class Styles {
  private readonly fonts = [
    `<font><sz val="11"/><name val="Calibri"/></font>`,
    `<font><b/><sz val="11"/><name val="Calibri"/></font>`,
  ];
  private readonly fills = [
    `<fill><patternFill patternType="none"/></fill>`,
    `<fill><patternFill patternType="gray125"/></fill>`,
    `<fill><patternFill patternType="solid"><fgColor rgb="FFEFF2F6"/></patternFill></fill>`,
  ];
  private readonly numFmts: string[] = [];
  private readonly xfs = [
    `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>`,
    `<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="center" vertical="center"/></xf>`,
    `<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>`,
    `<xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>`,
  ];
  private readonly xfIds = new Map<string, number>([
    ['0|0|0|', 0],
    ['0|1|0|', 2],
    ['14|0|0|', 3],
  ]);

  /** The id of a number format code (custom ids start at 164). */
  numFmt(code: string): number {
    let i = this.numFmts.indexOf(code);
    if (i < 0) i = this.numFmts.push(code) - 1;
    return 164 + i;
  }

  /** The cell style for a number format, a bold row, and a cell's own format. */
  cell(numFmtId: number, bold: boolean, f?: CellFormat): number {
    const color = toArgb(f?.color);
    const fill = toArgb(f?.background);
    const b = bold || !!f?.bold;
    let fontId = b ? 1 : 0;
    if (f?.italic || f?.underline || color) {
      fontId = this.add(
        this.fonts,
        `<font>${b ? '<b/>' : ''}${f?.italic ? '<i/>' : ''}${f?.underline ? '<u/>' : ''}<sz val="11"/>` +
          `${color ? `<color rgb="${color}"/>` : ''}<name val="Calibri"/></font>`,
      );
    }
    const fillId = fill
      ? this.add(
          this.fills,
          `<fill><patternFill patternType="solid"><fgColor rgb="${fill}"/><bgColor indexed="64"/></patternFill></fill>`,
        )
      : 0;
    const align = f?.align ?? '';
    const key = `${numFmtId}|${fontId}|${fillId}|${align}`;
    let id = this.xfIds.get(key);
    if (id === undefined) {
      id = this.xfs.length;
      this.xfIds.set(key, id);
      this.xfs.push(
        `<xf numFmtId="${numFmtId}" fontId="${fontId}" fillId="${fillId}" borderId="0" xfId="0"` +
          `${numFmtId ? ' applyNumberFormat="1"' : ''}${fontId ? ' applyFont="1"' : ''}` +
          `${fillId ? ' applyFill="1"' : ''}` +
          (align ? ` applyAlignment="1"><alignment horizontal="${align}"/></xf>` : '/>'),
      );
    }
    return id;
  }

  private add(list: string[], xml: string): number {
    const i = list.indexOf(xml);
    return i >= 0 ? i : list.push(xml) - 1;
  }

  xml(): string {
    const numFmts = this.numFmts.length
      ? `<numFmts count="${this.numFmts.length}">${this.numFmts.map((f, i) => `<numFmt numFmtId="${164 + i}" formatCode="${esc(f)}"/>`).join('')}</numFmts>`
      : '';
    return (
      `${XML}<styleSheet xmlns="${NS_MAIN}">${numFmts}` +
      `<fonts count="${this.fonts.length}">${this.fonts.join('')}</fonts>` +
      `<fills count="${this.fills.length}">${this.fills.join('')}</fills>` +
      `<borders count="2"><border/><border><left style="thin"><color rgb="FFC8CDD5"/></left><right style="thin"><color rgb="FFC8CDD5"/></right>` +
      `<top style="thin"><color rgb="FFC8CDD5"/></top><bottom style="thin"><color rgb="FFC8CDD5"/></bottom></border></borders>` +
      `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
      `<cellXfs count="${this.xfs.length}">${this.xfs.join('')}</cellXfs>` +
      `</styleSheet>`
    );
  }
}

/** The worksheet part of one sheet, and its notes as Excel cell references. */
function sheetXml(
  sheet: XlsxSheet,
  styles: Styles,
): { xml: string; notes: Array<{ ref: string; row: number; col: number; text: string }> } {
  // number format id per column, for its numbers and dates
  const colFmt = sheet.columns.map((c) => (c.numFmt ? styles.numFmt(c.numFmt) : 0));
  const formats = new Map<string, CellFormat>();
  for (const f of sheet.cellFormats ?? []) formats.set(`${f.row}:${f.col}`, f.format);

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
  const first = r;
  const bold = new Set(sheet.boldRows ?? []);
  // per column, looked up once and in the order the cells first need them (as before)
  const names = sheet.columns.map((_, c) => colName(c));
  const numStyle: number[] = [];
  const dateStyle: number[] = [];
  sheet.rows.forEach((row, i) => {
    const cells: string[] = [];
    const b = bold.has(i);
    // styles as before formats existed: bold rows keep only their bold, dates their format
    const style = (c: number, numFmtId: number, plain: number) => {
      const f = formats.size ? formats.get(`${i}:${c}`) : undefined;
      return f ? styles.cell(numFmtId, b, f) : plain;
    };
    const s = (n: number) => (n ? ` s="${n}"` : '');
    const width = Math.max(
      row.length,
      ...(formats.size ? sheet.columns.map((_, c) => c + 1) : [0]),
    );
    for (let c = 0; c < width; c++) {
      const v = row[c];
      const ref = `${names[c] ?? colName(c)}${r}`;
      if (v === null || v === undefined || v === '') {
        const n = style(c, 0, b ? 2 : 0);
        if (n) cells.push(`<c r="${ref}"${s(n)}/>`);
      } else if (typeof v === 'number' && Number.isFinite(v)) {
        cells.push(
          `<c r="${ref}"${s(style(c, b ? 0 : colFmt[c], b ? 2 : (numStyle[c] ??= styles.cell(colFmt[c] ?? 0, false))))}><v>${v}</v></c>`,
        );
      } else if (typeof v === 'boolean') {
        cells.push(`<c r="${ref}" t="b"${s(style(c, 0, b ? 2 : 0))}><v>${v ? 1 : 0}</v></c>`);
      } else if (v instanceof Date && !Number.isNaN(v.getTime())) {
        const fmt = colFmt[c] || 14;
        cells.push(
          `<c r="${ref}"${s(style(c, fmt, (dateStyle[c] ??= styles.cell(fmt, false))))}><v>${excelDate(v)}</v></c>`,
        );
      } else {
        cells.push(
          `<c r="${ref}" t="inlineStr"${s(style(c, 0, b ? 2 : 0))}><is><t xml:space="preserve">${esc(String(v))}</t></is></c>`,
        );
      }
    }
    const lvl = sheet.outline?.[i];
    rowsXml.push(
      `<row r="${r}"${lvl ? ` outlineLevel="${Math.min(lvl, 7)}"` : ''}>${cells.join('')}</row>`,
    );
    r++;
  });

  for (const m of sheet.merges ?? []) {
    const rows = Math.max(1, m.rows);
    const span = Math.max(1, m.cols ?? 1);
    if (rows * span < 2 || m.row < 0 || m.col < 0) continue;
    const top = first + m.row;
    merges.push(`${colName(m.col)}${top}:${colName(m.col + span - 1)}${top + rows - 1}`);
  }
  const cols = sheet.columns
    .map(
      (c, i) =>
        `<col min="${i + 1}" max="${i + 1}" width="${Math.max(6, Math.round((c.width ?? 100) / 7))}" customWidth="1"/>`,
    )
    .join('');
  const notes = (sheet.notes ?? [])
    .filter((n) => n.text && n.row >= 0 && n.col >= 0)
    .map((n) => ({ ...n, row: first - 1 + n.row, ref: `${colName(n.col)}${first + n.row}` }));
  const frozen = headerRows.length;
  const xml =
    `${XML}<worksheet xmlns="${NS_MAIN}" xmlns:r="${NS_REL}">` +
    `<sheetPr><outlinePr summaryBelow="0"/></sheetPr>` +
    `<sheetViews><sheetView workbookViewId="0"><pane ySplit="${frozen}" topLeftCell="A${frozen + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` +
    `<cols>${cols}</cols>` +
    `<sheetData>${rowsXml.join('')}</sheetData>` +
    (merges.length
      ? `<mergeCells count="${merges.length}">${merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>`
      : '') +
    // Excel draws notes from a legacy VML part; without it the comments are not shown
    (notes.length ? `<legacyDrawing r:id="rId2"/>` : '') +
    `</worksheet>`;
  return { xml, notes };
}

/** The comments part of a sheet's notes. */
function commentsXml(notes: Array<{ ref: string; text: string }>): string {
  return (
    `${XML}<comments xmlns="${NS_MAIN}"><authors><author></author></authors><commentList>` +
    notes
      .map(
        (n) =>
          `<comment ref="${n.ref}" authorId="0"><text><t xml:space="preserve">${esc(n.text)}</t></text></comment>`,
      )
      .join('') +
    `</commentList></comments>`
  );
}

/** The VML drawing Excel needs to show a sheet's notes (hidden until hovered). */
function vmlXml(notes: Array<{ row: number; col: number }>, sheetNo: number): string {
  const shapes = notes
    .map(
      (n, i) =>
        `<v:shape id="_x0000_s${sheetNo * 1024 + i + 1}" type="#_x0000_t202" style="position:absolute;margin-left:80pt;margin-top:2pt;width:144pt;height:60pt;z-index:${i + 1};visibility:hidden" fillcolor="#ffffe1" o:insetmode="auto">` +
        `<v:fill color2="#ffffe1"/><v:shadow on="t" color="black" obscured="t"/><v:path o:connecttype="none"/>` +
        `<v:textbox style="mso-direction-alt:auto"><div style="text-align:left"></div></v:textbox>` +
        `<x:ClientData ObjectType="Note"><x:MoveWithCells/><x:SizeWithCells/>` +
        `<x:Anchor>${n.col + 1}, 15, ${n.row}, 10, ${n.col + 3}, 15, ${n.row + 4}, 4</x:Anchor>` +
        `<x:AutoFill>False</x:AutoFill><x:Row>${n.row}</x:Row><x:Column>${n.col}</x:Column></x:ClientData></v:shape>`,
    )
    .join('');
  return (
    `<xml xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel">` +
    `<o:shapelayout v:ext="edit"><o:idmap v:ext="edit" data="${sheetNo}"/></o:shapelayout>` +
    `<v:shapetype id="_x0000_t202" coordsize="21600,21600" o:spt="202" path="m,l,21600r21600,l21600,xe">` +
    `<v:stroke joinstyle="miter"/><v:path gradientshapeok="t" o:connecttype="rect"/></v:shapetype>` +
    `${shapes}</xml>`
  );
}

/** Sheet names as Excel allows them: no `[]*?/\:`, at most 31 characters, unique. */
function sheetNames(sheets: XlsxSheet[]): string[] {
  const used = new Set<string>();
  return sheets.map((s, i) => {
    const base = s.name.replace(/[[\]*?/\\:]/g, ' ').slice(0, 31) || `Sheet${i + 1}`;
    let name = base;
    for (let k = 2; used.has(name.toLowerCase()); k++) {
      const tail = ` (${k})`;
      name = base.slice(0, 31 - tail.length) + tail;
    }
    used.add(name.toLowerCase());
    return name;
  });
}

/**
 * Builds an .xlsx file with one sheet per entry, in order. Styles are shared: 0 normal,
 * 1 header, 2 bold, 3 date, then number formats and cell formats as needed.
 */
export function buildWorkbook(sheets: XlsxSheet[]): Uint8Array {
  if (!sheets.length) throw new Error('A workbook needs at least one sheet');
  const styles = new Styles();
  const names = sheetNames(sheets);
  const parts: ZipEntry[] = [];
  const types: string[] = [];
  sheets.forEach((sheet, i) => {
    const no = i + 1;
    const { xml, notes } = sheetXml(sheet, styles);
    parts.push({ name: `xl/worksheets/sheet${no}.xml`, data: xml });
    types.push(
      `<Override PartName="/xl/worksheets/sheet${no}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
    );
    if (!notes.length) return;
    parts.push(
      { name: `xl/comments${no}.xml`, data: commentsXml(notes) },
      { name: `xl/drawings/vmlDrawing${no}.vml`, data: vmlXml(notes, no) },
      {
        name: `xl/worksheets/_rels/sheet${no}.xml.rels`,
        data:
          `${XML}<Relationships xmlns="${NS_PKG_REL}">` +
          `<Relationship Id="rId1" Type="${NS_REL}/comments" Target="../comments${no}.xml"/>` +
          `<Relationship Id="rId2" Type="${NS_REL}/vmlDrawing" Target="../drawings/vmlDrawing${no}.vml"/>` +
          `</Relationships>`,
      },
    );
    types.push(
      `<Override PartName="/xl/comments${no}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.comments+xml"/>`,
    );
  });
  const styleRel = sheets.length + 1;
  return zip([
    {
      name: '[Content_Types].xml',
      data:
        `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
        `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
        `<Default Extension="xml" ContentType="application/xml"/>` +
        `<Default Extension="vml" ContentType="application/vnd.openxmlformats-officedocument.vmlDrawing"/>` +
        `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
        types.join('') +
        `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
        `</Types>`,
    },
    {
      name: '_rels/.rels',
      data:
        `${XML}<Relationships xmlns="${NS_PKG_REL}">` +
        `<Relationship Id="rId1" Type="${NS_REL}/officeDocument" Target="xl/workbook.xml"/>` +
        `</Relationships>`,
    },
    {
      name: 'xl/workbook.xml',
      data:
        `${XML}<workbook xmlns="${NS_MAIN}" xmlns:r="${NS_REL}"><sheets>` +
        names
          .map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
          .join('') +
        `</sheets></workbook>`,
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      data:
        `${XML}<Relationships xmlns="${NS_PKG_REL}">` +
        names
          .map(
            (_, i) =>
              `<Relationship Id="rId${i + 1}" Type="${NS_REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`,
          )
          .join('') +
        `<Relationship Id="rId${styleRel}" Type="${NS_REL}/styles" Target="styles.xml"/>` +
        `</Relationships>`,
    },
    ...parts,
    { name: 'xl/styles.xml', data: styles.xml() },
  ]);
}

/** Builds an .xlsx file with one sheet. See `buildWorkbook` for several. */
export function buildXlsx(sheet: XlsxSheet): Uint8Array {
  return buildWorkbook([sheet]);
}

export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
