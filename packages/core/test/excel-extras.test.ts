import { afterEach, describe, expect, it } from 'vitest';
import {
  buildWorkbook,
  createGrid,
  getWorkbookBytesAsync,
  readXlsxSheet,
  readXlsxSheetNames,
  type Grid,
  type GridOptions,
} from '../src';
import { pictureSize } from '../src/export/xlsx';

interface Row {
  id: number;
  name: string;
  qty: number;
  status?: string;
  photo?: string;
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
      { id: 1, name: 'Ann', qty: 3, status: 'open', photo: 'a.png' },
      { id: 2, name: 'Bob', qty: 10, status: 'done', photo: 'b.png' },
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

const SHEET = 'xl/worksheets/sheet1.xml';

/** The `<xf>` of a cell's style index. */
function xfOf(files: Map<string, string>, ref: string): string {
  const s = new RegExp(`<c r="${ref}"(?: [^>]*)? s="(\\d+)"`).exec(files.get(SHEET)!);
  if (!s) return '';
  const xfs = /<cellXfs[^>]*>(.*)<\/cellXfs>/.exec(files.get('xl/styles.xml')!)![1];
  return xfs.match(/<xf [^>]*?(?:\/>|>.*?<\/xf>)/g)![Number(s[1])];
}

/** The font and fill of a cell's style. */
function lookOf(files: Map<string, string>, ref: string): { font: string; fill: string } {
  const xf = xfOf(files, ref);
  const styles = files.get('xl/styles.xml')!;
  const fonts = /<fonts[^>]*>(.*?)<\/fonts>/.exec(styles)![1].match(/<font>.*?<\/font>/g)!;
  const fills = /<fills[^>]*>(.*?)<\/fills>/.exec(styles)![1].match(/<fill>.*?<\/fill>/g)!;
  const font = Number(/fontId="(\d+)"/.exec(xf)?.[1] ?? 0);
  const fill = Number(/fillId="(\d+)"/.exec(xf)?.[1] ?? 0);
  return { font: fonts[font], fill: fills[fill] };
}

/** A PNG header of the given size: enough for the type and size checks. */
function png(width: number, height: number): Uint8Array {
  const b = new Uint8Array(33);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const v = new DataView(b.buffer);
  v.setUint32(16, width);
  v.setUint32(20, height);
  return b;
}

describe('Excel export of cell styles', () => {
  const columns: GridOptions<Row>['columns'] = [
    { field: 'name', cellStyle: (p) => (p.row.id === 2 ? { color: '#0000ff' } : undefined) },
    {
      field: 'qty',
      type: 'number',
      conditionalFormats: [
        { condition: { op: 'gt', value: 5 }, className: 'gn-cf-good' },
        { colorScale: { colors: ['#ffffff', '#ff0000'], min: 0, max: 10 } },
      ],
    },
    { field: 'status', cellClass: 'gn-cf-strong my-own', cellStyle: { textAlign: 'center' } },
  ];

  it('writes conditional formats, built-in classes and cellStyle when asked', () => {
    const files = parts(make({ columns }).getExcelBytes({ includeCellStyles: true }));
    // row 2 (Bob): cellStyle color
    expect(lookOf(files, 'A3').font).toContain('<color rgb="FF0000FF"/>');
    expect(xfOf(files, 'A2')).toBe(''); // Ann has no style
    // qty 10: the scale's top color wins over gn-cf-good's fill, its text color stays
    const bob = lookOf(files, 'B3');
    expect(bob.fill).toContain('<fgColor rgb="FFFF0000"/>');
    expect(bob.font).toContain('<color rgb="FF16A34A"/>');
    // qty 3 of 0..10: 30% of the way to red
    expect(lookOf(files, 'B2').fill).toContain('<fgColor rgb="FFFFB3B3"/>');
    // gn-cf-strong is bold; unknown classes are left out; cellStyle aligns
    expect(lookOf(files, 'C2').font).toContain('<b/>');
    expect(xfOf(files, 'C2')).toContain('<alignment horizontal="center"/>');
    // the number format of the column stays on styled numbers
    expect(xfOf(files, 'B2')).toMatch(/applyFill="1"/);
  });

  it('lays cellStyle over the user format, and the user format over rules', () => {
    const grid = make({
      columns: [
        {
          field: 'name',
          conditionalFormats: [{ style: { color: '#00ff00', backgroundColor: '#eeeeee' } }],
          cellStyle: { fontWeight: '700' },
        },
      ],
      cellFormats: [{ rowId: 1, colId: 'name', format: { color: '#ff0000' } }],
    });
    const files = parts(grid.getExcelBytes({ includeCellStyles: true }));
    const ann = lookOf(files, 'A2');
    expect(ann.font).toContain('<b/>');
    expect(ann.font).toContain('<color rgb="FFFF0000"/>');
    expect(ann.fill).toContain('<fgColor rgb="FFEEEEEE"/>');
    expect(lookOf(files, 'A3').font).toContain('<color rgb="FF00FF00"/>');
  });

  it('leaves code styles out by default', () => {
    const files = parts(make({ columns }).getExcelBytes());
    expect(xfOf(files, 'A3')).toBe('');
    expect(files.get('xl/styles.xml')).not.toContain('FF0000FF');
  });
});

describe('Excel export of dropdowns and frozen columns', () => {
  it('writes short lists in the rule, long ones on a hidden sheet', () => {
    const long = Array.from({ length: 40 }, (_, i) => ({ value: i, label: `Option number ${i}` }));
    const grid = make({
      columns: [
        { field: 'name', editor: 'combo', options: ['Ann', 'Bob'] },
        { field: 'status', type: 'select', options: [{ value: 'open', label: 'Open' }, 'done'] },
        { field: 'qty', type: 'select', options: long },
        { field: 'photo', type: 'select', options: ['a, b', 'c'] },
      ],
    });
    const files = parts(grid.getExcelBytes({ includeDropdowns: true }));
    const sheet = files.get(SHEET)!;
    expect(sheet).toContain(
      '<dataValidation type="list" allowBlank="1" showInputMessage="1" showErrorMessage="0" sqref="A2:A1048576"><formula1>&quot;Ann,Bob&quot;</formula1>',
    );
    expect(sheet).toContain(
      'showErrorMessage="1" sqref="B2:B1048576"><formula1>&quot;Open,done&quot;',
    );
    expect(sheet).toContain("<formula1>'Lists'!$A$1:$A$40</formula1>");
    expect(sheet).toContain("<formula1>'Lists'!$B$1:$B$2</formula1>");
    expect(sheet.indexOf('<dataValidations')).toBeGreaterThan(sheet.indexOf('</sheetData>'));
    expect(files.get('xl/workbook.xml')).toContain(
      '<sheet name="Lists" sheetId="2" state="hidden"',
    );
    expect(files.get('xl/worksheets/sheet2.xml')).toContain('Option number 39');
    expect(files.get('xl/worksheets/sheet2.xml')).toContain('<t xml:space="preserve">a, b</t>');
    expect(files.get('xl/_rels/workbook.xml.rels')).toContain('Id="rId3"');
  });

  it('names the list sheet apart from a sheet called Lists', () => {
    const bytes = buildWorkbook([
      {
        name: 'Lists',
        columns: [{ header: 'x' }],
        rows: [],
        validations: [{ col: 0, list: ['a,b', 'c'] }],
      },
    ]);
    const files = parts(bytes);
    expect(files.get(SHEET)).toContain("'Lists (2)'!$A$1:$A$2");
  });

  it('writes no dropdowns by default', () => {
    const grid = make({ columns: [{ field: 'status', type: 'select', options: ['open'] }] });
    expect(parts(grid.getExcelBytes()).get(SHEET)).not.toContain('dataValidation');
  });

  it('freezes the columns pinned left when asked', () => {
    const grid = make({
      columns: [
        { field: 'name', pinned: 'left' },
        { field: 'status', pinned: 'left' },
        { field: 'qty', type: 'number' },
      ],
    });
    const sheet = parts(grid.getExcelBytes({ freezePinnedColumns: true })).get(SHEET)!;
    expect(sheet).toContain(
      '<pane xSplit="2" ySplit="1" topLeftCell="C2" activePane="bottomRight" state="frozen"/>',
    );
    expect(parts(grid.getExcelBytes()).get(SHEET)).toContain(
      '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>',
    );
  });
});

describe('Excel export of pictures', () => {
  const columns: GridOptions<Row>['columns'] = [
    { field: 'name' },
    { field: 'photo', renderer: 'image', image: { height: 40 } },
  ];

  it('places loaded pictures in their cells, once per address', async () => {
    const asked: string[] = [];
    const grid = make({ columns });
    const files = parts(
      await grid.getExcelBytesAsync({
        includeImages: true,
        loadImage: async (src) => {
          asked.push(src);
          return src === 'a.png' ? png(20, 10) : null;
        },
      }),
    );
    expect(asked.sort()).toEqual(['a.png', 'b.png']);
    const sheet = files.get(SHEET)!;
    expect(sheet).toContain('<drawing r:id="rId3"/>');
    // Ann's picture replaces the address; Bob's did not load and keeps it
    expect(sheet).not.toContain('a.png');
    expect(sheet).toContain('b.png');
    expect(sheet).toContain('<row r="2" ht="33" customHeight="1">');
    const drawing = files.get('xl/drawings/drawing1.xml')!;
    expect(drawing).toContain('<xdr:col>1</xdr:col>');
    expect(drawing).toContain('<xdr:row>1</xdr:row>');
    expect(drawing).toContain(`<xdr:ext cx="${80 * 9525}" cy="${40 * 9525}"/>`);
    expect(files.get('xl/drawings/_rels/drawing1.xml.rels')).toContain(
      'Target="../media/image1.png"',
    );
    expect(files.has('xl/media/image1.png')).toBe(true);
    expect(files.get('xl/worksheets/_rels/sheet1.xml.rels')).toContain('/drawing"');
    expect(files.get('[Content_Types].xml')).toContain('<Default Extension="png"');
  });

  it('keeps addresses in the sync export and without includeImages', async () => {
    const grid = make({ columns });
    expect(parts(grid.getExcelBytes({ includeImages: true })).get(SHEET)).toContain('a.png');
    const files = parts(await grid.getExcelBytesAsync({ loadImage: async () => png(1, 1) }));
    expect(files.has('xl/drawings/drawing1.xml')).toBe(false);
  });

  it('shares one picture file between sheets of a workbook', async () => {
    const grid = make({ columns });
    const pic = png(10, 10);
    const options = { includeImages: true, loadImage: async () => pic };
    const files = parts(
      await getWorkbookBytesAsync([
        { grid, options },
        { grid, options },
      ]),
    );
    expect(files.has('xl/media/image1.png')).toBe(true);
    expect(files.has('xl/media/image2.png')).toBe(false);
    expect(files.has('xl/drawings/drawing2.xml')).toBe(true);
  });

  it('reads picture sizes from PNG, GIF and JPEG headers', () => {
    expect(pictureSize(png(300, 200))).toEqual({ width: 300, height: 200 });
    const gif = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 12, 0, 7, 0, 0]);
    expect(pictureSize(gif)).toEqual({ width: 12, height: 7 });
    // SOI, an APP0 segment of 4 bytes, then SOF0 with height 5 and width 6
    const jpeg = new Uint8Array([
      0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 11, 8, 0, 5, 0, 6, 1, 0, 0,
    ]);
    expect(pictureSize(jpeg)).toEqual({ width: 6, height: 5 });
  });
});

describe('Excel import of sheets, notes and formats', () => {
  async function file(): Promise<Uint8Array> {
    const grid = make({
      columns: [{ field: 'id', type: 'number' }, { field: 'name' }, { field: 'qty' }],
      cellNotes: [{ rowId: 2, colId: 'name', text: 'Called twice' }],
      cellFormats: [
        { rowId: 1, colId: 'name', format: { bold: true, color: '#ff0000', align: 'center' } },
        { rowId: 2, colId: 'qty', format: { background: '#fef9c3', italic: true } },
      ],
    });
    const other = make({ rowData: [{ id: 9, name: 'Other', qty: 1 }] });
    return getWorkbookBytesAsync([
      { grid: other, sheetName: 'First' },
      { grid, sheetName: 'Orders' },
    ]);
  }

  it('lists sheets and reads one by name or place', async () => {
    const bytes = await file();
    expect(await readXlsxSheetNames(bytes)).toEqual(['First', 'Orders']);
    const byName = await readXlsxSheet(bytes, { sheet: 'orders' });
    expect(byName.name).toBe('Orders');
    expect(byName.cells[1]).toEqual([1, 'Ann', 3]);
    expect((await readXlsxSheet(bytes, { sheet: 1 })).cells).toEqual(byName.cells);
    expect((await readXlsxSheet(bytes)).cells[1]).toEqual(['Other', 1]);
    await expect(readXlsxSheet(bytes, { sheet: 'Nope' })).rejects.toThrow('"Nope"');
  });

  it('reads notes and RGB formats back', async () => {
    const sheet = await readXlsxSheet(await file(), { sheet: 'Orders' });
    expect(sheet.notes).toEqual([{ row: 2, col: 1, text: 'Called twice' }]);
    expect(sheet.formats).toEqual(
      expect.arrayContaining([
        { row: 1, col: 1, format: { bold: true, color: '#ff0000', align: 'center' } },
        { row: 2, col: 2, format: { italic: true, background: '#fef9c3' } },
      ]),
    );
    // header cells are bold with a fill too; plain cells have nothing
    expect(sheet.formats.some((f) => f.row === 1 && f.col === 0)).toBe(false);
  });

  it('puts notes and formats on imported rows when asked', async () => {
    const bytes = await file();
    const columns: GridOptions<Row>['columns'] = [
      { field: 'id', type: 'number' },
      { field: 'name' },
      { field: 'qty' },
    ];
    const target = make({ columns, rowData: [] });
    await target.importFile(new File([bytes as BlobPart], 'o.xlsx'), {
      sheet: 'Orders',
      includeNotes: true,
      includeCellFormats: true,
    });
    expect(target.getRowData().map((r) => r.name)).toEqual(['Ann', 'Bob']);
    expect(target.getNote(2, 'name')).toBe('Called twice');
    expect(target.getCellFormat(1, 'name')).toEqual({
      bold: true,
      color: '#ff0000',
      align: 'center',
    });
    expect(target.getCellFormat(2, 'qty')).toEqual({ italic: true, background: '#fef9c3' });
    // without the options, values only
    const plain = make({ columns, rowData: [] });
    await plain.importFile(new File([bytes as BlobPart], 'o.xlsx'), { sheet: 'Orders' });
    expect(plain.getNote(2, 'name')).toBeNull();
    expect(plain.getCellFormat(1, 'name')).toBeNull();
  });

  it('puts them on rows updated by key', async () => {
    const bytes = await file();
    const target = make({
      columns: [{ field: 'id', type: 'number' }, { field: 'name' }, { field: 'qty' }],
      rowData: [{ id: 2, name: 'Old', qty: 0 }],
    });
    const result = await target.importFile(new File([bytes as BlobPart], 'o.xlsx'), {
      sheet: 'Orders',
      mode: 'update',
      includeNotes: true,
    });
    expect(result.updated).toBe(1);
    expect(target.getNote(2, 'name')).toBe('Called twice');
  });
});

describe('Excel export of merged headers and cells', () => {
  /** The `<mergeCell>` refs of the sheet. */
  const mergesOf = (files: Map<string, string>) =>
    [...files.get(SHEET)!.matchAll(/<mergeCell ref="([^"]+)"\/>/g)].map((m) => m[1]);

  it('merges a column header down over the header group rows, as the grid draws it', () => {
    const grid = make({
      columns: [
        { field: 'id', header: 'Order' },
        { header: 'Customer', children: [{ field: 'name' }, { field: 'status' }] },
        { field: 'qty', type: 'number' },
      ],
    });
    const files = parts(grid.getExcelBytes());
    const sheet = files.get(SHEET)!;
    expect(mergesOf(files)).toEqual(['A1:A2', 'B1:C1', 'D1:D2']);
    // the text sits in the top cell of the merge, the cell under it is blank
    expect(sheet).toContain('<c r="A1" s="1" t="inlineStr"><is><t>Order</t></is></c>');
    expect(sheet).toMatch(/<c r="A2" s="1" t="inlineStr"><is><t><\/t><\/is><\/c>/);
    expect(sheet).toContain('<c r="B2" s="1" t="inlineStr"><is><t>name</t>');
  });

  it('keeps print and PDF headers in the last row', () => {
    const grid = make({
      columns: [{ field: 'id' }, { header: 'Customer', children: [{ field: 'name' }] }],
    });
    const head = /<thead>(.*)<\/thead>/.exec(grid.getPrintHtml())![1].split('</tr>');
    expect(head[0]).toMatch(/<th[^>]*><\/th><th[^>]*>Customer<\/th>/);
    expect(head[1]).toMatch(/>id<\/th><th[^>]*>name<\/th>/);
  });

  it('leaves cells under a merged area blank, without their notes, formats or pictures', () => {
    const grid = make({
      columns: [{ field: 'name' }, { field: 'qty', type: 'number' }],
      mergeCells: [{ rowId: 1, colId: 'name', rowSpan: 2, colSpan: 2 }],
      cellNotes: [{ rowId: 2, colId: 'qty', text: 'hidden by the merge' }],
      cellFormats: [{ rowId: 2, colId: 'name', format: { bold: true } }],
    });
    const files = parts(grid.getExcelBytes());
    const sheet = files.get(SHEET)!;
    expect(mergesOf(files)).toContain('A2:B3');
    expect(sheet).toContain('Ann');
    expect(sheet).not.toContain('Bob');
    expect(sheet).not.toMatch(/<c r="B2"[^>]*><v>/);
    expect(files.has('xl/comments1.xml')).toBe(false);
  });

  it('drops a merge over cells already merged instead of writing a broken file', () => {
    const grid = make({
      columns: [{ field: 'name' }, { field: 'qty', type: 'number' }],
      mergeCells: [
        { rowId: 1, colId: 'name', rowSpan: 2, colSpan: 2 },
        { rowId: 2, colId: 'qty', rowSpan: 1, colSpan: 1 },
        { rowId: 2, colId: 'name', rowSpan: 1, colSpan: 2 },
      ],
    });
    expect(mergesOf(parts(grid.getExcelBytes()))).toEqual(['A2:B3']);
    // the builder guards sheets built by hand too
    const bytes = buildWorkbook([
      {
        name: 'S',
        columns: [{ header: 'a' }, { header: 'b' }],
        rows: [
          ['x', 'y'],
          ['z', 'w'],
        ],
        merges: [
          { row: 0, col: 0, rows: 2 },
          { row: 1, col: 0, rows: 1, cols: 2 },
        ],
      },
    ]);
    expect(mergesOf(parts(bytes))).toEqual(['A2:A3']);
  });

  it('stops a merge at group rows and where the exported columns leave the grid order', () => {
    const grid = make({
      columns: [{ field: 'status' }, { field: 'name' }, { field: 'qty', type: 'number' }],
      rowData: [
        { id: 1, name: 'Ann', qty: 3, status: 'open' },
        { id: 2, name: 'Bob', qty: 10, status: 'open' },
        { id: 3, name: 'Cy', qty: 1, status: 'done' },
      ],
      groupBy: ['status'],
      groupDefaultExpanded: true,
      mergeCells: [{ rowId: 3, colId: 'name', rowSpan: 3, colSpan: 2 }],
    });
    // rows 2-6: group "done", Cy, group "open", Ann, Bob: the merge keeps to Cy's row
    expect(mergesOf(parts(grid.getExcelBytes()))).toEqual(['B3:C3']);
    // qty exported before name: name is last, so the area has one cell and no merge
    const reordered = parts(grid.getExcelBytes({ columns: ['status', 'qty', 'name'] }));
    expect(mergesOf(reordered)).toEqual([]);
  });
});
