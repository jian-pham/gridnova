import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGrid, type Grid } from '../src';
import { buildDocx } from '../src/export/docx';
import { crc32, zip } from '../src/export/zip';
import type { PrintTable } from '../src/export/pdf/table';

// ------------------------------------------------------------------ helpers

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  void writer.write(data as BufferSource);
  void writer.close();
  return new Uint8Array(await new Response(ds.readable).arrayBuffer());
}

/** Reads a ZIP through its central directory, checking sizes and CRCs of every entry. */
async function unzip(bytes: Uint8Array): Promise<Map<string, string>> {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = bytes.length - 22;
  expect(v.getUint32(end, true)).toBe(0x06054b50);
  const count = v.getUint16(end + 10, true);
  let p = v.getUint32(end + 16, true);
  const out = new Map<string, string>();
  for (let i = 0; i < count; i++) {
    expect(v.getUint32(p, true)).toBe(0x02014b50);
    const method = v.getUint16(p + 10, true);
    const crc = v.getUint32(p + 16, true);
    const packed = v.getUint32(p + 20, true);
    const size = v.getUint32(p + 24, true);
    const nameLen = v.getUint16(p + 28, true);
    const local = v.getUint32(p + 42, true);
    const name = new TextDecoder().decode(bytes.slice(p + 46, p + 46 + nameLen));
    expect(v.getUint32(local, true)).toBe(0x04034b50);
    expect(v.getUint16(local + 8, true)).toBe(method);
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    const raw = bytes.slice(start, start + packed);
    const data = method === 8 ? await inflateRaw(raw) : raw;
    expect(data.length).toBe(size);
    expect(crc32(data)).toBe(crc);
    out.set(name, new TextDecoder().decode(data));
    p += 46 + nameLen + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return out;
}

/** Parses XML strictly: a parse error fails the test. */
function xml(text: string): Document {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  expect(doc.getElementsByTagName('parsererror')).toHaveLength(0);
  return doc;
}

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const all = (doc: Document | Element, tag: string) => [...doc.getElementsByTagNameNS(W, tag)];
const attr = (el: Element | undefined, name: string) => el?.getAttributeNS(W, name) ?? null;
/** Text of each row's cells. */
const cellTexts = (doc: Document) =>
  all(doc, 'tr').map((tr) =>
    all(tr, 'tc').map((tc) =>
      all(tc, 'r')
        .map((r) => (r.getElementsByTagNameNS(W, 'br').length ? '\n' : '') + r.textContent)
        .join(''),
    ),
  );

async function parts(bytes: Uint8Array) {
  const files = await unzip(bytes);
  return { files, doc: xml(files.get('word/document.xml')!) };
}

function table(rows: number, cols = 2): PrintTable {
  return {
    columns: Array.from({ length: cols }, (_, i) => ({
      width: 100,
      align: i === 1 ? ('right' as const) : ('left' as const),
    })),
    header: [Array.from({ length: cols }, (_, i) => ({ text: `Col ${i}` }))],
    rows: Array.from({ length: rows }, (_, r) => ({
      kind: 'data' as const,
      cells: Array.from({ length: cols }, (_, c) => ({ text: `r${r}c${c}` })),
    })),
  };
}

// ------------------------------------------------------------------ zip

describe('zip with deflate', () => {
  it('deflates entries when asked and stores those that would grow', async () => {
    const text = 'abc'.repeat(5000);
    const bytes = zip(
      [
        { name: 'a.txt', data: text },
        { name: 'b.bin', data: new Uint8Array([1, 2, 3]) },
      ],
      { compress: true },
    );
    expect(bytes.length).toBeLessThan(500);
    const files = await unzip(bytes);
    expect(files.get('a.txt')).toBe(text);
    const v = new DataView(bytes.buffer);
    expect(v.getUint16(8, true)).toBe(8); // a.txt deflated
    // stored by default, as the .xlsx export writes
    const stored = zip([{ name: 'a.txt', data: text }]);
    expect(new DataView(stored.buffer).getUint16(8, true)).toBe(0);
    expect((await unzip(stored)).get('a.txt')).toBe(text);
  });
});

// ------------------------------------------------------------------ writer

describe('Word writer', () => {
  it('writes a package Word opens: content types, relationships, document, styles', async () => {
    const { files, doc } = await parts(buildDocx(table(2), { title: 'Orders' }));
    expect([...files.keys()].sort()).toEqual([
      '[Content_Types].xml',
      '_rels/.rels',
      'docProps/core.xml',
      'word/_rels/document.xml.rels',
      'word/document.xml',
      'word/styles.xml',
    ]);
    for (const text of files.values()) xml(text);
    expect(files.get('[Content_Types].xml')).toContain('wordprocessingml.document.main+xml');
    expect(files.get('_rels/.rels')).toContain('Target="word/document.xml"');
    expect(files.get('docProps/core.xml')).toContain('<dc:title>Orders</dc:title>');
    expect(cellTexts(doc)).toEqual([
      ['Col 0', 'Col 1'],
      ['r0c0', 'r0c1'],
      ['r1c0', 'r1c1'],
    ]);
    // the title is the first paragraph, before the table
    const body = all(doc, 'body')[0];
    expect(body.firstElementChild!.localName).toBe('p');
    expect(body.firstElementChild!.textContent).toBe('Orders');
    // the section's properties come last
    expect(body.lastElementChild!.localName).toBe('sectPr');
  });

  it('sizes the page and scales the columns to the text width', async () => {
    const portrait = (await parts(buildDocx(table(1, 2)))).doc;
    const pgSz = all(portrait, 'pgSz')[0];
    expect([attr(pgSz, 'w'), attr(pgSz, 'h'), attr(pgSz, 'orient')]).toEqual([
      '11906',
      '16838',
      null,
    ]);
    // A4 11906 twips minus two margins of 680
    const cols = all(portrait, 'gridCol').map((c) => Number(attr(c, 'w')));
    expect(cols).toEqual([5273, 5273]);
    expect(attr(all(portrait, 'tblW')[0], 'w')).toBe('10546');

    const wide = (await parts(buildDocx(table(1, 12)))).doc;
    expect(attr(all(wide, 'pgSz')[0], 'orient')).toBe('landscape');
    const wideCols = all(wide, 'gridCol').map((c) => Number(attr(c, 'w')));
    expect(wideCols.reduce((a, b) => a + b, 0)).toBe(16838 - 2 * 680);

    const letter = (await parts(buildDocx(table(1), { pageSize: 'letter', margin: 72 }))).doc;
    expect(attr(all(letter, 'pgSz')[0], 'w')).toBe('12240');
    expect(attr(all(letter, 'pgMar')[0], 'left')).toBe('1440');
  });

  it('repeats header rows, spans header groups, shades group rows and rules the total', async () => {
    const t: PrintTable = {
      columns: [
        { width: 100, align: 'left' },
        { width: 100, align: 'right' },
        { width: 100, align: 'right' },
      ],
      header: [
        [{ text: 'Who' }, { text: 'Amounts', span: 2 }],
        [{ text: 'Name' }, { text: 'Qty' }, { text: 'Price' }],
      ],
      rows: [
        { kind: 'group', cells: [{ text: 'Hanoi (1)' }, { text: '2' }, { text: '' }] },
        { kind: 'data', cells: [{ text: 'Ann', indent: 16 }, { text: '2' }, { text: '1.5' }] },
        { kind: 'total', cells: [{ text: 'Total' }, { text: '2' }, { text: '' }] },
      ],
    };
    const { doc } = await parts(buildDocx(t));
    const rows = all(doc, 'tr');
    expect(rows.map((r) => all(r, 'tblHeader').length)).toEqual([1, 1, 0, 0, 0]);
    expect(attr(all(rows[0], 'gridSpan')[0], 'val')).toBe('2');
    expect(attr(all(rows[0], 'jc')[1], 'val')).toBe('center');
    expect(attr(all(rows[1], 'jc')[1], 'val')).toBe('right');
    expect(attr(all(rows[2], 'shd')[0], 'fill')).toBe('F4F4F4');
    expect(all(rows[2], 'b').length).toBeGreaterThan(0);
    expect(all(rows[3], 'b')).toHaveLength(0);
    expect(attr(all(rows[3], 'ind')[0], 'left')).toBe('240'); // 16 px = 240 twips
    expect(attr(all(rows[4], 'top')[0], 'sz')).toBe('12');
    // empty cells still hold a paragraph, as Word requires
    expect(all(rows[2], 'tc').every((tc) => all(tc, 'p').length === 1)).toBe(true);
  });

  it('escapes XML, keeps spaces and turns line breaks into breaks', async () => {
    const t = table(1);
    t.rows[0].cells[0].text = ' a <b> & "c"\u0001\nnext ';
    const { doc } = await parts(buildDocx(t));
    expect(cellTexts(doc)[1][0]).toBe(' a <b> & "c"\nnext ');
  });

  it('writes the page label with PAGE and NUMPAGES fields in a footer', async () => {
    const { files } = await parts(
      buildDocx(table(1), {
        pageLabel: ['Trang ', { field: 'PAGE' }, '/', { field: 'NUMPAGES' }],
      }),
    );
    const footer = xml(files.get('word/footer1.xml')!);
    expect(all(footer, 'instrText').map((i) => i.textContent!.trim())).toEqual([
      'PAGE',
      'NUMPAGES',
    ]);
    expect(all(footer, 't').map((t) => t.textContent)).toEqual(['Trang ', '1', '/', '1']);
    expect(files.get('word/_rels/document.xml.rels')).toContain('Target="footer1.xml"');
    expect(files.get('[Content_Types].xml')).toContain('/word/footer1.xml');
    expect(files.get('word/document.xml')).toContain('<w:footerReference w:type="default"');
  });
});

// ------------------------------------------------------------------ grid API

interface Row {
  id: number;
  name: string;
  city: string;
  qty: number;
  ok: boolean;
}

let host: HTMLElement;
let grid: Grid<Row>;

afterEach(() => {
  grid?.destroy();
  host?.remove();
  vi.restoreAllMocks();
});

function make(extra: Record<string, unknown> = {}): Grid<Row> {
  host = document.createElement('div');
  document.body.appendChild(host);
  return createGrid<Row>(host, {
    columns: [
      { header: 'Customer', children: [{ field: 'name', header: 'Tên' }, { field: 'city' }] },
      { field: 'qty', type: 'number', aggregate: 'sum' },
      { field: 'ok', type: 'boolean' },
    ],
    rowData: [
      { id: 1, name: 'Nguyễn Văn An', city: 'Hà Nội', qty: 1000, ok: true },
      { id: 2, name: 'Bình', city: 'Huế', qty: 2500, ok: false },
      { id: 3, name: 'Chi', city: 'Hà Nội', qty: 1, ok: true },
    ],
    getRowId: (r) => r.id,
    pagination: true,
    pageSize: 2,
    ...extra,
  });
}

describe('grid.getWordBytes', () => {
  it('writes every page of rows, formatted, with header groups, totals and page numbers', async () => {
    grid = make();
    const { files, doc } = await parts(grid.getWordBytes({ title: 'Đơn hàng' }));
    expect(cellTexts(doc)).toEqual([
      ['Customer', '', ''],
      ['Tên', 'city', 'qty', 'ok'],
      ['Nguyễn Văn An', 'Hà Nội', '1,000', '✓'],
      ['Bình', 'Huế', '2,500', ''],
      ['Chi', 'Hà Nội', '1', '✓'],
      ['Total', '', '3,501', ''],
    ]);
    expect(all(doc, 't')[0].textContent).toBe('Đơn hàng');
    const footer = files.get('word/footer1.xml')!;
    expect(footer).toContain('Page ');
    expect(footer).toContain(' of ');
  });

  it('writes cell formats unless includeCellFormats is false', async () => {
    grid = make({
      cellFormats: [
        { rowId: 1, colId: 'name', format: { bold: true, italic: true, color: '#c00000' } },
        {
          rowId: 2,
          colId: 'qty',
          format: { underline: true, background: '#ffff00', align: 'center' },
        },
        { rowId: 3, colId: 'city', format: { color: 'tomato' } },
      ],
    });
    const { doc } = await parts(grid.getWordBytes());
    const rows = all(doc, 'tr');
    const name = all(rows[2], 'tc')[0];
    expect(all(name, 'b')).toHaveLength(1);
    expect(all(name, 'i')).toHaveLength(1);
    expect(attr(all(name, 'color')[0], 'val')).toBe('C00000');
    const qty = all(rows[3], 'tc')[2];
    expect(attr(all(qty, 'u')[0], 'val')).toBe('single');
    expect(attr(all(qty, 'shd')[0], 'fill')).toBe('FFFF00');
    expect(attr(all(qty, 'jc')[0], 'val')).toBe('center');
    // a named CSS color cannot go into the file
    expect(all(all(rows[4], 'tc')[1], 'color')).toHaveLength(0);

    const plain = (await parts(grid.getWordBytes({ includeCellFormats: false }))).doc;
    expect(all(all(all(plain, 'tr')[2], 'tc')[0], 'b')).toHaveLength(0);
  });

  it('follows the export options and localeText for the footer', async () => {
    grid = make({ localeText: { pdfPageNumber: 'Trang {page}/{pages}' } });
    const { files, doc } = await parts(
      grid.getWordBytes({
        columns: ['name', 'qty'],
        orientation: 'landscape',
        fontSize: 11,
        fontFamily: 'Arial',
      }),
    );
    expect(cellTexts(doc)[1]).toEqual(['Tên', 'qty']);
    expect(attr(all(doc, 'pgSz')[0], 'orient')).toBe('landscape');
    const styles = xml(files.get('word/styles.xml')!);
    expect(attr(all(styles, 'rFonts')[0], 'ascii')).toBe('Arial');
    expect(attr(all(styles, 'sz')[0], 'val')).toBe('22');
    const footer = xml(files.get('word/footer1.xml')!);
    expect(all(footer, 't').map((t) => t.textContent)).toEqual(['Trang ', '1', '/', '1']);

    const noFooter = await parts(grid.getWordBytes({ pageNumbers: false }));
    expect(noFooter.files.has('word/footer1.xml')).toBe(false);
  });

  it('downloads export.docx', () => {
    grid = make();
    const create = vi.fn((_: Blob) => 'blob:x');
    const revoke = vi.fn();
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    grid.exportWord({ fileName: 'orders' });
    expect(click).toHaveBeenCalled();
    const blob = create.mock.calls[0][0];
    expect(blob.type).toBe(
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    );
    const a = click.mock.contexts[0] as HTMLAnchorElement;
    expect(a.download).toBe('orders.docx');
  });
});
