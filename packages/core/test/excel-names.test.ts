import { afterEach, describe, expect, it } from 'vitest';
import {
  buildWorkbook,
  createGrid,
  getWorkbookBytes,
  linkSheets,
  readXlsxSheet,
  type Grid,
  type GridOptions,
} from '../src';
import { sheetLayout, toExcelFormula, type ExcelFormulaContext } from '../src/export/excelFormula';
import { cellFormulas, definedNames, packageProblems, zipParts } from './helpers/xlsxParts';

interface Row {
  id: number;
  item: string;
  qty: number | string | null;
  price: number | null;
  total?: unknown;
  [key: string]: unknown;
}

const hosts: HTMLElement[] = [];
const grids: Grid<Row>[] = [];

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
    rowData: [
      { id: 1, item: 'pen', qty: 3, price: 2, total: '=qty*Rate' },
      { id: 2, item: 'book', qty: 1, price: 12, total: '=SUM(Prices)' },
      { id: 3, item: 'cup', qty: 4, price: 5, total: '=Prices*2' },
      { id: 4, item: 'mug', qty: 2, price: 1, total: null },
    ],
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

const sheetXml = (bytes: Uint8Array, n = 1) => zipParts(bytes).get(`xl/worksheets/sheet${n}.xml`)!;
const workbookXml = (bytes: Uint8Array) => zipParts(bytes).get('xl/workbook.xml')!;

describe('Excel export of named ranges', () => {
  it('writes the grid names as defined names of the sheet, and formulas using them', () => {
    const grid = make({ names: { Rate: '0.5', Prices: '=C1:C4' } });
    grid.setValue(3, 'total', null);
    const bytes = grid.getExcelBytes();
    expect(definedNames(workbookXml(bytes))).toEqual({
      'Rate@0': '0.5',
      'Prices@0': "'Sheet1'!$C$2:$C$5",
    });
    const f = cellFormulas(sheetXml(bytes));
    expect(f.D2).toBe('B2*Rate');
    expect(f.D3).toBe('SUM(Prices)');
    // the cached results are the grid's
    expect(sheetXml(bytes)).toMatch(/<c r="D3"[^>]*><f>SUM\(Prices\)<\/f><v>20<\/v>/);
    // the definitions go before calcPr, as the schema orders them
    expect(workbookXml(bytes)).toMatch(/<\/sheets><definedNames>.*<\/definedNames><calcPr/);
  });

  it('uses the file name of the sheet and the exported places of the cells', () => {
    const grid = make({ names: { Prices: 'C1:C4', Top: '$B$1' } });
    grid.setColumnVisible('item', false);
    const names = definedNames(workbookXml(grid.getExcelBytes({ sheetName: "Q1: it's" })));
    expect(names['Prices@0']).toBe("'Q1  it''s'!$B$2:$B$5");
    expect(names['Top@0']).toBe("'Q1  it''s'!$A$2");
  });

  it('leaves out names the file cannot define, and their formulas keep values', () => {
    const grid = make({
      names: { Rate: 'qty * 2', Prices: 'C1:C4', Missing: 'Nope!A1', RC: '1' },
      rowData: [
        { id: 1, item: 'pen', qty: 3, price: 2, total: '=1+Rate' },
        { id: 2, item: 'book', qty: 1, price: 12, total: '=SUM(Prices)' },
        { id: 3, item: 'cup', qty: 4, price: 5, total: '=Missing+RC' },
      ],
    });
    grid.setSortModel([{ colId: 'qty', dir: 'asc' }]);
    const bytes = grid.getExcelBytes();
    // a field of the row; rows apart after sorting; an unknown sheet; an R1C1 spelling
    expect(definedNames(workbookXml(bytes))).toEqual({});
    expect(workbookXml(bytes)).not.toContain('definedNames');
    expect(cellFormulas(sheetXml(bytes))).toEqual({});
  });

  it('writes no names with formulas: values', () => {
    const grid = make({ names: { Rate: '0.5' } });
    expect(workbookXml(grid.getExcelBytes({ formulas: 'values' }))).not.toContain('definedName');
  });

  it('defines a name over a name', () => {
    const grid = make({ names: { Rate: '0.5', Double: 'Rate*2', Loop: 'Loop+1' } });
    const names = definedNames(workbookXml(grid.getExcelBytes()));
    expect(names['Double@0']).toBe('Rate*2');
    expect(names['Loop@0']).toBeUndefined();
  });

  it("writes the workbook's names once, and per sheet where they differ", () => {
    const rates = make({
      columns: [{ field: 'item' }, { field: 'qty', type: 'number' }],
      rowData: [
        { id: 1, item: 'vat', qty: 0.1, price: 0 },
        { id: 2, item: 'fee', qty: 5, price: 0 },
      ],
    });
    const orders = make({
      rowData: [{ id: 1, item: 'a', qty: 10, price: 2, total: '=qty*(1+Vat)+Corner' }],
      names: { Own: '7' },
    });
    const book = linkSheets({ Rates: rates, Orders: orders });
    book.defineName('Vat', 'Rates!$B$1');
    book.defineName('Corner', 'A1');
    const bytes = getWorkbookBytes([
      { grid: orders, sheetName: 'Orders' },
      { grid: rates, sheetName: 'Rates' },
    ]);
    expect(definedNames(workbookXml(bytes))).toEqual({
      Vat: "'Rates'!$B$2",
      // the same text means another cell on each sheet
      'Corner@0': "'Orders'!$A$2",
      'Corner@1': "'Rates'!$A$2",
      'Own@0': '7',
    });
    expect(cellFormulas(sheetXml(bytes, 1)).D2).toBe('B2*(1+Vat)+Corner');
  });

  it('lets a column of the same name win over the name', () => {
    const grid = make({ names: { price: '100' } });
    grid.setValue(1, 'total', '=price*2');
    expect(cellFormulas(sheetXml(grid.getExcelBytes())).D2).toBe('C2*2');
  });

  it('opens again with readXlsx', async () => {
    const grid = make({ names: { Rate: '0.5', Prices: 'C1:C4' } });
    const sheet = await readXlsxSheet(grid.getExcelBytes());
    expect(sheet.cells[1][3]).toBe(1.5);
  });

  it('writes names given to buildWorkbook', () => {
    const bytes = buildWorkbook([
      {
        name: 'A',
        columns: [{ header: 'x' }],
        rows: [[1]],
        definedNames: [
          { name: 'One', formula: "'A'!$A$2" },
          { name: 'One', formula: "'A'!$A$3" },
          { name: 'Both', formula: '2', workbook: true },
        ],
      },
      {
        name: 'B',
        columns: [{ header: 'x' }],
        rows: [[1]],
        definedNames: [{ name: 'Both', formula: '2', workbook: true }],
      },
    ]);
    // the first of a name and scope wins; a shared name agreed on goes in once
    expect(definedNames(workbookXml(bytes))).toEqual({ 'One@0': "'A'!$A$2", Both: '2' });
  });
});

describe('Excel export of spilling formulas', () => {
  const spilling = (): Partial<GridOptions<Row>> => ({
    columns: [
      { field: 'item' },
      { field: 'qty', type: 'number', formulas: true },
      { field: 'price', type: 'number', formulas: true },
      { field: 'total', type: 'number', formulas: true },
    ],
    rowData: [
      { id: 1, item: 'a', qty: '=SEQUENCE(3, 2)', price: null, total: '=SUM(UNIQUE(D3:D4))' },
      { id: 2, item: 'b', qty: null, price: null, total: 4 },
      { id: 3, item: 'c', qty: null, price: null, total: 4 },
      { id: 4, item: 'd', qty: 9, price: 1, total: '=SORT(D2:D3)' },
    ],
  });

  it('writes a spilling formula as Excel 365 stores a dynamic array', () => {
    const grid = make(spilling());
    expect(grid.getValue(3, 'price')).toBe(6);
    const bytes = grid.getExcelBytes();
    const xml = sheetXml(bytes);
    // the formula over the range it spills into, with cell metadata 1; the other cells plain
    expect(xml).toContain('<c r="B2" cm="1"><f t="array" ref="B2:C4">_xlfn.SEQUENCE(3,2)</f>');
    expect(xml).toMatch(/<c r="C4"[^>]*><v>6<\/v><\/c>/);
    expect(cellFormulas(xml)).toEqual({
      B2: '_xlfn.SEQUENCE(3,2)',
      // a range function inside another: dynamic, over its own cell
      D2: 'SUM(_xlfn.UNIQUE(D4:D5))',
      D5: '_xlfn._xlws.SORT(D3:D4)',
    });
    expect(xml).toContain('<c r="D2" cm="1"><f t="array" ref="D2">');
    // SORT(D2:D3) spills one row past the last: #SPILL! in the grid, and Excel works it out
    expect(xml).toMatch(/<c r="D5" t="e" cm="1"><f t="array" ref="D5">[^<]*<\/f><v>#SPILL!<\/v>/);
    const parts = zipParts(bytes);
    expect(parts.get('xl/metadata.xml')).toContain('<xda:dynamicArrayProperties fDynamic="1"');
    expect(parts.get('[Content_Types].xml')).toContain(
      '<Override PartName="/xl/metadata.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheetMetadata+xml"/>',
    );
    expect(parts.get('xl/_rels/workbook.xml.rels')).toContain(
      'relationships/sheetMetadata" Target="metadata.xml"/>',
    );
    expect(packageProblems(parts)).toEqual([]);
  });

  it('keeps the value when the spilled cells are not together in the file', () => {
    const grid = make(spilling());
    grid.setColumnVisible('price', false);
    const f = cellFormulas(sheetXml(grid.getExcelBytes()));
    expect(f.B2).toBeUndefined();
    expect(f.C2).toBe('SUM(_xlfn.UNIQUE(C4:C5))');
  });

  it('writes no metadata part without dynamic arrays', () => {
    const grid = make({ names: { Rate: '1', Prices: 'C1:C2' } });
    grid.setValue(3, 'total', null);
    expect(zipParts(grid.getExcelBytes()).has('xl/metadata.xml')).toBe(false);
  });

  it('writes a name over a range used cell by cell as a dynamic array', () => {
    const grid = make({ names: { Rate: '1', Prices: 'C1:C2' } });
    const xml = sheetXml(grid.getExcelBytes());
    // =Prices*2 in cup's row spills into mug's empty total below
    expect(cellFormulas(xml).D4).toBe('Prices*2');
    expect(xml).toContain('<c r="D4" cm="1"><f t="array" ref="D4:D5">Prices*2</f><v>4</v>');
    expect(xml).toContain('<c r="D5"><v>24</v></c>');
  });
});

describe('toExcelFormula with names and dynamic arrays', () => {
  const layout = sheetLayout([0, 1, 2], [2, 3, 4]);
  const base: ExcelFormulaContext = {
    name: () => null,
    isName: () => false,
    sheet: (name) => (name === undefined ? { layout } : null),
  };
  const dyn = { ...base, dynamicArrays: true };

  it('gives null for spills without dynamicArrays, as before', () => {
    expect(toExcelFormula('A1:A3*2', base)).toBeNull();
    expect(toExcelFormula('SUM(UNIQUE(A1:A3))', base)).toBeNull();
  });

  it('marks dynamic formulas and prefixes the range functions', () => {
    expect(toExcelFormula('A1:A3*2', dyn)).toEqual({
      formula: 'A2:A4*2',
      array: true,
      dynamic: true,
    });
    expect(toExcelFormula('FILTER(A1:A3, B1:B3 > 1)', dyn)?.formula).toBe(
      '_xlfn._xlws.FILTER(A2:A4,B2:B4>1,NA())',
    );
    expect(toExcelFormula('TRANSPOSE(A1:C1)', dyn)?.formula).toBe('TRANSPOSE(A2:C2)');
    // Excel's extra arguments mean what the grid does not do
    expect(toExcelFormula('UNIQUE(A1:A3, TRUE)', dyn)).toBeNull();
    expect(toExcelFormula('SUM(A1:A3)', dyn)).toEqual({ formula: 'SUM(A2:A4)', array: false });
  });

  it('writes defined names, and reads a range name as giving several cells', () => {
    const named: ExcelFormulaContext = {
      ...base,
      definedName: (n) =>
        n.toUpperCase() === 'PRICES'
          ? { name: 'Prices', range: true }
          : n === 'Rate'
            ? { name: 'Rate', range: false }
            : null,
    };
    expect(toExcelFormula('SUM(prices)*Rate', named)?.formula).toBe('SUM(Prices)*Rate');
    expect(toExcelFormula('Prices*2', named)).toBeNull();
    expect(toExcelFormula('Prices*2', { ...named, dynamicArrays: true })?.dynamic).toBe(true);
    expect(toExcelFormula('Other+1', named)).toBeNull();
  });
});

describe('Excel export of SUBTOTAL formulas', () => {
  const grouped = (options: Partial<GridOptions<Row>> = {}) =>
    make({
      columns: [
        { field: 'item' },
        { field: 'kind' },
        { field: 'qty', type: 'number', aggregate: 'sum' },
        { field: 'price', type: 'number', aggregate: 'avg' },
        { field: 'n', type: 'number', aggregate: 'count' },
        { field: 'top', type: 'number', aggregate: 'max' },
      ],
      rowData: [
        { id: 1, item: 'a', kind: 'x', qty: 1, price: 2, n: 1, top: 5, total: null },
        { id: 2, item: 'a', kind: 'y', qty: 2, price: 4, n: 1, top: 6, total: null },
        { id: 3, item: 'b', kind: 'x', qty: 3, price: 6, n: 1, top: 7, total: null },
      ],
      ...options,
    });

  it('gives group rows SUBTOTAL formulas matching their aggregates, when asked', () => {
    const grid = grouped();
    grid.setGroupBy(['item']);
    grid.expandAll();
    expect(cellFormulas(sheetXml(grid.getExcelBytes()))).toEqual({});
    const xml = sheetXml(grid.getExcelBytes({ subtotals: true }));
    // header, group a (row 2) with rows 3-4, group b (row 5) with row 6
    expect(cellFormulas(xml)).toEqual({
      C2: 'SUBTOTAL(9,C3:C4)',
      D2: 'SUBTOTAL(1,D3:D4)',
      E2: 'SUBTOTAL(3,E3:E4)',
      F2: 'SUBTOTAL(4,F3:F4)',
      C5: 'SUBTOTAL(9,C6)',
      D5: 'SUBTOTAL(1,D6)',
      E5: 'SUBTOTAL(3,E6)',
      F5: 'SUBTOTAL(4,F6)',
      // the footer (shown for aggregate columns) runs over the group rows' SUBTOTALs
      C7: 'SUBTOTAL(9,C3:C6)',
      D7: 'SUBTOTAL(1,D3:D6)',
      E7: 'SUBTOTAL(3,E3:E6)',
      F7: 'SUBTOTAL(4,F3:F6)',
    });
    expect(xml).toMatch(/<c r="C2"[^>]*><f>SUBTOTAL\(9,C3:C4\)<\/f><v>3<\/v>/);
  });

  it('runs an outer group over the inner SUBTOTALs, and the footer over all', () => {
    const grid = grouped({ footer: true });
    grid.setGroupBy(['item', 'kind']);
    grid.expandAll();
    const f = cellFormulas(sheetXml(grid.getExcelBytes({ subtotals: true })));
    // a (2), a/x (3), row 4, a/y (5), row 6, b (7), b/x (8), row 9, footer (10)
    expect(f.C2).toBe('SUBTOTAL(9,C4:C6)');
    expect(f.C3).toBe('SUBTOTAL(9,C4)');
    expect(f.C7).toBe('SUBTOTAL(9,C9)');
    expect(f.C10).toBe('SUBTOTAL(9,C4:C9)');
    expect(f.F10).toBe('SUBTOTAL(4,F4:F9)');
  });

  it('keeps values for collapsed groups and totals Excel would count differently', () => {
    const grid = grouped({
      rowData: [
        { id: 1, item: 'a', qty: 1, price: 2, n: null, top: 5 },
        { id: 2, item: 'a', qty: 2, price: 4, n: 1, top: 6 },
        { id: 3, item: 'b', qty: 3, price: 6, n: 1, top: 7 },
      ],
    });
    grid.setGroupBy(['item']);
    grid.expandAll();
    grid.collapseAll?.();
    let f = cellFormulas(sheetXml(grid.getExcelBytes({ subtotals: true })));
    expect(f).toEqual({});
    grid.expandAll();
    f = cellFormulas(sheetXml(grid.getExcelBytes({ subtotals: true })));
    // the grid counts rows, COUNTA counts filled cells: group a has an empty one
    expect(f.E2).toBeUndefined();
    expect(f.C2).toBe('SUBTOTAL(9,C3:C4)');
    expect(
      cellFormulas(sheetXml(grid.getExcelBytes({ subtotals: true, formulas: 'values' }))),
    ).toEqual({});
  });
});
