/** Reads the first sheet of an .xlsx file into rows of cell values. */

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

/** The cells of the first sheet, row by row. Empty rows at the end are dropped. */
export async function readXlsx(data: Uint8Array | ArrayBuffer): Promise<ImportCell[][]> {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const files = await unzip(bytes);

  // the first sheet, as the workbook lists it
  let sheetPath = 'xl/worksheets/sheet1.xml';
  const book = xml(files.get('xl/workbook.xml'));
  const rels = xml(files.get('xl/_rels/workbook.xml.rels'));
  const sheet = book && all(book, 'sheet')[0];
  if (sheet && rels) {
    const rid =
      sheet.getAttribute('r:id') ?? [...sheet.attributes].find((a) => a.localName === 'id')?.value;
    const target = all(rels, 'Relationship')
      .find((r) => r.getAttribute('Id') === rid)
      ?.getAttribute('Target');
    if (target) sheetPath = target.startsWith('/') ? target.slice(1) : `xl/${target}`;
  }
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

  const dateStyles = (() => {
    const styles = xml(files.get('xl/styles.xml'));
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
    }
  }
  // fill holes, drop trailing empty rows
  const out = Array.from({ length: rows.length }, (_, i) =>
    Array.from({ length: width }, (_, j) => rows[i]?.[j] ?? null),
  );
  while (out.length && out[out.length - 1].every((v) => v === null || v === '')) out.pop();
  return out;
}
