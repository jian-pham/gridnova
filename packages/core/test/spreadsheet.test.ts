import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type Grid, type GridOptions } from '../src';

interface Row {
  id: number;
  item: string;
  qty: number;
  price: number;
  total?: unknown;
}

let host: HTMLElement;
let grid: Grid<Row>;

const rows = (): Row[] => [
  { id: 1, item: 'pen', qty: 3, price: 2, total: '=B1*C1' },
  { id: 2, item: 'book', qty: 1, price: 12, total: '=B2*C2' },
  { id: 3, item: 'cup', qty: 4, price: 5, total: 9 },
  { id: 4, item: 'sum', qty: 0, price: 0, total: '=SUM(D1:D3)' },
];

function make(options: Partial<GridOptions<Row>> = {}): Grid<Row> {
  host = document.createElement('div');
  document.body.appendChild(host);
  return createGrid<Row>(host, {
    columns: [
      { field: 'item' },
      { field: 'qty', type: 'number' },
      { field: 'price', type: 'number' },
      { field: 'total', type: 'number', formulas: true },
      { colId: 'double', type: 'number', formula: 'qty * 2' },
    ],
    rowData: rows(),
    getRowId: (r) => r.id,
    editable: true,
    spreadsheet: true,
    ...options,
  });
}

afterEach(() => {
  grid?.destroy();
  host?.remove();
});

const nameBox = () => host.querySelector<HTMLInputElement>('.gn-sheet-name')!;
const formulaBar = () => host.querySelector<HTMLInputElement>('.gn-sheet-formula')!;
const key = (target: Element, k: string, init: KeyboardEventInit = {}) =>
  target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, ...init }));
const letters = () =>
  [
    ...host.querySelectorAll('.gn-pane-center .gn-sheet-letter, .gn-pane-left .gn-sheet-letter'),
  ].map((e) => e.textContent);

describe('spreadsheet mode', () => {
  it('is off by default', () => {
    grid = make({ spreadsheet: undefined });
    expect(host.querySelector('.gn-sheet-bar')!.hasAttribute('hidden')).toBe(true);
    expect(host.querySelector('.gn-sheet-letter')).toBeNull();
    expect(host.querySelector('.gn-cell-rownum')).toBeNull();
    expect(host.querySelector('.gn-root')!.classList.contains('gn-has-sheet-bar')).toBe(false);
  });

  it('marks the parts that select a column, a row or the sheet, for their cursor', () => {
    grid = make();
    const cols = [...host.querySelectorAll<HTMLElement>('.gn-sheet-letter.gn-select-column')];
    expect(cols.map((c) => c.dataset.colId)).toEqual(['item', 'qty', 'price', 'total', 'double']);
    // the letter over the row numbers selects nothing
    expect(host.querySelectorAll('.gn-sheet-letter:not(.gn-select-column)').length).toBe(1);
    expect(host.querySelectorAll('.gn-cell-rownum.gn-select-row').length).toBe(4);
    expect(host.querySelectorAll('.gn-header-leaf.gn-select-all').length).toBe(1);
    grid.destroy();
    host.remove();

    // without range selection a click on them selects nothing, so no selecting cursor
    grid = make({ enableRangeSelection: false });
    expect(host.querySelector('.gn-select-row, .gn-select-all')).toBeNull();
  });

  it('shows letters over the headers and row numbers', () => {
    grid = make();
    expect(letters()).toEqual(['', 'A', 'B', 'C', 'D', 'E']);
    expect(host.querySelectorAll('.gn-cell-rownum').length).toBe(4);
    expect(host.querySelector('.gn-root')!.classList.contains('gn-has-sheet-bar')).toBe(true);
    // the headers sit under the letter row
    const leaf = host.querySelector<HTMLElement>('.gn-pane-center .gn-header-leaf')!;
    expect(parseInt(leaf.style.top, 10)).toBeGreaterThan(0);
  });

  it('keeps letters and numbers to the data order when sorted or moved', () => {
    grid = make();
    grid.setSortModel([{ colId: 'qty', dir: 'desc' }]);
    // in row order: rows keep their elements when a sort moves them
    const numbers = [...host.querySelectorAll<HTMLElement>('.gn-cell-rownum')]
      .sort(
        (a, b) =>
          Number(a.closest<HTMLElement>('.gn-row')!.dataset.r) -
          Number(b.closest<HTMLElement>('.gn-row')!.dataset.r),
      )
      .map((e) => e.textContent);
    expect(numbers).toEqual(['3', '1', '2', '4']);
    grid.moveColumn('price', 1);
    expect(grid.getCellAddress(2, 'price')).toBe('C2');
  });

  it('shows the address and raw formula of the active cell', () => {
    grid = make();
    grid.setFocusedCell(0, 'total');
    expect(nameBox().value).toBe('D1');
    expect(formulaBar().value).toBe('=B1*C1');
    expect(formulaBar().readOnly).toBe(false);
    grid.setFocusedCell(2, 'qty');
    expect(nameBox().value).toBe('B3');
    expect(formulaBar().value).toBe('4');
    grid.setFocusedCell(1, 'double');
    expect(formulaBar().value).toBe('=qty * 2');
    expect(formulaBar().readOnly).toBe(true);
  });

  it('shows a range in the name box', () => {
    grid = make();
    grid.setSelectedRange({ startRow: 0, endRow: 2, startCol: 1, endCol: 2 });
    expect(nameBox().value).toBe('A1:B3');
  });

  it('edits a cell from the formula bar as one undo step', () => {
    grid = make();
    grid.setFocusedCell(2, 'total');
    const input = formulaBar();
    input.focus();
    input.value = '=B3*C3';
    input.dispatchEvent(new Event('input'));
    key(input, 'Enter');
    expect(grid.getRowData()[2].total).toBe('=B3*C3');
    expect(grid.getValue(3, 'total')).toBe(20);
    expect(grid.getValue(4, 'total')).toBe(38);
    grid.undo();
    expect(grid.getValue(3, 'total')).toBe(9);
  });

  it('parses typed values with the column type', () => {
    grid = make();
    grid.setFocusedCell(0, 'qty');
    const input = formulaBar();
    input.focus();
    input.value = '7';
    input.dispatchEvent(new Event('input'));
    key(input, 'Enter');
    expect(grid.getRowData()[0].qty).toBe(7);
  });

  it('leaves the cell alone on Escape', () => {
    grid = make();
    grid.setFocusedCell(0, 'item');
    const input = formulaBar();
    input.focus();
    input.value = 'changed';
    input.dispatchEvent(new Event('input'));
    key(input, 'Escape');
    expect(grid.getRowData()[0].item).toBe('pen');
    expect(input.value).toBe('pen');
  });

  it('goes to an address typed into the name box', () => {
    grid = make();
    const box = nameBox();
    box.focus();
    box.value = 'c4';
    key(box, 'Enter');
    expect(grid.getFocusedCell()).toMatchObject({ rowId: '4', colId: 'price' });
    box.focus();
    box.value = 'A1:B2';
    key(box, 'Enter');
    expect(grid.getSelectedRange()).toEqual({ startRow: 0, endRow: 1, startCol: 1, endCol: 2 });
  });

  it('marks a wrong address', () => {
    grid = make();
    const box = nameBox();
    box.focus();
    box.value = 'nope';
    key(box, 'Enter');
    expect(box.getAttribute('aria-invalid')).toBe('true');
    box.value = 'Z99';
    key(box, 'Enter');
    expect(box.classList.contains('gn-invalid')).toBe(true);
  });

  it('focuses the name box with Ctrl+G', () => {
    grid = make();
    grid.setFocusedCell(0, 'item');
    key(host.querySelector('.gn-scroller')!, 'g', { ctrlKey: true });
    expect(document.activeElement).toBe(nameBox());
  });

  it('selects a column from its letter', () => {
    grid = make();
    const b = [...host.querySelectorAll<HTMLElement>('.gn-sheet-letter')].find(
      (e) => e.textContent === 'B',
    )!;
    b.dispatchEvent(new MouseEvent('pointerdown', { button: 0, bubbles: true }));
    expect(grid.getSelectedRange()).toEqual({ startRow: 0, endRow: 3, startCol: 2, endCol: 2 });
    expect(b.classList.contains('gn-header-active')).toBe(true);
  });

  it('finds cells by address with the API', () => {
    grid = make({ spreadsheet: false });
    expect(grid.getCellAddress(3, 'total')).toBe('D3');
    expect(grid.getCellAt('B2')).toEqual({ rowId: '2', colId: 'qty' });
    expect(grid.getCellAt('Q1')).toBeNull();
    expect(grid.goToCell('E4')).toBe(true);
    expect(grid.getFocusedCell()).toMatchObject({ rowId: '4', colId: 'double' });
    grid.setColumnFilter('item', { op: 'contains', value: 'pen' });
    expect(grid.goToCell('A2')).toBe(false);
  });

  it('turns parts off and on with setOptions', () => {
    grid = make({ spreadsheet: { columnLetters: false, formulaBar: false } });
    expect(host.querySelector('.gn-sheet-letter')).toBeNull();
    expect(formulaBar().hidden).toBe(true);
    expect(nameBox().hidden).toBe(false);
    grid.setOptions({ spreadsheet: false });
    expect(host.querySelector('.gn-sheet-bar')!.hasAttribute('hidden')).toBe(true);
    expect(host.querySelector('.gn-cell-rownum')).toBeNull();
  });
});
