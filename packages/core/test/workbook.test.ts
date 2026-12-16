import { afterEach, describe, expect, it } from 'vitest';
import {
  buildWorkbook,
  buildXlsx,
  createGrid,
  getWorkbookBytes,
  readXlsx,
  type Grid,
  type GridOptions,
} from '../src';
import { toArgb } from '../src/export/xlsx';

interface Row {
  id: number;
  name: string;
  qty: number;
}

const hosts: HTMLElement[] = [];
const grids: Grid<Row>[] = [];

function make(options: Partial<GridOptions<Row>> = {}): Grid<Row> {
  const host = document.createElement('div');
  document.body.appendChild(host);
  hosts.push(host);
  const grid = createGrid<Row>(host, {
    columns: [{ field: 'name' }, { field: 'qty', type: 'number' }],
    rowData: [
      { id: 1, name: 'Ann', qty: 3 },
      { id: 2, name: 'Bob', qty: 1 },
    ],
    getRowId: (r) => r.id,
    ...options,
  });
  grids.push(grid);
  return grid;
}

afterEach(() => {
  grids.splice(0).forEach((g) => g.destroy());
  hosts.splice(0).forEach((h) => h.remove());
});

/** The parts of a stored (uncompressed) zip, as text. */
function parts(bytes: Uint8Array): Map<string, string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const dec = new TextDecoder();
  const out = new Map<string, string>();
  let p = 0;
  while (view.getUint32(p, true) === 0x04034b50) {
    const size = view.getUint32(p + 18, true);
    const nameLen = view.getUint16(p + 26, true);
    const name = dec.decode(bytes.subarray(p + 30, p + 30 + nameLen));
    const start = p + 30 + nameLen;
    out.set(name, dec.decode(bytes.subarray(start, start + size)));
    p = start + size;
  }
  return out;
}

/** The `<xf>` of a cell's style index. */
function xfOf(files: Map<string, string>, sheet: string, ref: string): string {
  const s = new RegExp(`<c r="${ref}"(?: [^>]*)? s="(\\d+)"`).exec(files.get(sheet)!);
  if (!s) return '';
  const xfs = /<cellXfs[^>]*>(.*)<\/cellXfs>/.exec(files.get('xl/styles.xml')!)![1];
  return xfs.match(/<xf [^>]*?(?:\/>|>.*?<\/xf>)/g)![Number(s[1])];
}

describe('Excel export of notes and formats', () => {
  it('writes notes as Excel comments with their VML drawing', () => {
    const grid = make({ cellNotes: [{ rowId: 2, colId: 'qty', text: 'Low <stock> & "late"' }] });
    const files = parts(grid.getExcelBytes());
    const sheet = files.get('xl/worksheets/sheet1.xml')!;
    expect(sheet).toContain('<legacyDrawing r:id="rId2"/>');
    expect(sheet.indexOf('<legacyDrawing')).toBeGreaterThan(sheet.indexOf('</sheetData>'));
    const comments = files.get('xl/comments1.xml')!;
    expect(comments).toContain('<comment ref="B3" authorId="0">');
    expect(comments).toContain('Low &lt;stock&gt; &amp; &quot;late&quot;');
    const vml = files.get('xl/drawings/vmlDrawing1.vml')!;
    expect(vml).toContain('<x:Row>2</x:Row><x:Column>1</x:Column>');
    expect(files.get('xl/worksheets/_rels/sheet1.xml.rels')).toContain('Target="../comments1.xml"');
    const types = files.get('[Content_Types].xml')!;
    expect(types).toContain('PartName="/xl/comments1.xml"');
    expect(types).toContain('Extension="vml"');
  });

  it('writes no comment parts without notes, or with includeNotes: false', () => {
    const plain = parts(make().getExcelBytes());
    expect(plain.has('xl/comments1.xml')).toBe(false);
    expect(plain.get('xl/worksheets/sheet1.xml')).not.toContain('legacyDrawing');
    const grid = make({ cellNotes: [{ rowId: 1, colId: 'name', text: 'n' }] });
    expect(parts(grid.getExcelBytes({ includeNotes: false })).has('xl/comments1.xml')).toBe(false);
  });

  it('writes cell formats as fonts, fills and alignment, keeping number formats', () => {
    const grid = make({
      columns: [
        { field: 'name' },
        { field: 'qty', type: 'number', numberFormat: { minimumFractionDigits: 2 } },
      ],
      cellFormats: [
        { rowId: 1, colId: 'name', format: { bold: true, italic: true, color: '#f00' } },
        { rowId: 2, colId: 'qty', format: { background: 'rgb(254, 249, 195)', align: 'center' } },
      ],
    });
    const files = parts(grid.getExcelBytes());
    const styles = files.get('xl/styles.xml')!;
    expect(styles).toContain('<font><b/><i/><sz val="11"/><color rgb="FFFF0000"/>');
    expect(styles).toContain('<fgColor rgb="FFFEF9C3"/>');
    const name = xfOf(files, 'xl/worksheets/sheet1.xml', 'A2');
    expect(name).toMatch(/applyFont="1"/);
    const qty = xfOf(files, 'xl/worksheets/sheet1.xml', 'B3');
    expect(qty).toMatch(/numFmtId="164"/); // the column's #,##0.00 stays
    expect(qty).toMatch(/applyFill="1"/);
    expect(qty).toContain('<alignment horizontal="center"/>');
    // the plain number of row 1 keeps its plain number style
    expect(xfOf(files, 'xl/worksheets/sheet1.xml', 'B2')).not.toMatch(/applyFill/);
  });

  it('leaves formats out with includeCellFormats: false', () => {
    const grid = make({ cellFormats: [{ rowId: 1, colId: 'name', format: { underline: true } }] });
    expect(
      parts(grid.getExcelBytes({ includeCellFormats: false })).get('xl/styles.xml'),
    ).not.toContain('<u/>');
    expect(parts(grid.getExcelBytes()).get('xl/styles.xml')).toContain('<u/>');
  });

  it('turns CSS colors into ARGB, and skips the ones it cannot read', () => {
    expect(toArgb('#abc')).toBe('FFAABBCC');
    expect(toArgb('#a1b2c3')).toBe('FFA1B2C3');
    expect(toArgb('#a1b2c380')).toBe('FFA1B2C3');
    expect(toArgb('rgba(1, 2, 255, 0.5)')).toBe('FF0102FF');
    expect(toArgb('tomato')).toBeNull();
    expect(toArgb(undefined)).toBeNull();
  });
});

describe('workbooks', () => {
  it('writes several grids as the sheets of one file, with unique names', () => {
    const a = make({ cellNotes: [{ rowId: 1, colId: 'name', text: 'on A' }] });
    const b = make({ cellNotes: [{ rowId: 2, colId: 'qty', text: 'on B' }] });
    const c = make();
    const files = parts(
      getWorkbookBytes([
        { grid: a, sheetName: 'Orders' },
        { grid: b, sheetName: 'orders' },
        { grid: c, options: { columns: ['qty'] } },
      ]),
    );
    const book = files.get('xl/workbook.xml')!;
    expect(book).toContain('<sheet name="Orders" sheetId="1" r:id="rId1"/>');
    expect(book).toContain('<sheet name="orders (2)" sheetId="2" r:id="rId2"/>');
    expect(book).toContain('<sheet name="Sheet3" sheetId="3" r:id="rId3"/>');
    const rels = files.get('xl/_rels/workbook.xml.rels')!;
    expect(rels).toContain('Target="worksheets/sheet3.xml"');
    expect(rels).toContain(
      'Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles"',
    );
    expect(files.get('xl/comments1.xml')).toContain('on A');
    expect(files.get('xl/comments2.xml')).toContain('on B');
    expect(files.has('xl/comments3.xml')).toBe(false);
    expect(files.get('xl/drawings/vmlDrawing2.vml')).toContain('data="2"');
    expect(files.get('xl/worksheets/sheet3.xml')).toContain('>qty<');
    expect(files.get('xl/worksheets/sheet3.xml')).not.toContain('>name<');
  });

  it('shares one style part across sheets', () => {
    const bytes = buildWorkbook([
      {
        name: 'A',
        columns: [{ header: 'x' }],
        rows: [['1']],
        cellFormats: [{ row: 0, col: 0, format: { color: '#123456' } }],
      },
      {
        name: 'B',
        columns: [{ header: 'y' }],
        rows: [['2']],
        cellFormats: [{ row: 0, col: 0, format: { color: '#123456' } }],
      },
    ]);
    const files = parts(bytes);
    expect(files.get('xl/styles.xml')!.match(/FF123456/g)).toHaveLength(1);
    expect(xfOf(files, 'xl/worksheets/sheet1.xml', 'A2')).toBe(
      xfOf(files, 'xl/worksheets/sheet2.xml', 'A2'),
    );
  });

  it('still reads back with readXlsx (first sheet, values and dates)', async () => {
    const bytes = buildWorkbook([
      {
        name: 'Data',
        columns: [{ header: 'name' }, { header: 'when', numFmt: 'yyyy-mm-dd' }],
        rows: [['Ann', new Date(2026, 4, 6)]],
        cellFormats: [{ row: 0, col: 1, format: { bold: true, background: '#eee' } }],
        notes: [{ row: 0, col: 0, text: 'note' }],
      },
      { name: 'Other', columns: [{ header: 'z' }], rows: [['no']] },
    ]);
    expect(await readXlsx(bytes)).toEqual([
      ['name', 'when'],
      ['Ann', new Date(2026, 4, 6)],
    ]);
  });

  it('keeps buildXlsx as a one-sheet workbook', () => {
    const files = parts(buildXlsx({ name: 'a/b:c', columns: [{ header: 'h' }], rows: [] }));
    expect(files.get('xl/workbook.xml')).toContain('<sheet name="a b c"');
    expect(files.has('xl/worksheets/sheet2.xml')).toBe(false);
  });

  it('refuses an empty workbook', () => {
    expect(() => buildWorkbook([])).toThrow();
  });
});
