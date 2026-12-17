/** Reads a sheet of an .xlsx file: rows of cell values, and its notes and cell formats. */
import type { CellFormat } from '../types/cells';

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
  const m = /^([A-Z]+)(\d+)$/.exec(ref);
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

/** Excel serial date (1900 system) → local Date. */
function fromSerial(n: number): Date {
  const ms = Math.round((n - 25569) * 86400000);
  const utc = new Date(ms);
  return new Date(
    utc.getUTCFullYear(),
    utc.getUTCMonth(),
    utc.getUTCDate(),
    utc.getUTCHours(),
    utc.getUTCMinutes(),
    utc.getUTCSeconds(),
  );
}

/** Which sheet to read. */
export interface XlsxReadOptions {
  /** The sheet's name (case ignored) or its place among the workbook's sheets, from 0. Default 0. */
  sheet?: string | number;
}

/** A sheet as `readXlsxSheet` reads it. `row` and `col` are 0-based places in `cells`. */
export interface XlsxReadSheet {
  name: string;
  /** The cells row by row, as `readXlsx` returns them. */
  cells: ImportCell[][];
  /** Notes (Excel comments) on cells. */
  notes: Array<{ row: number; col: number; text: string }>;
  /**
   * Cell formats: bold, italic, underline, text and fill colors given as RGB (not theme colors),
   * and left / center / right alignment. Only cells whose style has one of them.
   */
  formats: Array<{ row: number; col: number; format: CellFormat }>;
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

/** The sheets the workbook lists, in order, with their parts. */
function sheetsOf(files: Map<string, Uint8Array>): Array<{ name: string; path: string }> {
  const book = xml(files.get('xl/workbook.xml'));
  if (!book)
    return files.has('xl/worksheets/sheet1.xml')
      ? [{ name: 'Sheet1', path: 'xl/worksheets/sheet1.xml' }]
      : [];
  const rels = relsOf(files, 'xl/workbook.xml').byId;
  return all(book, 'sheet').map((s, i) => ({
    name: s.getAttribute('name') ?? `Sheet${i + 1}`,
    path: rels.get(relId(s) ?? '') ?? `xl/worksheets/sheet${i + 1}.xml`,
  }));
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

/** `#rrggbb` from Excel's `AARRGGBB` (or `RRGGBB`), or undefined. */
function rgbOf(e: Element | null | undefined): string | undefined {
  const v = e?.getAttribute('rgb');
  if (!v || !/^([0-9a-f]{2})?[0-9a-f]{6}$/i.test(v)) return undefined;
  return `#${v.slice(-6).toLowerCase()}`;
}

/** The cell format of each cell style (index in `cellXfs`) that has one. */
function formatsOf(styles: Document | null): Map<number, CellFormat> {
  const out = new Map<number, CellFormat>();
  if (!styles) return out;
  const list = (name: string, item: string) => {
    const box = all(styles, name)[0];
    return box ? [...box.children].filter((e) => e.localName === item) : [];
  };
  const fonts = list('fonts', 'font');
  const fills = list('fills', 'fill');
  const on = (font: Element, name: string) => {
    const e = first(font, name);
    const v = e?.getAttribute('val');
    return !!e && v !== '0' && v !== 'false' && v !== 'none';
  };
  // the workbook's normal text color is not a format of its own
  const plainColor = fonts[0] && rgbOf(first(fonts[0], 'color'));
  list('cellXfs', 'xf').forEach((xf, i) => {
    const f: CellFormat = {};
    const font = fonts[Number(xf.getAttribute('fontId') ?? 0)];
    if (font) {
      if (on(font, 'b')) f.bold = true;
      if (on(font, 'i')) f.italic = true;
      if (on(font, 'u')) f.underline = true;
      const color = rgbOf(first(font, 'color'));
      if (color && color !== plainColor) f.color = color;
    }
    const pattern = fills[Number(xf.getAttribute('fillId') ?? 0)];
    const pf = pattern && first(pattern, 'patternFill');
    if (pf?.getAttribute('patternType') === 'solid') {
      const fill = rgbOf(first(pf, 'fgColor'));
      if (fill) f.background = fill;
    }
    const align = first(xf, 'alignment')?.getAttribute('horizontal');
    if (align === 'left' || align === 'center' || align === 'right') f.align = align;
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

  const strings = (() => {
    const sst = xml(files.get('xl/sharedStrings.xml'));
    if (!sst) return [];
    return all(sst, 'si').map((si) =>
      all(si, 't')
        .filter((t) => t.parentElement?.localName !== 'rPh') // skip phonetic hints
        .map((t) => t.textContent ?? '')
        .join(''),
    );
  })();

  const styles = xml(files.get('xl/styles.xml'));
  const cellFormats = formatsOf(styles);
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
  for (const row of all(doc, 'row')) {
    let r = Number(row.getAttribute('r') ?? rows.length + 1) - 1;
    if (!(r >= 0)) r = rows.length;
    const line: ImportCell[] = (rows[r] ??= []);
    let next = 0;
    for (const c of [...row.children].filter((e) => e.localName === 'c')) {
      const ref = c.getAttribute('r');
      const ci = ref ? cellRef(ref)[1] : next;
      next = ci + 1;
      const type = c.getAttribute('t') ?? 'n';
      const v = first(c, 'v')?.textContent ?? null;
      let value: ImportCell = null;
      if (type === 's') value = v === null ? null : (strings[Number(v)] ?? '');
      else if (type === 'inlineStr') {
        const is = first(c, 'is');
        value = is
          ? all(is, 't')
              .map((t) => t.textContent ?? '')
              .join('')
          : '';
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
      const format = cellFormats.get(Number(c.getAttribute('s') ?? 0));
      if (format && ci >= 0) formats.push({ row: r, col: ci, format: { ...format } });
    }
  }
  // fill holes, drop trailing empty rows
  const out = Array.from({ length: rows.length }, (_, i) =>
    Array.from({ length: width }, (_, j) => rows[i]?.[j] ?? null),
  );
  while (out.length && out[out.length - 1].every((v) => v === null || v === '')) out.pop();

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
  return { name: picked.name, cells: out, notes, formats };
}
