/**
 * A small Word (.docx, WordprocessingML) writer for tables, with no dependencies: one
 * document with an optional title, the table (header rows repeated on every page, header
 * groups spanning their columns, group and total rows, cell formats) and a page-number
 * footer. The package is zipped with the own deflate.
 */
import type { CellFormat, RichTextRun } from '../types';
import { toArgb } from './xlsx';
import { cssBorder, type PrintAlign, type PrintCell, type PrintTable } from './pdf/table';
import { zip } from './zip';

/** Layout of `buildDocx`. Sizes in points. */
export interface DocxLayout {
  title?: string;
  pageSize?: 'a4' | 'letter';
  orientation?: 'portrait' | 'landscape';
  /**
   * Text size in points.
   * @defaultValue 9
   */
  fontSize?: number;
  /**
   * Page margin in points (34 points is 12 mm).
   * @defaultValue 34
   */
  margin?: number;
  /**
   * Font family name.
   * @defaultValue 'Calibri'
   */
  fontFamily?: string;
  /**
   * The footer: text and page number fields in order, e.g.
   * `['Page ', { field: 'PAGE' }, ' of ', { field: 'NUMPAGES' }]`. No footer when absent.
   */
  pageLabel?: Array<string | { field: 'PAGE' | 'NUMPAGES' }>;
}

export const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/** Page sizes in twips (1/20 pt): short side, long side. */
const PAGE_SIZES = { a4: [11906, 16838], letter: [12240, 15840] } as const;
const PX_TO_TWIPS = 15; // 1 px = 0.75 pt = 15 twips

const XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`;
const NS_W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const NS_R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const NS_PKG_REL = 'http://schemas.openxmlformats.org/package/2006/relationships';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

const esc = (s: string) =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    // characters XML 1.0 does not allow
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');

/** A CSS color as Word's `RRGGBB`, or null for colors the file cannot hold (names, hsl). */
const wordColor = (css: string | undefined) => toArgb(css)?.slice(2) ?? null;

/** How a link cell looks without a format of its own. */
const LINK_LOOK: CellFormat = { color: '#0563c1', underline: true };

/** Runs of text, line breaks as `<w:br/>`. */
function runs(text: string, rPr: string): string {
  return text
    .split(/\r\n|\r|\n/)
    .map(
      (line, i) =>
        `<w:r>${rPr}${i ? '<w:br/>' : ''}<w:t xml:space="preserve">${esc(line)}</w:t></w:r>`,
    )
    .join('');
}

function runProps(
  bold: boolean,
  format?: CellFormat,
  size = format?.fontSize,
  strike = false,
): string {
  let p = '';
  const family = format?.fontFamily && esc(format.fontFamily);
  if (family)
    p += `<w:rFonts w:ascii="${family}" w:hAnsi="${family}" w:eastAsia="${family}" w:cs="${family}"/>`;
  if (bold || format?.bold) p += '<w:b/><w:bCs/>';
  if (format?.italic) p += '<w:i/><w:iCs/>';
  if (strike) p += '<w:strike/>';
  const color = wordColor(format?.color);
  if (color) p += `<w:color w:val="${color}"/>`;
  if (size) p += `<w:sz w:val="${Math.round(size * 2)}"/><w:szCs w:val="${Math.round(size * 2)}"/>`;
  if (format?.underline) p += '<w:u w:val="single"/>';
  return p ? `<w:rPr>${p}</w:rPr>` : '';
}

/**
 * The runs of a rich text cell: each run's look over the cell's format (`f`), as the grid
 * draws it; plain runs take the cell's.
 */
function richRuns(list: RichTextRun[], bold: boolean, f?: CellFormat): string {
  return list
    .map((r) => {
      const look: CellFormat = {
        ...f,
        bold: r.bold || f?.bold,
        italic: r.italic || f?.italic,
        underline: r.underline || f?.underline,
        color: r.color ?? f?.color,
        fontFamily: r.fontFamily ?? f?.fontFamily,
        fontSize: r.fontSize ?? f?.fontSize,
      };
      return runs(r.text, runProps(bold, look, look.fontSize, !!r.strike));
    })
    .join('');
}

/** A cell's own borders (CSS borders of its format) as Word's, in the order Word wants. */
function cellBorders(f: CellFormat): string {
  const sides = [
    ['top', f.borderTop],
    ['left', f.borderLeft],
    ['bottom', f.borderBottom],
    ['right', f.borderRight],
    // diagonals last, as Word orders them: top left to bottom right, top right to bottom left
    ['tl2br', f.borderDiagonalDown],
    ['tr2bl', f.borderDiagonalUp],
  ] as const;
  let out = '';
  for (const [side, css] of sides) {
    const b = cssBorder(css);
    if (!b) continue;
    const val = b.style === 'solid' ? 'single' : b.style;
    // eighths of a point; 1px is 0.75pt
    const sz = Math.max(2, Math.min(96, Math.round(b.width * 6)));
    const color = b.color ? b.color.slice(1).toUpperCase() : 'auto';
    out += `<w:${side} w:val="${val}" w:sz="${sz}" w:space="0" w:color="${color}"/>`;
  }
  return out ? `<w:tcBorders>${out}</w:tcBorders>` : '';
}

/** Builds the .docx package of `table`. */
export function buildDocx(table: PrintTable, layout: DocxLayout = {}): Uint8Array {
  const fontSize = layout.fontSize ?? 9;
  const margin = Math.round((layout.margin ?? 34) * 20);
  const totalPx = table.columns.reduce((s, c) => s + c.width, 0);
  const [shortSide, longSide] = PAGE_SIZES[layout.pageSize ?? 'a4'];
  const orientation =
    layout.orientation ??
    (totalPx * PX_TO_TWIPS > shortSide - 2 * margin ? 'landscape' : 'portrait');
  const [pageW, pageH] =
    orientation === 'landscape' ? [longSide, shortSide] : [shortSide, longSide];
  const contentW = pageW - 2 * margin;

  // column widths scaled to the text width, in whole twips that add up exactly
  const colW: number[] = [];
  let acc = 0;
  table.columns.forEach((c, i) => {
    const end = totalPx > 0 ? Math.round(((acc + c.width) * contentW) / totalPx) : 0;
    const start = totalPx > 0 ? Math.round((acc * contentW) / totalPx) : 0;
    colW[i] = end - start;
    acc += c.width;
  });

  const para = (content: string, align: PrintAlign, indentPx?: number) => {
    let pPr = `<w:jc w:val="${align}"/>`;
    if (indentPx) pPr = `<w:ind w:left="${Math.round(indentPx * PX_TO_TWIPS)}"/>` + pPr;
    return `<w:p><w:pPr><w:spacing w:before="0" w:after="0"/>${pPr}</w:pPr>${content}</w:p>`;
  };
  const cell = (
    width: number,
    span: number,
    content: string,
    fill?: string | null,
    topRule = false,
    f?: CellFormat,
  ) => {
    let tcPr = `<w:tcW w:w="${width}" w:type="dxa"/>`;
    if (span > 1) tcPr += `<w:gridSpan w:val="${span}"/>`;
    if (topRule)
      tcPr += '<w:tcBorders><w:top w:val="single" w:sz="12" w:color="000000"/></w:tcBorders>';
    else if (f) tcPr += cellBorders(f);
    if (fill) tcPr += `<w:shd w:val="clear" w:color="auto" w:fill="${fill}"/>`;
    return `<w:tc><w:tcPr>${tcPr}</w:tcPr>${content}</w:tc>`;
  };

  // header rows: repeated on each page, kept on one page, shaded and bold
  let rowsXml = '';
  table.header.forEach((row, level) => {
    const last = level === table.header.length - 1;
    let col = 0;
    let cells = '';
    for (const h of row) {
      const span = h.span ?? 1;
      const w = colW.slice(col, col + span).reduce((a, b) => a + b, 0);
      const align = last && span === 1 ? table.columns[col].align : 'center';
      cells += cell(w, span, para(runs(h.text, runProps(true)), align), 'EEEEEE');
      col += span;
    }
    rowsXml += `<w:tr><w:trPr><w:cantSplit/><w:tblHeader/></w:trPr>${cells}</w:tr>`;
  });

  // link cells: a hyperlink each, with an outside relationship of its own
  const links: string[] = [];
  for (const r of table.rows) {
    const bold = r.kind !== 'data';
    const rowFill = r.kind === 'group' ? 'F4F4F4' : null;
    const cells = r.cells
      .map((c: PrintCell, k) => {
        // a link without a color of its own is blue and underlined, as Word draws one
        const f = c.link ? { ...LINK_LOOK, ...c.format } : c.format;
        const align = f?.align ?? table.columns[k].align;
        const fill = wordColor(f?.background) ?? rowFill;
        let text = c.runs?.length
          ? richRuns(c.runs, bold, f)
          : c.text
            ? runs(c.text, runProps(bold, f))
            : '';
        if (c.link && text) {
          links.push(c.link);
          text = `<w:hyperlink r:id="rIdLink${links.length}" w:history="1">${text}</w:hyperlink>`;
        }
        return cell(colW[k], 1, para(text, align, c.indent), fill, r.kind === 'total', f);
      })
      .join('');
    rowsXml += `<w:tr><w:trPr><w:cantSplit/></w:trPr>${cells}</w:tr>`;
  }

  const border = (side: string) =>
    `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="999999"/>`;
  const tbl =
    `<w:tbl><w:tblPr><w:tblW w:w="${contentW}" w:type="dxa"/>` +
    `<w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(border).join('')}</w:tblBorders>` +
    `<w:tblLayout w:type="fixed"/>` +
    `<w:tblCellMar><w:top w:w="30" w:type="dxa"/><w:left w:w="80" w:type="dxa"/><w:bottom w:w="30" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar>` +
    `<w:tblLook w:val="0420" w:firstRow="1" w:lastRow="0" w:firstColumn="0" w:lastColumn="0" w:noHBand="1" w:noVBand="1"/>` +
    `</w:tblPr><w:tblGrid>${colW.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>${rowsXml}</w:tbl>`;

  const title = layout.title
    ? `<w:p><w:pPr><w:spacing w:before="0" w:after="160"/></w:pPr>${runs(layout.title, runProps(true, undefined, fontSize + 5))}</w:p>`
    : '';
  const footerRef = layout.pageLabel
    ? `<w:footerReference w:type="default" r:id="rIdFooter"/>`
    : '';
  const sect =
    `<w:sectPr>${footerRef}<w:pgSz w:w="${pageW}" w:h="${pageH}"${orientation === 'landscape' ? ' w:orient="landscape"' : ''}/>` +
    `<w:pgMar w:top="${margin}" w:right="${margin}" w:bottom="${margin}" w:left="${margin}" w:header="${Math.round(margin / 2)}" w:footer="${Math.round(margin / 2)}" w:gutter="0"/></w:sectPr>`;
  // a paragraph after the table: Word needs one before the section properties
  const document =
    `${XML}<w:document xmlns:w="${NS_W}" xmlns:r="${NS_R}"><w:body>${title}${tbl}` +
    `<w:p><w:pPr><w:spacing w:before="0" w:after="0"/><w:rPr><w:sz w:val="2"/></w:rPr></w:pPr></w:p>${sect}</w:body></w:document>`;

  const font = esc(layout.fontFamily ?? 'Calibri');
  const sz = Math.round(fontSize * 2);
  const styles =
    `${XML}<w:styles xmlns:w="${NS_W}"><w:docDefaults><w:rPrDefault><w:rPr>` +
    `<w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:eastAsia="${font}" w:cs="${font}"/>` +
    `<w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/><w:lang w:val="en-US"/></w:rPr></w:rPrDefault>` +
    `<w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>` +
    `<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>` +
    `<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:uiPriority w:val="99"/><w:semiHidden/>` +
    `<w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/>` +
    `<w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style></w:styles>`;

  const field = (instr: string) =>
    `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> ${instr} </w:instrText></w:r>` +
    `<w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>`;
  const label = layout.pageLabel;
  const text = (s: string) => (s ? `<w:r><w:t xml:space="preserve">${esc(s)}</w:t></w:r>` : '');
  const footer = label?.length
    ? `${XML}<w:ftr xmlns:w="${NS_W}" xmlns:r="${NS_R}"><w:p><w:pPr><w:jc w:val="center"/></w:pPr>` +
      `${label.map((p) => (typeof p === 'string' ? text(p) : field(p.field))).join('')}</w:p></w:ftr>`
    : '';

  const contentTypes =
    `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
    `<Default Extension="xml" ContentType="application/xml"/>` +
    `<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>` +
    `<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>` +
    (footer
      ? `<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>`
      : '') +
    `<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>` +
    `</Types>`;
  const rootRels =
    `${XML}<Relationships xmlns="${NS_PKG_REL}">` +
    `<Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/>` +
    `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>` +
    `</Relationships>`;
  const docRels =
    `${XML}<Relationships xmlns="${NS_PKG_REL}">` +
    `<Relationship Id="rIdStyles" Type="${REL}/styles" Target="styles.xml"/>` +
    (footer ? `<Relationship Id="rIdFooter" Type="${REL}/footer" Target="footer1.xml"/>` : '') +
    links
      .map(
        (url, k) =>
          `<Relationship Id="rIdLink${k + 1}" Type="${REL}/hyperlink" Target="${esc(url)}" TargetMode="External"/>`,
      )
      .join('') +
    `</Relationships>`;
  const core =
    `${XML}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ` +
    `xmlns:dc="http://purl.org/dc/elements/1.1/">` +
    (layout.title ? `<dc:title>${esc(layout.title)}</dc:title>` : '') +
    `<dc:creator>gridnova</dc:creator></cp:coreProperties>`;

  return zip(
    [
      { name: '[Content_Types].xml', data: contentTypes },
      { name: '_rels/.rels', data: rootRels },
      { name: 'docProps/core.xml', data: core },
      { name: 'word/document.xml', data: document },
      { name: 'word/styles.xml', data: styles },
      { name: 'word/_rels/document.xml.rels', data: docRels },
      ...(footer ? [{ name: 'word/footer1.xml', data: footer }] : []),
    ],
    { compress: true },
  );
}
