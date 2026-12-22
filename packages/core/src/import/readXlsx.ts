/** Reads a sheet of an .xlsx file: rows of cell values, and its notes and cell formats. */
import type { CellFormat, RichTextRun, SheetProtection } from '../types/cells';
import { cleanRuns, hasLook, runLook } from '../utils/richText';
import { fromSerial } from '../utils/value';
import { shiftReferences } from '../formula/formula';
import { gradientCss, type GradientStop } from '../export/cellLook';
import { isSummaryRowsName, summaryRowsOf } from '../export/summaryRows';

export type ImportCell = string | number | boolean | Date | null;

/** Files in a ZIP archive, by name. Stored and deflated entries are supported. */
async function unzip(bytes: Uint8Array): Promise<Map<string, Uint8Array>> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // the end of central directory record: within the last 64 KiB + 22 bytes
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new Error('Not an .xlsx file (no ZIP directory)');
  const count = view.getUint16(end + 10, true);
  let p = view.getUint32(end + 16, true);
  const dec = new TextDecoder();
  const out = new Map<string, Uint8Array>();
  for (let n = 0; n < count; n++) {
    if (view.getUint32(p, true) !== 0x02014b50) throw new Error('Broken ZIP directory');
    const method = view.getUint16(p + 10, true);
    const size = view.getUint32(p + 20, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const local = view.getUint32(p + 42, true);
    const name = dec.decode(bytes.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const data = bytes.subarray(start, start + size);
    if (method === 0) out.set(name, data);
    else if (method === 8) out.set(name, await inflate(data));
  }
  return out;
}

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined')
    throw new Error('This browser cannot read compressed .xlsx files');
  const stream = new DecompressionStream('deflate-raw');
  const writer = stream.writable.getWriter();
  void writer.write(data as Uint8Array<ArrayBuffer>);
  void writer.close();
  return new Uint8Array(await new Response(stream.readable).arrayBuffer());
}

function xml(bytes: Uint8Array | undefined): Document | null {
  if (!bytes) return null;
  return new DOMParser().parseFromString(new TextDecoder().decode(bytes), 'application/xml');
}

/** Elements by local name, whatever namespace prefix the file uses. */
const all = (node: ParentNode, name: string) =>
  [...(node as Element).getElementsByTagName('*')].filter((e) => e.localName === name);
const first = (node: ParentNode, name: string) =>
  [...(node as Element).children].find((e) => e.localName === name) ?? null;

/** "B12" → [11, 1]. */
function cellRef(ref: string): [number, number] {
  const m = /^\$?([A-Z]+)\$?(\d+)$/.exec(ref);
  if (!m) return [-1, -1];
  let col = 0;
  for (const ch of m[1]) col = col * 26 + ch.charCodeAt(0) - 64;
  return [Number(m[2]) - 1, col - 1];
}

/** Built-in number formats that show dates or times. */
const DATE_FORMATS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);

function isDateFormat(code: string): boolean {
  // drop quoted text, escapes and colors, then look for date / time parts
  const bare = code.replace(/"[^"]*"|\\.|\[[^\]]*\]/g, '');
  return /[dmyhs]/i.test(bare) && !/^[#0.,% ]*$/.test(bare);
}

/** Which sheet to read. */
export interface XlsxReadOptions {
  /**
   * The sheet's name (case ignored) or its place among the workbook's sheets, from 0.
   * @defaultValue 0
   */
  sheet?: string | number;
  /**
   * What `formats` holds. `'basic'` (default): bold, italic, underline, text and fill colors
   * given as RGB, alignment. `'full'`: also theme and indexed colors (with their tint), number
   * formats, borders (diagonal ones too), gradient fills (`gradient`, `background` its first
   * stop), and the styles of whole columns and rows on the cells that have none.
   * @defaultValue 'basic'
   */
  formats?: 'basic' | 'full';
  /**
   * Also read the formulas of `<f>` cells into `formulas`, as Excel stores them (shared
   * formulas given to each cell). The cells keep the results Excel saved.
   * @defaultValue false
   */
  formulas?: boolean;
  /**
   * Also read merged ranges into `merges`.
   * @defaultValue false
   */
  merges?: boolean;
  /**
   * Also read text cells made of runs with fonts of their own (rich text) into `richText`.
   * `cells` still holds their text.
   * @defaultValue false
   */
  richText?: boolean;
  /**
   * Also read frozen panes into `freeze`.
   * @defaultValue false
   */
  freeze?: boolean;
  /**
   * Also read the sheet's protection into `protection` (flags and password hash), and
   * unlocked cells into `formats` as `locked: false`.
   * @defaultValue false
   */
  protection?: boolean;
  /**
   * Also read the cells' links to outside addresses (Excel hyperlinks) into `links`.
   * @defaultValue false
   */
  hyperlinks?: boolean;
  /**
   * Also read the defined names the sheet sees into `names`: the workbook's and its own.
   * @defaultValue false
   */
  names?: boolean;
}

/**
 * A defined name of the file as the sheet sees it: its definition as Excel stores it (without
 * `=`, `'Sheet1'!$B$2`), and `local` when it belongs to the sheet rather than the workbook.
 */
export interface XlsxReadName {
  /** The name as the file spells it. */
  name: string;
  /** Its definition as Excel stores it, without `=` (`'Sheet1'!$B$2`). */
  formula: string;
  /** True when the name belongs to the sheet rather than the workbook. */
  local: boolean;
}

/**
 * A formula of a cell (`row` and `col` 0-based in `cells`), as Excel stores it: without
 * `=`, addresses of the file (`B2*C2`), newer functions with their `_xlfn.` prefix.
 * `rows` / `cols` give the size of an array formula over more than one cell.
 */
export interface XlsxReadFormula {
  /** The cell's row, 0-based in `cells`. */
  row: number;
  /** The cell's column, 0-based. */
  col: number;
  /** The formula without `=`, with the file's addresses and `_xlfn.` prefixes. */
  formula: string;
  /** Rows of an array formula over more than one cell. */
  rows?: number;
  /** Columns of an array formula over more than one cell. */
  cols?: number;
}

/** A sheet as `readXlsxSheet` reads it. `row` and `col` are 0-based places in `cells`. */
export interface XlsxReadSheet {
  /** The sheet's tab name. */
  name: string;
  /** The cells row by row, as `readXlsx` returns them. */
  cells: ImportCell[][];
  /** Notes (Excel comments) on cells. */
  notes: Array<{ row: number; col: number; text: string }>;
  /**
   * The rows (0-based in `cells`) gridnova's export marked as not data: group rows, group
   * total rows and the footer totals. `importFile` leaves them out. Absent in other files.
   */
  summaryRows?: number[];
  /**
   * Cell formats: bold, italic, underline, text and fill colors given as RGB (not theme colors),
   * and left / center / right alignment. Only cells whose style has one of them.
   */
  formats: Array<{ row: number; col: number; format: CellFormat }>;
  /** With `formats: 'full'`: the formats of whole columns (`<col style>`), by place from 0. */
  columnFormats?: Array<{ col: number; format: CellFormat }>;
  /** With `formulas: true`: the cells that hold a formula. */
  formulas?: XlsxReadFormula[];
  /**
   * With `richText: true`: the text cells whose runs have fonts of their own, as runs (a
   * font the same as the workbook's normal one is no look of its own). `cells` holds their
   * text.
   */
  richText?: Array<{ row: number; col: number; runs: RichTextRun[] }>;
  /** With `merges: true`: merged ranges, `rows` × `cols` cells from `row` / `col` (0-based). */
  merges?: Array<{ row: number; col: number; rows: number; cols: number }>;
  /**
   * With `freeze: true`: the rows above and the columns left of the frozen panes, header rows
   * included. Absent when the sheet has no frozen panes.
   */
  freeze?: { rows: number; columns: number };
  /**
   * With `protection: true`: the sheet's protection, as `protectSheet` takes it (the
   * password as its hash). Absent when the sheet is not protected.
   */
  protection?: SheetProtection;
  /**
   * With `hyperlinks: true`: cells that link to an outside address (`row` and `col` 0-based),
   * any scheme as the file has it: check it before opening. Links to places in the workbook
   * and HYPERLINK formulas are not here (read `formulas` for those).
   */
  links?: Array<{ row: number; col: number; url: string; tooltip?: string }>;
  /**
   * With `names: true`: the defined names the sheet sees, the workbook's and its own (a name
   * of its own wins over the workbook's of the same spelling). Excel's own names
   * (`_xlnm.Print_Area`, filters) and hidden ones are left out.
   */
  names?: XlsxReadName[];
}

const bytesOf = (data: Uint8Array | ArrayBuffer) =>
  data instanceof Uint8Array ? data : new Uint8Array(data);

/** The id attribute of a relationship reference (`r:id`), whatever its prefix. */
const relId = (e: Element) =>
  e.getAttribute('r:id') ?? [...e.attributes].find((a) => a.localName === 'id')?.value;

/** A relationship's target as a path in the archive, from the folder of the part. */
function resolve(folder: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1);
  const parts = folder ? folder.split('/') : [];
  for (const seg of target.split('/')) {
    if (seg === '..') parts.pop();
    else if (seg !== '.') parts.push(seg);
  }
  return parts.join('/');
}

/** The targets of a part's relationships by id, and by type (the type's last word). */
function relsOf(files: Map<string, Uint8Array>, part: string) {
  const slash = part.lastIndexOf('/');
  const folder = part.slice(0, slash);
  const doc = xml(files.get(`${folder}/_rels/${part.slice(slash + 1)}.rels`));
  const byId = new Map<string, string>();
  const byType = new Map<string, string>();
  for (const r of doc ? all(doc, 'Relationship') : []) {
    const target = r.getAttribute('Target');
    if (!target || r.getAttribute('TargetMode') === 'External') continue;
    const path = resolve(folder, target);
    byId.set(r.getAttribute('Id') ?? '', path);
    byType.set((r.getAttribute('Type') ?? '').split('/').pop() ?? '', path);
  }
  return { byId, byType };
}

/** The outside targets of a part's relationships (`TargetMode="External"`), by id. */
function externalRels(files: Map<string, Uint8Array>, part: string): Map<string, string> {
  const slash = part.lastIndexOf('/');
  const doc = xml(files.get(`${part.slice(0, slash)}/_rels/${part.slice(slash + 1)}.rels`));
  const out = new Map<string, string>();
  for (const r of doc ? all(doc, 'Relationship') : []) {
    const target = r.getAttribute('Target');
    if (target && r.getAttribute('TargetMode') === 'External')
      out.set(r.getAttribute('Id') ?? '', target);
  }
  return out;
}

/** The links of a sheet's `<hyperlinks>` to outside addresses, cell by cell. */
function linksOf(
  files: Map<string, Uint8Array>,
  sheetPath: string,
  doc: Document,
): NonNullable<XlsxReadSheet['links']> {
  const found = all(doc, 'hyperlink');
  if (!found.length) return [];
  const targets = externalRels(files, sheetPath);
  const out: NonNullable<XlsxReadSheet['links']> = [];
  for (const h of found) {
    const url = targets.get(relId(h) ?? '');
    const area = rangeRef(h.getAttribute('ref') ?? '');
    if (!url || !area) continue;
    const tooltip = h.getAttribute('tooltip');
    // a link over a range links each of its cells (a few thousand at most)
    for (let r = area.row; r < area.row + Math.min(area.rows, 5000); r++)
      for (let c = area.col; c < area.col + Math.min(area.cols, 100); c++)
        out.push({ row: r, col: c, url, ...(tooltip ? { tooltip } : {}) });
  }
  return out;
}

/** The sheets the workbook lists, in order, with their parts. */
function sheetsOf(
  files: Map<string, Uint8Array>,
): Array<{ name: string; path: string; hidden?: boolean }> {
  const book = xml(files.get('xl/workbook.xml'));
  if (!book)
    return files.has('xl/worksheets/sheet1.xml')
      ? [{ name: 'Sheet1', path: 'xl/worksheets/sheet1.xml' }]
      : [];
  const rels = relsOf(files, 'xl/workbook.xml').byId;
  return all(book, 'sheet').map((s, i) => ({
    name: s.getAttribute('name') ?? `Sheet${i + 1}`,
    path: rels.get(relId(s) ?? '') ?? `xl/worksheets/sheet${i + 1}.xml`,
    ...(/^(hidden|veryHidden)$/.test(s.getAttribute('state') ?? '') ? { hidden: true } : {}),
  }));
}

/** The workbook's sheets in order, with whether each is hidden (for `importWorkbook`). */
export async function readXlsxSheetList(
  data: Uint8Array | ArrayBuffer,
): Promise<Array<{ name: string; hidden: boolean }>> {
  return sheetsOf(await unzip(bytesOf(data))).map((s) => ({ name: s.name, hidden: !!s.hidden }));
}

/** The names of the workbook's sheets, in order (hidden ones too). */
export async function readXlsxSheetNames(data: Uint8Array | ArrayBuffer): Promise<string[]> {
  return sheetsOf(await unzip(bytesOf(data))).map((s) => s.name);
}

/**
 * The cells of a sheet (the first one unless `sheet` says), row by row. Empty rows at the
 * end are dropped. See `readXlsxSheet` for notes and formats too.
 */
export async function readXlsx(
  data: Uint8Array | ArrayBuffer,
  options: XlsxReadOptions = {},
): Promise<ImportCell[][]> {
  return (await readXlsxSheet(data, options)).cells;
}

/** The legacy palette of `indexed` colors (64 is the text color, 65 the background). */
const INDEXED = (
  '000000 FFFFFF FF0000 00FF00 0000FF FFFF00 FF00FF 00FFFF 000000 FFFFFF FF0000 00FF00 0000FF ' +
  'FFFF00 FF00FF 00FFFF 800000 008000 000080 808000 800080 008080 C0C0C0 808080 9999FF 993366 ' +
  'FFFFCC CCFFFF 660066 FF8080 0066CC CCCCFF 000080 FF00FF FFFF00 00FFFF 800080 800000 008080 ' +
  '0000FF 00CCFF CCFFFF CCFFCC FFFF99 99CCFF FF99CC CC99FF FFCC99 3366FF 33CCCC 99CC00 FFCC00 ' +
  'FF9900 FF6600 666699 969696 003366 339966 003300 333300 993300 993366 333399 333333'
).split(' ');

/** Number formats Excel does not write into the file, by id (14, the short date, is left to the grid). */
const BUILTIN_FORMATS: Record<number, string> = {
  1: '0',
  2: '0.00',
  3: '#,##0',
  4: '#,##0.00',
  9: '0%',
  10: '0.00%',
  11: '0.00E+00',
  12: '# ?/?',
  13: '# ??/??',
  15: 'd-mmm-yy',
  16: 'd-mmm',
  17: 'mmm-yy',
  18: 'h:mm AM/PM',
  19: 'h:mm:ss AM/PM',
  20: 'h:mm',
  21: 'h:mm:ss',
  22: 'm/d/yy h:mm',
  37: '#,##0 ;(#,##0)',
  38: '#,##0 ;[Red](#,##0)',
  39: '#,##0.00;(#,##0.00)',
  40: '#,##0.00;[Red](#,##0.00)',
  45: 'mm:ss',
  46: '[h]:mm:ss',
  47: 'mmss.0',
  48: '##0.0E+0',
};

/** Excel border styles as CSS borders (width and line). */
const BORDERS: Record<string, string> = {
  thin: '1px solid',
  hair: '1px dotted',
  dotted: '1px dotted',
  dashed: '1px dashed',
  dashDot: '1px dashed',
  dashDotDot: '1px dotted',
  medium: '2px solid',
  mediumDashed: '2px dashed',
  mediumDashDot: '2px dashed',
  mediumDashDotDot: '2px dotted',
  slantDashDot: '2px dashed',
  thick: '3px solid',
  double: '3px double',
};

/** `#rrggbb` of six hex digits after a tint: below 0 darker, above 0 lighter (Excel's HLS rule). */
function tinted(hex: string, tint: number): string {
  if (!tint) return `#${hex.toLowerCase()}`;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let sat = 0;
  let l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    sat = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h /= 6;
  }
  l = tint < 0 ? l * (1 + tint) : l * (1 - tint) + tint;
  const hue = (p: number, q: number, t: number) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  let rgb: number[];
  if (!sat) rgb = [l, l, l];
  else {
    const q = l < 0.5 ? l * (1 + sat) : l + sat - l * sat;
    const p = 2 * l - q;
    rgb = [hue(p, q, h + 1 / 3), hue(p, q, h), hue(p, q, h - 1 / 3)];
  }
  return `#${rgb
    .map((v) =>
      Math.round(Math.min(1, Math.max(0, v)) * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
}

/** The colors of the workbook's theme, by Excel's theme index (light 1 first, then dark 1). */
function themeColors(theme: Document | null): string[] {
  if (!theme) return [];
  const scheme = all(theme, 'clrScheme')[0];
  if (!scheme) return [];
  const list = [...scheme.children].map((e) => {
    const c = e.children[0];
    const v = c?.localName === 'sysClr' ? c.getAttribute('lastClr') : c?.getAttribute('val');
    return v && /^[0-9a-f]{6}$/i.test(v) ? v : '';
  });
  // the scheme lists dark 1, light 1, dark 2, light 2; theme indexes count light first
  [list[0], list[1], list[2], list[3]] = [list[1], list[0], list[3], list[2]];
  return list;
}

/** Reads the colors of a styles part: RGB only, or theme and indexed colors too. */
type ColorReader = (e: Element | null | undefined) => string | undefined;

function colorReader(full: boolean, theme: string[], styles: Document | null): ColorReader {
  // a workbook may change the indexed palette
  const own = styles ? all(styles, 'indexedColors')[0] : undefined;
  const palette = own
    ? [...own.children].map((e) => (e.getAttribute('rgb') ?? '').slice(-6))
    : INDEXED;
  return (e) => {
    if (!e) return undefined;
    const tint = full ? Number(e.getAttribute('tint') ?? 0) || 0 : 0;
    const rgb = e.getAttribute('rgb');
    if (rgb && /^([0-9a-f]{2})?[0-9a-f]{6}$/i.test(rgb)) return tinted(rgb.slice(-6), tint);
    if (!full) return undefined;
    const t = e.getAttribute('theme');
    if (t !== null && theme[Number(t)]) return tinted(theme[Number(t)], tint);
    const i = e.getAttribute('indexed');
    if (i !== null) {
      const n = Number(i);
      const hex = n === 64 ? '000000' : n === 65 ? 'FFFFFF' : palette[n];
      if (hex && /^[0-9a-f]{6}$/i.test(hex)) return tinted(hex, tint);
    }
    return undefined;
  };
}

/** The cell format of each cell style (index in `cellXfs`) that has one. */
function formatsOf(
  styles: Document | null,
  color: ColorReader,
  full: boolean,
  locks = false,
): Map<number, CellFormat> {
  const out = new Map<number, CellFormat>();
  if (!styles) return out;
  const list = (name: string, item: string) => {
    const box = all(styles, name)[0];
    return box ? [...box.children].filter((e) => e.localName === item) : [];
  };
  const fonts = list('fonts', 'font');
  const fills = list('fills', 'fill');
  const borders = full ? list('borders', 'border') : [];
  const custom = new Map<number, string>();
  if (full)
    for (const f of all(styles, 'numFmt'))
      custom.set(Number(f.getAttribute('numFmtId')), f.getAttribute('formatCode') ?? '');
  const on = (font: Element, name: string) => {
    const e = first(font, name);
    const v = e?.getAttribute('val');
    return !!e && v !== '0' && v !== 'false' && v !== 'none';
  };
  // the workbook's normal text color, font and size are not formats of their own
  const plainColor = fonts[0] && color(first(fonts[0], 'color'));
  const val = (e: Element | undefined, name: string) =>
    (e && first(e, name)?.getAttribute('val')) || undefined;
  const plainName = val(fonts[0], 'name');
  const plainSize = Number(val(fonts[0], 'sz') ?? 11);
  list('cellXfs', 'xf').forEach((xf, i) => {
    const f: CellFormat = {};
    const font = fonts[Number(xf.getAttribute('fontId') ?? 0)];
    if (font) {
      if (on(font, 'b')) f.bold = true;
      if (on(font, 'i')) f.italic = true;
      if (on(font, 'u')) f.underline = true;
      const c = color(first(font, 'color'));
      if (c && c !== plainColor) f.color = c;
      if (full) {
        const name = val(font, 'name');
        if (name && name !== plainName) f.fontFamily = name;
        const size = Number(val(font, 'sz'));
        if (size > 0 && size !== plainSize) f.fontSize = size;
      }
    }
    const pattern = fills[Number(xf.getAttribute('fillId') ?? 0)];
    const pf = pattern && first(pattern, 'patternFill');
    const patternType = pf?.getAttribute('patternType') ?? 'none';
    // a pattern (`full`) shows as its foreground color, the color of its dots or lines
    if (patternType === 'solid' || (full && patternType !== 'none')) {
      const fill = color(first(pf!, 'fgColor'));
      if (fill) f.background = fill;
    }
    // a gradient (`full`): its first stop as the fill, the whole of it kept for the export
    const gf = full && pattern ? first(pattern, 'gradientFill') : null;
    if (gf) {
      const stops = [...gf.children]
        .filter((e) => e.localName === 'stop')
        .map((e) => ({
          position: Math.min(1, Math.max(0, Number(e.getAttribute('position')) || 0)),
          color: color(first(e, 'color')),
        }));
      if (stops[0]?.color) f.background = stops[0].color;
      if (stops.length > 1 && stops.every((x) => x.color)) {
        const list = stops as GradientStop[];
        const num = (name: string) => Number(gf.getAttribute(name)) || 0;
        f.gradient = gradientCss(
          gf.getAttribute('type') === 'path'
            ? // Excel's path runs from a box; the CSS circle starts at its middle
              {
                type: 'path',
                left: (num('left') + num('right')) / 2,
                top: (num('top') + num('bottom')) / 2,
                stops: list,
              }
            : { type: 'linear', degree: num('degree'), stops: list },
        );
      }
    }
    const align = first(xf, 'alignment')?.getAttribute('horizontal');
    if (align === 'left' || align === 'center' || align === 'right') f.align = align;
    // locked is the default: only an unlocked style says so
    const locked = locks ? first(xf, 'protection')?.getAttribute('locked') : null;
    if (locked === '0' || locked === 'false') f.locked = false;
    if (full) {
      const id = Number(xf.getAttribute('numFmtId') ?? 0);
      const code = custom.get(id) ?? BUILTIN_FORMATS[id];
      if (code && code.toLowerCase() !== 'general' && code !== '@') f.numberFormat = code;
      const border = borders[Number(xf.getAttribute('borderId') ?? 0)];
      if (border) {
        const sides = [
          ['top', 'borderTop'],
          ['right', 'borderRight'],
          ['bottom', 'borderBottom'],
          ['left', 'borderLeft'],
        ] as const;
        for (const [name, key] of sides) {
          const side = first(border, name);
          const line = BORDERS[side?.getAttribute('style') ?? ''];
          if (side && line) f[key] = `${line} ${color(first(side, 'color')) ?? '#000000'}`;
        }
        // one diagonal line, drawn in the directions the border names
        const diagonal = first(border, 'diagonal');
        const line = BORDERS[diagonal?.getAttribute('style') ?? ''];
        if (diagonal && line) {
          const css = `${line} ${color(first(diagonal, 'color')) ?? '#000000'}`;
          const on = (name: string) => /^(1|true)$/.test(border.getAttribute(name) ?? '');
          if (on('diagonalUp')) f.borderDiagonalUp = css;
          if (on('diagonalDown')) f.borderDiagonalDown = css;
        }
      }
    }
    if (Object.keys(f).length) out.set(i, f);
  });
  return out;
}

/** A sheet's cells, notes and cell formats (the first sheet unless `sheet` says). */
export async function readXlsxSheet(
  data: Uint8Array | ArrayBuffer,
  options: XlsxReadOptions = {},
): Promise<XlsxReadSheet> {
  const files = await unzip(bytesOf(data));
  const sheets = sheetsOf(files);
  const want = options.sheet ?? 0;
  const picked =
    typeof want === 'number'
      ? sheets[want]
      : sheets.find((s) => s.name.toLowerCase() === want.trim().toLowerCase());
  if (!picked) {
    if (!sheets.length) throw new Error('The workbook has no sheet');
    throw new Error(`The workbook has no sheet ${typeof want === 'number' ? want : `"${want}"`}`);
  }
  const sheetPath = picked.path;
  const doc = xml(files.get(sheetPath));
  if (!doc) throw new Error('The workbook has no sheet');

  const sst = xml(files.get('xl/sharedStrings.xml'));
  const sharedItems = sst ? all(sst, 'si') : [];
  const strings = sharedItems.map((si) =>
    all(si, 't')
      .filter((t) => t.parentElement?.localName !== 'rPh') // skip phonetic hints
      .map((t) => t.textContent ?? '')
      .join(''),
  );

  const styles = xml(files.get('xl/styles.xml'));
  const full = options.formats === 'full';
  const theme =
    full || options.richText
      ? themeColors(xml(files.get(relsOf(files, 'xl/workbook.xml').byType.get('theme') ?? '')))
      : [];
  const cellFormats = formatsOf(
    styles,
    colorReader(full, theme, styles),
    full,
    !!options.protection,
  );
  // rich text: the runs of a string item (shared or inline), null when none has a look
  const runsOf = options.richText ? runReader(styles, colorReader(true, theme, styles)) : null;
  const sharedRuns = new Map<string, RichTextRun[] | null>();
  const richText: NonNullable<XlsxReadSheet['richText']> = [];
  const dateStyles = (() => {
    if (!styles) return new Set<number>();
    const custom = new Map<number, string>();
    for (const f of all(styles, 'numFmt'))
      custom.set(Number(f.getAttribute('numFmtId')), f.getAttribute('formatCode') ?? '');
    const xfs = all(styles, 'cellXfs')[0];
    const out = new Set<number>();
    if (!xfs) return out;
    [...xfs.children].forEach((xf, i) => {
      const id = Number(xf.getAttribute('numFmtId') ?? 0);
      const code = custom.get(id);
      if (code !== undefined ? isDateFormat(code) : DATE_FORMATS.has(id)) out.add(i);
    });
    return out;
  })();

  const rows: ImportCell[][] = [];
  const formats: XlsxReadSheet['formats'] = [];
  let width = 0;
  // styles of whole columns and rows, for the cells without one of their own
  const columnStyle: number[] = [];
  const rowStyle: number[] = [];
  if (full)
    for (const col of all(doc, 'col')) {
      const style = Number(col.getAttribute('style') ?? 0);
      if (!style) continue;
      const min = Number(col.getAttribute('min') ?? 0);
      const max = Math.min(Number(col.getAttribute('max') ?? min), min + 16384);
      for (let k = min; k <= max; k++) if (k > 0) columnStyle[k - 1] = style;
    }
  const written = new Set<string>();
  const formulas: XlsxReadFormula[] = [];
  // the first cell of each shared formula, by its `si`
  const shared = new Map<string, { formula: string; row: number; col: number }>();
  for (const row of all(doc, 'row')) {
    let r = Number(row.getAttribute('r') ?? rows.length + 1) - 1;
    if (!(r >= 0)) r = rows.length;
    if (full && row.getAttribute('customFormat') === '1')
      rowStyle[r] = Number(row.getAttribute('s') ?? 0);
    const line: ImportCell[] = (rows[r] ??= []);
    let next = 0;
    for (const c of [...row.children].filter((e) => e.localName === 'c')) {
      const ref = c.getAttribute('r');
      const ci = ref ? cellRef(ref)[1] : next;
      next = ci + 1;
      const type = c.getAttribute('t') ?? 'n';
      const v = first(c, 'v')?.textContent ?? null;
      let value: ImportCell = null;
      if (type === 's') {
        value = v === null ? null : (strings[Number(v)] ?? '');
        const k = Number(v);
        if (runsOf && v !== null && sharedItems[k] && ci >= 0) {
          // a shared string's runs are read against the font of the cell that shows it
          const s = Number(c.getAttribute('s') ?? 0);
          const key = `${k}:${s}`;
          if (!sharedRuns.has(key)) sharedRuns.set(key, runsOf(sharedItems[k], s));
          const runs = sharedRuns.get(key);
          if (runs) richText.push({ row: r, col: ci, runs: runs.map((x) => ({ ...x })) });
        }
      } else if (type === 'inlineStr') {
        const is = first(c, 'is');
        value = is
          ? all(is, 't')
              .filter((t) => t.parentElement?.localName !== 'rPh')
              .map((t) => t.textContent ?? '')
              .join('')
          : '';
        const runs = is && runsOf && ci >= 0 ? runsOf(is, Number(c.getAttribute('s') ?? 0)) : null;
        if (runs) richText.push({ row: r, col: ci, runs });
      } else if (type === 'str') value = v ?? '';
      else if (type === 'b') value = v === '1';
      else if (type === 'e') value = null;
      else if (type === 'd') value = v ? new Date(v) : null;
      else if (v !== null && v !== '') {
        const n = Number(v);
        value = dateStyles.has(Number(c.getAttribute('s') ?? -1)) ? fromSerial(n) : n;
      }
      line[ci] = value;
      width = Math.max(width, ci + 1);
      if (options.formulas && ci >= 0) {
        const fx = formulaOf(first(c, 'f'), r, ci, shared);
        if (fx) formulas.push(fx);
      }
      const own = c.getAttribute('s');
      const style = own !== null ? Number(own) : (rowStyle[r] ?? columnStyle[ci] ?? 0);
      const format = cellFormats.get(style);
      if (format && ci >= 0) formats.push({ row: r, col: ci, format: { ...format } });
      if (full) written.add(`${r}:${ci}`);
    }
  }
  // fill holes, drop trailing empty rows
  const out = Array.from({ length: rows.length }, (_, i) =>
    Array.from({ length: width }, (_, j) => rows[i]?.[j] ?? null),
  );
  while (out.length && out[out.length - 1].every((v) => v === null || v === '')) out.pop();

  // cells not in the file take the style of their row, else of their column, as in Excel
  const columnFormats: NonNullable<XlsxReadSheet['columnFormats']> = [];
  if (full) {
    columnStyle.forEach((style, col) => {
      const format = cellFormats.get(style);
      if (format && col < width) columnFormats.push({ col, format: { ...format } });
    });
    for (let r = 0; r < out.length; r++)
      for (let ci = 0; ci < width; ci++) {
        if (written.has(`${r}:${ci}`)) continue;
        const format = cellFormats.get(rowStyle[r] ?? columnStyle[ci] ?? 0);
        if (format) formats.push({ row: r, col: ci, format: { ...format } });
      }
  }

  const notes: XlsxReadSheet['notes'] = [];
  const comments = xml(files.get(relsOf(files, sheetPath).byType.get('comments') ?? ''));
  for (const c of comments ? all(comments, 'comment') : []) {
    const [row, col] = cellRef(c.getAttribute('ref') ?? '');
    const text = first(c, 'text');
    if (row < 0 || col < 0 || !text) continue;
    const value = all(text, 't')
      .filter((t) => t.parentElement?.localName !== 'rPh')
      .map((t) => t.textContent ?? '')
      .join('');
    if (value.trim()) notes.push({ row, col, text: value });
  }
  const result: XlsxReadSheet = full
    ? { name: picked.name, cells: out, notes, formats, columnFormats }
    : { name: picked.name, cells: out, notes, formats };
  if (options.formulas) result.formulas = formulas;
  if (options.richText) result.richText = richText;
  if (options.merges)
    result.merges = all(doc, 'mergeCell').flatMap((m) => {
      const area = rangeRef(m.getAttribute('ref') ?? '');
      return area && area.rows * area.cols > 1 ? [area] : [];
    });
  const pane = options.freeze ? all(doc, 'pane')[0] : undefined;
  const state = pane?.getAttribute('state');
  if (options.names) result.names = namesOf(files, sheets.indexOf(picked));
  const summary = summaryRowsIn(files, sheets.indexOf(picked));
  if (summary.length) result.summaryRows = summary;
  if (options.hyperlinks) result.links = linksOf(files, sheetPath, doc);
  if (options.protection) {
    const p = protectionOf(all(doc, 'sheetProtection')[0]);
    if (p) result.protection = p;
  }
  if (pane && (state === 'frozen' || state === 'frozenSplit')) {
    const split = (name: string) =>
      Math.max(0, Math.floor(Number(pane.getAttribute(name) ?? 0)) || 0);
    result.freeze = { rows: split('ySplit'), columns: split('xSplit') };
  }
  return result;
}

/**
 * A sheet's `<sheetProtection>` as `protectSheet` takes it: protected only with `sheet`
 * on; an attribute of 0 allows its action. The password comes as its hash.
 */
function protectionOf(e: Element | undefined): SheetProtection | null {
  if (!e) return null;
  const flag = (name: string, fallback: boolean) => {
    const v = e.getAttribute(name);
    return v === null ? fallback : v === '1' || v === 'true';
  };
  if (!flag('sheet', false)) return null;
  const out: SheetProtection = {};
  const attrs: Array<[string, keyof SheetProtection]> = [
    ['formatCells', 'allowFormatCells'],
    ['formatColumns', 'allowFormatColumns'],
    ['formatRows', 'allowFormatRows'],
    ['insertColumns', 'allowInsertColumns'],
    ['insertRows', 'allowInsertRows'],
    ['deleteColumns', 'allowDeleteColumns'],
    ['deleteRows', 'allowDeleteRows'],
    ['sort', 'allowSort'],
    ['autoFilter', 'allowFilter'],
    ['objects', 'allowNotes'],
  ];
  // every action is protected unless its attribute says 0; objects only when it says 1
  for (const [attr, key] of attrs)
    if (!flag(attr, attr !== 'objects')) (out as Record<string, boolean>)[key] = true;
  const value = e.getAttribute('hashValue');
  const legacy = e.getAttribute('password');
  if (value) {
    const spin = Number(e.getAttribute('spinCount'));
    out.hash = {
      algorithm: e.getAttribute('algorithmName') ?? 'SHA-512',
      value,
      ...(e.getAttribute('saltValue') ? { salt: e.getAttribute('saltValue')! } : {}),
      ...(spin > 0 ? { spinCount: spin } : {}),
    };
  } else if (legacy) out.hash = { algorithm: 'legacy', value: legacy };
  return out;
}

/**
 * Reads the runs (`<r>`) of a string item (`<si>`, `<is>`) shown in a cell of style `style`:
 * their texts and fonts (`<rPr>`), a font name, size or color the same as the cell's font left
 * out (Excel and LibreOffice write a whole font on every run; what the cell has already is not a
 * look of the run's). Null when the item has no runs or none has a look of its own.
 */
function runReader(
  styles: Document | null,
  color: ColorReader,
): (item: Element, style: number) => RichTextRun[] | null {
  const list = (name: string, item: string) => {
    const box = styles ? all(styles, name)[0] : undefined;
    return box ? [...box.children].filter((e) => e.localName === item) : [];
  };
  const fonts = list('fonts', 'font');
  const xfs = list('cellXfs', 'xf');
  const val = (e: Element | undefined, name: string) =>
    (e && first(e, name)?.getAttribute('val')) || undefined;
  const bases = new Map<number, { name?: string; size: number; color?: string }>();
  const baseOf = (style: number) => {
    let b = bases.get(style);
    if (!b) {
      const font = fonts[Number(xfs[style]?.getAttribute('fontId') ?? 0)] ?? fonts[0];
      b = {
        name: val(font, 'name'),
        size: Number(val(font, 'sz') ?? 11),
        color: font ? color(first(font, 'color')) : undefined,
      };
      bases.set(style, b);
    }
    return b;
  };
  const on = (props: Element, name: string) => {
    const e = first(props, name);
    const v = e?.getAttribute('val');
    return !!e && v !== '0' && v !== 'false' && v !== 'none';
  };
  return (item, style) => {
    const runList = [...item.children].filter((e) => e.localName === 'r');
    if (!runList.length) return null;
    const { name: plainName, size: plainSize, color: plainColor } = baseOf(style);
    const runs: RichTextRun[] = runList.map((r) => {
      const text = all(r, 't')
        .map((t) => t.textContent ?? '')
        .join('');
      const props = [...r.children].find((e) => e.localName === 'rPr');
      if (!props) return { text };
      const name = val(props, 'rFont');
      const size = Number(val(props, 'sz'));
      const c = color(first(props, 'color'));
      return {
        text,
        ...runLook({
          bold: on(props, 'b'),
          italic: on(props, 'i'),
          underline: on(props, 'u'),
          strike: on(props, 'strike'),
          color: c && c !== plainColor ? c : undefined,
          fontFamily: name && name !== plainName ? name : undefined,
          fontSize: size > 0 && size !== plainSize ? size : undefined,
        }),
      };
    });
    const clean = cleanRuns({ richText: runs });
    return clean.some(hasLook) ? clean : null;
  };
}

/** The rows of the sheet at `index` that gridnova's export marked as not data, in order. */
function summaryRowsIn(files: Map<string, Uint8Array>, index: number): number[] {
  const book = xml(files.get('xl/workbook.xml'));
  const rows = new Set<number>();
  for (const d of book ? all(book, 'definedName') : []) {
    if (d.getAttribute('localSheetId') !== String(index)) continue;
    if (!isSummaryRowsName(d.getAttribute('name') ?? '')) continue;
    for (const r of summaryRowsOf(d.textContent ?? '')) rows.add(r);
  }
  return [...rows].sort((a, b) => a - b);
}

/** The defined names the sheet at `index` sees: its own over the workbook's. */
function namesOf(files: Map<string, Uint8Array>, index: number): XlsxReadName[] {
  const book = xml(files.get('xl/workbook.xml'));
  const byName = new Map<string, XlsxReadName>();
  for (const d of book ? all(book, 'definedName') : []) {
    const name = d.getAttribute('name') ?? '';
    const formula = (d.textContent ?? '').trim().replace(/^=/, '');
    const hidden = d.getAttribute('hidden');
    if (!name || !formula || /^_xl/i.test(name) || hidden === '1' || hidden === 'true') continue;
    const at = d.getAttribute('localSheetId');
    if (at !== null && Number(at) !== index) continue;
    const key = name.toUpperCase();
    if (at === null && byName.has(key)) continue;
    byName.set(key, { name, formula, local: at !== null });
  }
  return [...byName.values()];
}

/** "B2:C4" (or one cell) → its first cell and size; null when it is not a range. */
function rangeRef(ref: string): { row: number; col: number; rows: number; cols: number } | null {
  const [a, b = a] = ref.split(':');
  const [r0, c0] = cellRef(a);
  const [r1, c1] = cellRef(b);
  if (r0 < 0 || c0 < 0 || r1 < 0 || c1 < 0) return null;
  return {
    row: Math.min(r0, r1),
    col: Math.min(c0, c1),
    rows: Math.abs(r1 - r0) + 1,
    cols: Math.abs(c1 - c0) + 1,
  };
}

/**
 * The formula of a cell's `<f>`: its text, a shared formula's text moved from its first cell
 * to this one (as Excel moves it), or null for none (and for data tables).
 */
function formulaOf(
  f: Element | null,
  row: number,
  col: number,
  shared: Map<string, { formula: string; row: number; col: number }>,
): XlsxReadFormula | null {
  if (!f) return null;
  const type = f.getAttribute('t') ?? 'normal';
  if (type === 'dataTable') return null;
  const text = (f.textContent ?? '').trim();
  if (type === 'shared') {
    const si = f.getAttribute('si') ?? '';
    if (text) {
      shared.set(si, { formula: text, row, col });
      return { row, col, formula: text };
    }
    const base = shared.get(si);
    if (!base) return null;
    return { row, col, formula: shiftReferences(base.formula, row - base.row, col - base.col) };
  }
  if (!text) return null;
  if (type === 'array') {
    const area = rangeRef(f.getAttribute('ref') ?? '');
    if (area && area.rows * area.cols > 1)
      return { row, col, formula: text, rows: area.rows, cols: area.cols };
  }
  return { row, col, formula: text };
}
