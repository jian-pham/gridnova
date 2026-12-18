import { afterEach, describe, expect, it } from 'vitest';
import {
  createGrid,
  getWorkbookBytes,
  linkSheets,
  readXlsxSheet,
  type Grid,
  type GridOptions,
} from '../src';
import { sheetLayout, toExcelFormula, type ExcelFormulaContext } from '../src/export/excelFormula';

interface Row {
  id: number;
  item: string;
  qty: number;
  price: number;
  total?: unknown;
  [key: string]: unknown;
}

const hosts: HTMLElement[] = [];
const grids: Grid<Row>[] = [];

const rows = (): Row[] => [
  { id: 1, item: 'pen', qty: 3, price: 2, total: '=B1*C1' },
  { id: 2, item: 'book', qty: 1, price: 12, total: '=qty*price' },
  { id: 3, item: 'cup', qty: 4, price: 5, total: '=B3/0' },
  { id: 4, item: 'sum', qty: 0, price: 0, total: '=SUM(D1:D2)' },
];

function make(options: Partial<GridOptions<Row>> = {}): Grid<Row> {
  const host = document.createElement('div');
  document.body.appendChild(host);
  hosts.push(host);
  const grid = createGrid<Row>(host, {
    columns: [
      { field: 'item' },
      { field: 'qty', type: 'number' },
      { field: 'price', type: 'number' },
      { field: 'total', type: 'number', formulas: true },
    ],
    rowData: rows(),
    getRowId: (r) => r.id,
    editable: true,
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

/** The formula of each cell of a sheet part that has one, by address. */
function formulas(xml: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of xml.matchAll(/<c r="([A-Z]+\d+)"[^>]*><f[^>]*>([^<]*)<\/f>/g))
    out[m[1]] = m[2]
      .replace(/&amp;/g, '&')
      .replace(/&quot;/g, '"')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>');
  return out;
}

const sheetXml = (bytes: Uint8Array, n = 1) => parts(bytes).get(`xl/worksheets/sheet${n}.xml`)!;

describe('Excel export of formulas', () => {
  it('writes typed formulas with their results, under the header row', () => {
    const bytes = make().getExcelBytes();
    const xml = sheetXml(bytes);
    // row 1 holds the headers: sheet row 1 is file row 2
    expect(formulas(xml)).toEqual({ D2: 'B2*C2', D3: 'B3*C3', D4: 'B4/0', D5: 'SUM(D2:D3)' });
    expect(xml).toMatch(/<c r="D2"[^>]*><f>B2\*C2<\/f><v>6<\/v><\/c>/);
    expect(xml).toMatch(/<c r="D4" t="e"[^>]*><f>B4\/0<\/f><v>#DIV\/0!<\/v><\/c>/);
    expect(parts(bytes).get('xl/workbook.xml')).toContain('<calcPr fullCalcOnLoad="1"/>');
  });

  it('opens again with readXlsx and its cached values', async () => {
    const sheet = await readXlsxSheet(make().getExcelBytes());
    expect(sheet.cells.map((r) => r[3])).toEqual(['total', 6, 12, null, 18]);
  });

  it("writes values only with formulas: 'values', or formatted text", () => {
    const grid = make();
    const plain = sheetXml(grid.getExcelBytes({ formulas: 'values' }));
    expect(plain).not.toContain('<f>');
    expect(parts(grid.getExcelBytes({ formulas: 'values' })).get('xl/workbook.xml')).not.toContain(
      'calcPr',
    );
    expect(sheetXml(grid.getExcelBytes({ formatted: true }))).not.toContain('<f>');
  });

  it('maps addresses to the exported columns and to sorted rows', () => {
    const grid = make();
    grid.setColumnVisible('item', false);
    grid.setSortModel([{ colId: 'qty', dir: 'asc' }]);
    const xml = sheetXml(grid.getExcelBytes());
    // without item, qty is A; rows by qty: sum, book, pen, cup
    const f = formulas(xml);
    expect(f.C4).toBe('A4*B4'); // pen, sheet row 1, is the third row
    expect(f.C3).toBe('A3*B3'); // book: its field names point to its own row
    expect(f.C5).toBe('A5/0');
    // D1:D2 is pen and book, now in the other order: the value only
    expect(f.C2).toBeUndefined();
    expect(xml).toMatch(/<c r="C2"[^>]*><v>18<\/v>/);
  });

  it('keeps a range whose rows stay side by side after sorting', () => {
    const grid = make();
    grid.setSortModel([{ colId: 'qty', dir: 'desc' }]);
    // cup, pen, book, sum: D1:D2 (pen, book) are rows 3 and 4
    expect(formulas(sheetXml(grid.getExcelBytes())).D5).toBe('SUM(D3:D4)');
  });

  it('keeps the value when a referenced column is not exported', () => {
    const xml = sheetXml(make().getExcelBytes({ columns: ['item', 'qty', 'total'] }));
    expect(formulas(xml)).toEqual({ C4: 'B4/0', C5: 'SUM(C2:C3)' });
  });

  it('offsets references by header groups and group rows', () => {
    const grid = make({
      columns: [
        { field: 'item' },
        {
          header: 'Money',
          children: [
            { field: 'qty', type: 'number' },
            { field: 'price', type: 'number' },
          ],
        },
        { field: 'total', type: 'number', formulas: true },
      ],
      rowData: [
        { id: 1, item: 'a', qty: 2, price: 3, total: '=B1*C1' },
        { id: 2, item: 'b', qty: 4, price: 5, total: '=B1+B2' },
      ],
    });
    grid.setGroupBy(['item']);
    grid.expandAll();
    const f = formulas(sheetXml(grid.getExcelBytes()));
    // two header rows; group a, row 1, group b, row 2
    expect(f).toEqual({ D4: 'B4*C4', D6: 'B4+B6' });
  });

  it("writes column formulas into each cell with formulas: 'columns'", () => {
    const grid = make({
      columns: [
        { field: 'item' },
        { field: 'qty', type: 'number' },
        { field: 'price', type: 'number' },
        { colId: 'amount', type: 'number', formula: 'IF(qty > 2 AND price < 5, qty * price, 0)' },
      ],
    });
    expect(sheetXml(grid.getExcelBytes())).not.toContain('<f>');
    const f = formulas(sheetXml(grid.getExcelBytes({ formulas: 'columns' })));
    expect(f.D2).toBe('IF(AND(B2>2,C2<5),B2*C2,0)');
    expect(f.D5).toBe('IF(AND(B5>2,C5<5),B5*C5,0)');
  });

  it('points to other sheets of the workbook by their names in the file', () => {
    const rates = make({
      columns: [{ field: 'item' }, { field: 'qty', type: 'number' }],
      rowData: [
        { id: 1, item: 'vat', qty: 0.1, price: 0 },
        { id: 2, item: 'fee', qty: 5, price: 0 },
      ],
    });
    const orders = make({
      rowData: [
        { id: 1, item: 'a', qty: 10, price: 2, total: '=B1*C1*(1+Rates!B1)' },
        { id: 2, item: 'b', qty: 1, price: 1, total: "=SUM('Q1 rates'!B1:B2)" },
        { id: 3, item: 'c', qty: 1, price: 1, total: '=Missing!B1' },
      ],
    });
    linkSheets({ Rates: rates, Orders: orders, 'Q1 rates': rates });
    const bytes = getWorkbookBytes([
      { grid: orders, sheetName: 'Orders' },
      { grid: rates, sheetName: 'Tax: rates' },
    ]);
    const f = formulas(sheetXml(bytes, 1));
    // the sheet's name in the file lost its colon
    expect(f.D2).toBe("B2*C2*(1+'Tax  rates'!B2)");
    expect(f.D3).toBe("SUM('Tax  rates'!B2:B3)");
    expect(f.D4).toBeUndefined();
    // alone, the other sheet is not in the file: values only
    expect(formulas(sheetXml(orders.getExcelBytes())).D2).toBeUndefined();
  });

  it('leaves out functions Excel lacks; names go in as defined names', () => {
    const grid = make({
      columns: [
        { field: 'item' },
        { field: 'qty', type: 'number' },
        { field: 'price', type: 'number' },
        { field: 'total', formulas: true },
      ],
      rowData: [
        { id: 1, item: 'a', qty: 1, price: 2, total: '=qty*Rate' },
        { id: 2, item: 'b', qty: 3, price: 4, total: '=COALESCE(item, "x")' },
        { id: 3, item: 'c', qty: 5, price: 6, total: '=ROW()' },
        {
          id: 4,
          item: 'd',
          qty: 7,
          price: 8,
          total: '=CONCAT(item, "-", TEXTJOIN(",", TRUE, B1:B2))',
        },
        { id: 5, item: 'e', qty: 9, price: 1, total: '' },
      ],
    });
    grid.defineName('Rate', '0.5');
    const f = formulas(sheetXml(grid.getExcelBytes()));
    expect(f).toEqual({
      D2: 'B2*Rate',
      D5: '_xlfn.CONCAT(A5,"-",_xlfn.TEXTJOIN(",",TRUE,B2:B3))',
    });
  });
});

describe('toExcelFormula', () => {
  // three sheet columns and rows, all exported in place under one header row
  const layout = sheetLayout([0, 1, 2], [2, 3, 4]);
  const ctx: ExcelFormulaContext = {
    name: (name) => (name === 'qty' ? { col: 1, row: 7 } : null),
    isName: (name) => name === 'qty',
    sheet: (name) => (name === undefined ? { layout } : null),
  };
  const x = (src: string) => toExcelFormula(src, ctx);

  it('writes operators as Excel reads them', () => {
    expect(x('A1 == B1')?.formula).toBe('A2=B2');
    expect(x('A1 != "a ""b"""')?.formula).toBe('A2<>"a ""b"""');
    expect(x('-2^2')?.formula).toBe('-(2^2)');
    expect(x('2^3^2')?.formula).toBe('2^(3^2)');
    expect(x('(1+2)*3-(4-5)')?.formula).toBe('(1+2)*3-(4-5)');
    expect(x('qty*2 OR FALSE')?.formula).toBe('OR(B7*2,FALSE)');
    expect(x('50%')?.formula).toBe('50%');
    expect(x('$A$1+A$2+$B3')?.formula).toBe('$A$2+A$3+$B4');
    expect(x('SUM(A:A)')?.formula).toBe('SUM(A$2:A$4)');
    expect(x('SUM(A1:B9)')?.formula).toBe('SUM(A2:B4)');
  });

  it('makes cell-by-cell range arithmetic an array formula', () => {
    expect(x('SUM(A1:A3*B1:B3)')).toEqual({ formula: 'SUM(A2:A4*B2:B4)', array: true });
    expect(x('SUM(A1:A3)')).toEqual({ formula: 'SUM(A2:A4)', array: false });
    expect(x('A1:A3*2')).toBeNull();
  });

  it('gives null for what the file cannot hold', () => {
    expect(x('A9')).toBeNull();
    expect(x('D1')).toBeNull();
    expect(x('price')).toBeNull();
    expect(x('Other!A1')).toBeNull();
    expect(x('MYFN(1)')).toBeNull();
    expect(x('1 +')).toBeNull();
    const gap = sheetLayout([0, 1], [2, 4]);
    const split = { ...ctx, sheet: () => ({ layout: gap }) };
    expect(toExcelFormula('SUM(A1:A2)', split)).toBeNull();
    expect(toExcelFormula('A2', split)?.formula).toBe('A4');
  });
});
