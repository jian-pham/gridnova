import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, linkSheets, shiftReferences, type Grid, type GridOptions } from '../src';

interface Row {
  id: number;
  item: string;
  qty: unknown;
  price: unknown;
  total?: unknown;
}

const hosts: HTMLElement[] = [];
const grids: Grid<any>[] = [];

function host(): HTMLElement {
  const h = document.createElement('div');
  document.body.appendChild(h);
  hosts.push(h);
  return h;
}

function make(options: Partial<GridOptions<Row>> = {}): Grid<Row> {
  const grid = createGrid<Row>(host(), {
    columns: [
      { field: 'item' },
      { field: 'qty', type: 'number', formulas: true },
      { field: 'price', type: 'number', formulas: true },
      { field: 'total', type: 'number', formulas: true },
    ],
    rowData: [
      { id: 1, item: 'pen', qty: 3, price: 2, total: '=B1*C1' },
      { id: 2, item: 'book', qty: 1, price: 12, total: null },
      { id: 3, item: 'cup', qty: 4, price: 5, total: null },
      { id: 4, item: 'mug', qty: 2, price: 7, total: null },
    ],
    getRowId: (r) => r.id,
    editable: true,
    spreadsheet: { rowNumbers: false },
    ...options,
  });
  grids.push(grid);
  return grid;
}

afterEach(() => {
  for (const g of grids.splice(0)) g.destroy();
  for (const h of hosts.splice(0)) h.remove();
});

const core = (grid: Grid<any>) => (grid as any).core;
const raw = (grid: Grid<Row>, field: keyof Row) => grid.getRowData().map((r) => r[field]);

describe('shiftReferences', () => {
  it('moves relative parts and keeps $ parts', () => {
    expect(shiftReferences('B1*C1', 1, 0)).toBe('B2*C2');
    expect(shiftReferences('$B$1*C1', 2, 1)).toBe('$B$1*D3');
    expect(shiftReferences('B$1+$B1', 3, 2)).toBe('D$1+$B4');
    expect(shiftReferences('SUM(A1:A3)', 1, 0)).toBe('SUM(A2:A4)');
    expect(shiftReferences('SUM(C:C)', 5, 1)).toBe('SUM(D:D)');
  });

  it('gives #REF! off the sheet', () => {
    expect(shiftReferences('A2*B1', -1, 0)).toBe('A1*#REF!');
    expect(shiftReferences('SUM(A1:B2)', 0, -1)).toBe('SUM(#REF!)');
    expect(shiftReferences('$A$1+A1', -1, -1)).toBe('$A$1+#REF!');
  });

  it('moves references to other sheets; keeps names, text and functions', () => {
    expect(shiftReferences("Sheet2!A1+'Q1 sales'!$B2", 1, 0)).toBe("Sheet2!A2+'Q1 sales'!$B3");
    expect(shiftReferences('Prices*qty&"A1"&LOG10(A1)', 1, 0)).toBe('Prices*qty&"A1"&LOG10(A2)');
    // a field that reads as an address stays a field
    expect(shiftReferences('ab1+A1', 1, 0, (n) => n === 'ab1')).toBe('ab1+A2');
  });

  it('reads #REF! in a formula as the error', () => {
    const grid = make({
      rowData: [{ id: 1, item: 'x', qty: 1, price: 2, total: '=#REF!*B1' }],
    });
    expect(grid.getValue(1, 'total')).toBe('#REF!');
    grid.setValue(1, 'total', '=IFERROR(#REF!, 5)');
    expect(grid.getValue(1, 'total')).toBe(5);
  });
});

describe('fill with formulas', () => {
  it('moves relative references down, as Excel does', () => {
    const grid = make();
    core(grid).edits.fill(
      { startRow: 0, endRow: 0, startCol: 3, endCol: 3 },
      { startRow: 1, endRow: 3, startCol: 3, endCol: 3 },
    );
    expect(raw(grid, 'total')).toEqual(['=B1*C1', '=B2*C2', '=B3*C3', '=B4*C4']);
    expect(grid.getValue(3, 'total')).toBe(20);
    // one undo step
    grid.undo();
    expect(raw(grid, 'total')).toEqual(['=B1*C1', null, null, null]);
  });

  it('keeps $ parts, repeats a block and fills up', () => {
    const grid = make({
      rowData: [
        { id: 1, item: 'a', qty: 1, price: 2, total: null },
        { id: 2, item: 'b', qty: 3, price: 4, total: null },
        { id: 3, item: 'c', qty: 5, price: '=$B$1+B3', total: null },
        { id: 4, item: 'd', qty: 7, price: 8, total: null },
      ],
    });
    core(grid).edits.fill(
      { startRow: 2, endRow: 2, startCol: 2, endCol: 2 },
      { startRow: 0, endRow: 1, startCol: 2, endCol: 2 },
    );
    expect(raw(grid, 'price')).toEqual(['=$B$1+B1', '=$B$1+B2', '=$B$1+B3', 8]);
  });

  it('gives #REF! when a reference moves off the sheet', () => {
    const grid = make({
      rowData: [
        { id: 1, item: 'a', qty: 1, price: 2, total: null },
        { id: 2, item: 'b', qty: 3, price: 4, total: '=B1*2' },
      ],
    });
    core(grid).edits.fill(
      { startRow: 1, endRow: 1, startCol: 3, endCol: 3 },
      { startRow: 0, endRow: 0, startCol: 3, endCol: 3 },
    );
    expect(raw(grid, 'total')).toEqual(['=#REF!*2', '=B1*2']);
    expect(grid.getValue(1, 'total')).toBe('#REF!');
  });

  it('fills right, moving column parts; field-name formulas stay as they are', () => {
    const grid = make({
      rowData: [{ id: 1, item: 'a', qty: '=qty0*2', price: null, total: null }],
    });
    grid.setValue(1, 'qty', '=A1&"!"');
    core(grid).edits.fill(
      { startRow: 0, endRow: 0, startCol: 1, endCol: 1 },
      { startRow: 0, endRow: 0, startCol: 2, endCol: 3 },
    );
    expect(raw(grid, 'price')).toEqual(['=B1&"!"']);
    expect(raw(grid, 'total')).toEqual(['=C1&"!"']);

    const g2 = make({
      rowData: [
        { id: 1, item: 'a', qty: 2, price: 3, total: '=qty*price' },
        { id: 2, item: 'b', qty: 4, price: 5, total: null },
      ],
    });
    core(g2).edits.fill(
      { startRow: 0, endRow: 0, startCol: 3, endCol: 3 },
      { startRow: 1, endRow: 1, startCol: 3, endCol: 3 },
    );
    expect(raw(g2, 'total')).toEqual(['=qty*price', '=qty*price']);
    expect(g2.getValue(2, 'total')).toBe(20);
  });

  it('moves by sheet rows, not display rows, after sorting', () => {
    const grid = make();
    grid.setSortModel([{ colId: 'qty', dir: 'desc' }]);
    // display: cup(3) pen(1) mug(4) book(2); fill pen's total into mug's
    const order = grid.getDisplayedRows().map((r) => r.id);
    expect(order).toEqual([3, 1, 4, 2]);
    core(grid).edits.fill(
      { startRow: 1, endRow: 1, startCol: 3, endCol: 3 },
      { startRow: 2, endRow: 2, startCol: 3, endCol: 3 },
    );
    expect(grid.getRowData()[3].total).toBe('=B4*C4');
  });

  it('series still continue without formulas', () => {
    const grid = make({
      rowData: [
        { id: 1, item: 'a', qty: 1, price: 0, total: null },
        { id: 2, item: 'b', qty: 2, price: 0, total: null },
        { id: 3, item: 'c', qty: null, price: 0, total: null },
      ],
    });
    core(grid).edits.fill(
      { startRow: 0, endRow: 1, startCol: 1, endCol: 1 },
      { startRow: 2, endRow: 2, startCol: 1, endCol: 1 },
    );
    expect(raw(grid, 'qty')).toEqual([1, 2, 3]);
  });
});

describe('fill down and right', () => {
  it('copies the top row of the range into the rest, formulas moved', () => {
    const grid = make();
    grid.setSelectedRange({ startRow: 0, endRow: 2, startCol: 3, endCol: 3 });
    expect(grid.fillDown()).toBe(true);
    expect(raw(grid, 'total')).toEqual(['=B1*C1', '=B2*C2', '=B3*C3', null]);
  });

  it('copies the cell above into one selected row, without a series', () => {
    const grid = make({
      rowData: [
        { id: 1, item: 'Item 1', qty: 1, price: 0, total: null },
        { id: 2, item: '', qty: 2, price: 0, total: null },
      ],
    });
    grid.setSelectedRange({ startRow: 1, endRow: 1, startCol: 0, endCol: 1 });
    grid.fillDown();
    expect(grid.getRowData()[1]).toMatchObject({ item: 'Item 1', qty: 1 });
  });

  it('fills right from the left column; Ctrl+D and Ctrl+R in spreadsheet mode only', () => {
    const grid = make();
    grid.setSelectedRange({ startRow: 0, endRow: 0, startCol: 3, endCol: 3 });
    expect(grid.fillDown()).toBe(false); // nothing above row 1
    const press = (key: string) =>
      core(grid).grid.dispatchEvent(
        new KeyboardEvent('keydown', { key, ctrlKey: true, bubbles: true, cancelable: true }),
      );
    grid.setSelectedRange({ startRow: 0, endRow: 1, startCol: 3, endCol: 3 });
    press('d');
    expect(raw(grid, 'total')[1]).toBe('=B2*C2');
    grid.setSelectedRange({ startRow: 1, endRow: 1, startCol: 2, endCol: 3 });
    press('r');
    expect(raw(grid, 'total')[1]).toBe(12);

    const plain = make({ spreadsheet: false });
    plain.setSelectedRange({ startRow: 0, endRow: 1, startCol: 3, endCol: 3 });
    core(plain).grid.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'd', ctrlKey: true, bubbles: true, cancelable: true }),
    );
    expect(raw(plain, 'total')[1]).toBeNull();
  });
});

describe('copy and paste inside the grid', () => {
  it('pastes the formulas of its own copy with references moved', () => {
    const grid = make();
    grid.setSelectedRange({ startRow: 0, endRow: 0, startCol: 2, endCol: 3 });
    const text = grid.getSelectionText();
    core(grid).clipboard.remember(text);
    grid.setSelectedRange({ startRow: 2, endRow: 2, startCol: 2, endCol: 2 });
    // the clipboard may come back with Windows line ends
    grid.pasteText(`${text}\r\n`);
    expect(grid.getRowData()[2]).toMatchObject({ price: 2, total: '=B3*C3' });
    expect(grid.getValue(3, 'total')).toBe(8);
    grid.undo();
    expect(grid.getRowData()[2]).toMatchObject({ price: 5, total: null });
  });

  it('fills a range from one copied formula, each cell moved', () => {
    const grid = make();
    grid.setSelectedRange({ startRow: 0, endRow: 0, startCol: 3, endCol: 3 });
    core(grid).clipboard.remember(grid.getSelectionText());
    grid.setSelectedRange({ startRow: 1, endRow: 3, startCol: 3, endCol: 3 });
    grid.pasteText('6');
    expect(raw(grid, 'total')).toEqual(['=B1*C1', '=B2*C2', '=B3*C3', '=B4*C4']);
  });

  it('takes text from outside the grid as it is', () => {
    const grid = make();
    grid.setSelectedRange({ startRow: 0, endRow: 0, startCol: 3, endCol: 3 });
    core(grid).clipboard.remember(grid.getSelectionText());
    grid.setSelectedRange({ startRow: 1, endRow: 1, startCol: 3, endCol: 3 });
    grid.pasteText('=B1*C1\t');
    expect(raw(grid, 'total')[1]).toBe('=B1*C1');
    grid.pasteText('42');
    expect(raw(grid, 'total')[1]).toBe(42);
  });

  it('moves the formula of a cut unchanged, once', () => {
    const grid = make();
    grid.setSelectedRange({ startRow: 0, endRow: 0, startCol: 3, endCol: 3 });
    const text = grid.getSelectionText();
    core(grid).clipboard.remember(text, true);
    grid.clearRange();
    grid.setSelectedRange({ startRow: 2, endRow: 2, startCol: 3, endCol: 3 });
    grid.pasteText(text);
    expect(raw(grid, 'total')).toEqual([null, null, '=B1*C1', null]);
    grid.setSelectedRange({ startRow: 3, endRow: 3, startCol: 3, endCol: 3 });
    grid.pasteText(text);
    expect(raw(grid, 'total')[3]).toBe(6);
  });

  it('moves references to other sheets of a workbook too', () => {
    const rates = createGrid<any>(host(), {
      columns: [{ field: 'rate', type: 'number' }],
      rowData: [{ rate: 2 }, { rate: 3 }],
    });
    grids.push(rates);
    const grid = make({
      rowData: [
        { id: 1, item: 'a', qty: 1, price: 0, total: '=B1*Rates!A1' },
        { id: 2, item: 'b', qty: 5, price: 0, total: null },
      ],
    });
    const links = linkSheets({ Orders: grid, Rates: rates });
    grid.setSelectedRange({ startRow: 0, endRow: 1, startCol: 3, endCol: 3 });
    grid.fillDown();
    expect(raw(grid, 'total')[1]).toBe('=B2*Rates!A2');
    expect(grid.getValue(2, 'total')).toBe(15);
    links.dispose();
  });
});

describe('copy in one sheet of a workbook, paste in another', () => {
  function book() {
    const orders = make();
    const summary = createGrid<any>(host(), {
      columns: [
        { field: 'a', formulas: true },
        { field: 'b', type: 'number', formulas: true },
        { field: 'c', type: 'number', formulas: true },
        { field: 'd', type: 'number', formulas: true },
      ],
      rowData: [
        { id: 1, a: 'x', b: 10, c: 1, d: null },
        { id: 2, a: 'y', b: 20, c: 2, d: null },
        { id: 3, a: 'z', b: 30, c: 3, d: null },
      ],
      getRowId: (r) => r.id,
      editable: true,
      spreadsheet: { rowNumbers: false },
    });
    grids.push(summary);
    const links = linkSheets({ Orders: orders, Summary: summary });
    return { orders, summary, links };
  }

  it('moves the formulas: plain references read the target sheet, sheet ones stay', () => {
    const { orders, summary, links } = book();
    orders.setValue(2, 'total', '=B2*Summary!$B$1');
    orders.setSelectedRange({ startRow: 0, endRow: 1, startCol: 3, endCol: 3 });
    const text = orders.getSelectionText();
    core(orders).clipboard.remember(text);
    summary.setSelectedRange({ startRow: 1, endRow: 1, startCol: 3, endCol: 3 });
    summary.pasteText(text);
    // row 1 → row 2: relative parts move by one row, as a paste inside one sheet does
    expect(summary.getRowData().map((r) => r.d)).toEqual([null, '=B2*C2', '=B3*Summary!$B$1']);
    expect(summary.getValue(2, 'd')).toBe(40);
    expect(summary.getValue(3, 'd')).toBe(300);
    summary.undo();
    expect(summary.getRowData().map((r) => r.d)).toEqual([null, null, null]);
    links.dispose();
  });

  it('a cut keeps reading the source sheet', () => {
    const { orders, summary, links } = book();
    orders.setSelectedRange({ startRow: 0, endRow: 0, startCol: 3, endCol: 3 });
    const text = orders.getSelectionText();
    core(orders).clipboard.remember(text, true);
    summary.setSelectedRange({ startRow: 2, endRow: 2, startCol: 3, endCol: 3 });
    summary.pasteText(text);
    expect(summary.getRowData()[2].d).toBe('=Orders!B1*Orders!C1');
    expect(summary.getValue(3, 'd')).toBe(6);
    links.dispose();
  });

  it('takes the text in a grid outside the workbook, or after another copy', () => {
    const { orders, summary, links } = book();
    const outside = make();
    orders.setSelectedRange({ startRow: 0, endRow: 0, startCol: 3, endCol: 3 });
    const text = orders.getSelectionText();
    core(orders).clipboard.remember(text);
    outside.setSelectedRange({ startRow: 1, endRow: 1, startCol: 3, endCol: 3 });
    outside.pasteText(text);
    expect(outside.getRowData()[1].total).toBe(6);
    // a copy in another grid replaces the clipboard: the same text is then that grid's
    outside.setSelectedRange({ startRow: 1, endRow: 1, startCol: 3, endCol: 3 });
    core(outside).clipboard.remember(outside.getSelectionText());
    summary.setSelectedRange({ startRow: 0, endRow: 0, startCol: 3, endCol: 3 });
    summary.pasteText(text);
    expect(summary.getRowData()[0].d).toBe(6);
    links.dispose();
  });
});
