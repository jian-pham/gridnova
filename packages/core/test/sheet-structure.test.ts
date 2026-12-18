import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, linkSheets, type Grid, type GridOptions } from '../src';

interface Row {
  id: number;
  item: string;
  qty: unknown;
  price: unknown;
  total?: unknown;
  [key: string]: unknown;
}

const hosts: HTMLElement[] = [];
const grids: Grid<any>[] = [];

function host(): HTMLElement {
  const h = document.createElement('div');
  document.body.appendChild(h);
  hosts.push(h);
  return h;
}

const rows = (): Row[] => [
  { id: 1, item: 'pen', qty: 3, price: 2, total: '=B1*C1' },
  { id: 2, item: 'book', qty: 1, price: 12, total: '=B2*C2' },
  { id: 3, item: 'cup', qty: 4, price: 5, total: '=B3*C3' },
  { id: 4, item: 'sum', qty: 0, price: 0, total: '=SUM(D1:D3)' },
];

function make(options: Partial<GridOptions<Row>> = {}): Grid<Row> {
  const grid = createGrid<Row>(host(), {
    columns: [
      { field: 'item' },
      { field: 'qty', type: 'number', formulas: true },
      { field: 'price', type: 'number', formulas: true },
      { field: 'total', type: 'number', formulas: true },
    ],
    rowData: rows(),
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

const totals = (grid: Grid<Row>) => grid.getRowData().map((r) => r.total);
const totalOf = (grid: Grid<Row>, id: number) => grid.getRowData().find((r) => r.id === id)?.total;
const fields = (grid: Grid<Row>) => grid.getColumns().map((c) => c.colId);

/** Opens the cell menu on a cell and clicks an item. */
function menu(grid: Grid<Row>, rowId: number, colId: string, item?: string): string[] {
  const h = hosts[grids.indexOf(grid)];
  const cell = h.querySelector<HTMLElement>(
    `.gn-row[data-row-id="${rowId}"] .gn-cell[data-col-id="${colId}"]`,
  )!;
  cell.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 5, clientY: 5 }));
  const items = [...document.querySelectorAll<HTMLElement>('.gn-menu-item')];
  const ids = items.map((e) => e.dataset.id ?? '');
  if (item) items.find((e) => e.dataset.id === item)!.click();
  grid.closeMenu();
  return ids;
}

describe('undo of inserting and deleting columns', () => {
  it('undoes an insert with the formulas it rewrote, in one step', () => {
    const grid = make();
    grid.insertColumn('qty', 'left');
    expect(fields(grid)).toEqual(['item', 'col1', 'qty', 'price', 'total']);
    expect(totals(grid)).toEqual(['=C1*D1', '=C2*D2', '=C3*D3', '=SUM(E1:E3)']);
    // rewritten typed formulas are edits
    expect(grid.getChanges().changed).toHaveLength(4);
    expect(grid.canUndo).toBe(true);
    grid.undo();
    expect(fields(grid)).toEqual(['item', 'qty', 'price', 'total']);
    expect(totals(grid)).toEqual(['=B1*C1', '=B2*C2', '=B3*C3', '=SUM(D1:D3)']);
    expect(grid.getChanges().changed).toHaveLength(0);
    expect(grid.getValue(4, 'total')).toBe(38);
    expect(grid.canUndo).toBe(false);
    grid.redo();
    expect(fields(grid)).toEqual(['item', 'col1', 'qty', 'price', 'total']);
    expect(totals(grid)[3]).toBe('=SUM(E1:E3)');
    expect(grid.getValue(4, 'total')).toBe(38);
  });

  it('undoes a delete: the column, its #REF! formulas and its merged area come back', () => {
    const grid = make({
      mergeCells: [{ rowIds: [1, 2], colIds: ['item', 'qty', 'price'] } as never],
    });
    grid.removeColumn('qty');
    expect(totals(grid)[0]).toBe('=#REF!*B1');
    expect(grid.getMergedCells()[0].colIds).toEqual(['item', 'price']);
    grid.undo();
    expect(fields(grid)).toEqual(['item', 'qty', 'price', 'total']);
    expect(totals(grid)[0]).toBe('=B1*C1');
    expect(grid.getMergedCells()[0].colIds).toEqual(['item', 'qty', 'price']);
    expect(grid.getValue(1, 'total')).toBe(6);
  });

  it('keeps pins and hidden columns through undo', () => {
    const grid = make();
    grid.setColumnPinned('qty', 'left');
    grid.setColumnVisible('price', false);
    grid.removeColumn('qty');
    grid.undo();
    const cols = grid.getColumns();
    expect(cols.find((c) => c.colId === 'qty')?.pinned).toBe('left');
    expect(cols.find((c) => c.colId === 'price')?.hidden).toBe(true);
  });

  it('rewrites and restores the names and the other sheets of a workbook', () => {
    const grid = make({ names: { Qtys: '=B1:B3' } });
    const other = createGrid<any>(host(), {
      columns: [{ field: 'v', formulas: true }],
      rowData: [{ v: '=Orders!C1*2' }],
    });
    grids.push(other);
    const links = linkSheets({ Orders: grid, Other: other });
    links.defineName('Price1', 'Orders!$C$1');
    grid.insertColumn('item', 'left');
    expect(grid.getNames()).toEqual({ Qtys: '=C1:C3' });
    expect(other.getRowData()[0].v).toBe('=Orders!D1*2');
    expect(links.getNames()).toEqual({ Price1: 'Orders!$D$1' });
    grid.undo();
    expect(grid.getNames()).toEqual({ Qtys: '=B1:B3' });
    expect(other.getRowData()[0].v).toBe('=Orders!C1*2');
    const v = (other as any).core.columns.get('v');
    expect(v.getValue(other.getRowData()[0])).toBe(4);
    expect(links.getNames()).toEqual({ Price1: 'Orders!$C$1' });
    grid.redo();
    expect(other.getRowData()[0].v).toBe('=Orders!D1*2');
    links.dispose();
  });
});

describe('column widths and order through inserting, deleting and undo', () => {
  const order = (grid: Grid<Row>) => (grid as any).core.columns.all.map((c: any) => c.colId);
  const width = (grid: Grid<Row>, id: string) =>
    grid.getColumns().find((c) => c.colId === id)?.width;

  it('gives an inserted column the default width and keeps the others', () => {
    const grid = make({ defaultColumn: { width: 90 } });
    grid.setColumnWidth('qty', 200);
    grid.moveColumn('total', 0);
    const id = grid.insertColumn('qty', 'right')!;
    expect(width(grid, id)).toBe(90);
    expect(width(grid, 'qty')).toBe(200);
    // a moved column stays where the user put it; the new one follows its left neighbour
    expect(order(grid)).toEqual(['total', 'item', 'qty', id, 'price']);
    grid.undo();
    expect(order(grid)).toEqual(['total', 'item', 'qty', 'price']);
    expect(width(grid, 'qty')).toBe(200);
    grid.redo();
    expect(order(grid)).toEqual(['total', 'item', 'qty', id, 'price']);
  });

  it('gives back the width, place, pin and visibility of a deleted column', () => {
    const grid = make();
    grid.setColumnWidth('price', 230);
    grid.moveColumn('price', 0);
    grid.setColumnPinned('qty', 'left');
    grid.setColumnVisible('item', false);
    const before = order(grid);
    grid.removeColumn('price');
    expect(order(grid)).not.toContain('price');
    grid.undo();
    expect(order(grid)).toEqual(before);
    expect(width(grid, 'price')).toBe(230);
    const cols = grid.getColumns();
    expect(cols.find((c) => c.colId === 'qty')?.pinned).toBe('left');
    expect(cols.find((c) => c.colId === 'item')?.hidden).toBe(true);
  });
});

describe('undo of merging', () => {
  it('merges and unmerges as undo steps', () => {
    const grid = make();
    grid.mergeCells({ startRow: 0, endRow: 1, startCol: 0, endCol: 1 });
    grid.unmergeCells({ startRow: 0, endRow: 0, startCol: 0, endCol: 0 });
    expect(grid.getMergedCells()).toEqual([]);
    grid.undo();
    expect(grid.getMergedCells()).toHaveLength(1);
    grid.undo();
    expect(grid.getMergedCells()).toEqual([]);
    expect(grid.canUndo).toBe(false);
    grid.redo();
    expect(grid.getMergedCells()[0]).toMatchObject({ rowIds: ['1', '2'], colIds: ['item', 'qty'] });
  });
});

describe('rows from the cell menu', () => {
  it('offers insert and delete row items in spreadsheet mode', () => {
    const grid = make();
    expect(menu(grid, 2, 'price')).toEqual(
      expect.arrayContaining(['insertRowAbove', 'insertRowBelow', 'deleteRow']),
    );
    const plain = make({ editable: false });
    expect(menu(plain, 2, 'price')).not.toContain('insertRowAbove');
  });

  it('inserts a row above: an added row, references below move, one undo step', () => {
    const grid = make();
    menu(grid, 2, 'price', 'insertRowAbove');
    const data = grid.getRowData();
    expect(data).toHaveLength(5);
    expect(data[1]).toEqual({});
    expect(grid.getChanges().added).toHaveLength(1);
    expect(data.map((r) => r.total)).toEqual([
      '=B1*C1',
      undefined,
      '=B3*C3',
      '=B4*C4',
      '=SUM(D1:D4)',
    ]);
    expect(grid.getValue(4, 'total')).toBe(38);
    grid.undo();
    expect(grid.getRowData()).toHaveLength(4);
    expect(totals(grid)).toEqual(['=B1*C1', '=B2*C2', '=B3*C3', '=SUM(D1:D3)']);
    expect(grid.getChanges()).toEqual({ added: [], changed: [], deleted: [] });
    grid.redo();
    expect(grid.getRowData()).toHaveLength(5);
    expect(grid.getRowData()[4].total).toBe('=SUM(D1:D4)');
  });

  it('inserts below with spreadsheet.newRow and grows a merged area across the place', () => {
    let n = 10;
    const grid = make({
      spreadsheet: { rowNumbers: false, newRow: () => ({ id: ++n, item: 'new' }) },
      mergeCells: [{ rowIds: [1, 2], colIds: ['item', 'qty'] } as never],
    });
    const node = grid.insertRow(1, 'below');
    expect(node?.id).toBe('11');
    expect(grid.getRowData()[1]).toEqual({ id: 11, item: 'new' });
    expect(grid.getMergedCells()[0].rowIds).toEqual(['1', '11', '2']);
    grid.undo();
    expect(grid.getMergedCells()[0].rowIds).toEqual(['1', '2']);
  });

  it('deletes rows: marked D, references kept; a new row goes and its references give #REF!', () => {
    const grid = make();
    grid.setSelectedRange({ startRow: 1, endRow: 2, startCol: 0, endCol: 0 });
    menu(grid, 2, 'item', 'deleteRow');
    expect(grid.getChanges().deleted).toHaveLength(2);
    expect(totalOf(grid, 4)).toBe('=SUM(D1:D3)');
    grid.undo();
    expect(grid.getChanges().deleted).toHaveLength(0);

    const node = grid.insertRow(4, 'below', { id: 5, item: 'x', qty: 1, price: 1, total: 2 })!;
    grid.setValue(4, 'total', '=SUM(D1:D3)+D5');
    grid.setSelectedRange(null);
    menu(grid, Number(node.id), 'item', 'deleteRow');
    expect(grid.getRowData()).toHaveLength(4);
    expect(totalOf(grid, 4)).toBe('=SUM(D1:D3)+#REF!');
    grid.undo();
    expect(grid.getRowData()).toHaveLength(5);
    expect(totalOf(grid, 4)).toBe('=SUM(D1:D3)+D5');
  });
});

describe('merged areas by ids and in the state', () => {
  it('reads an area given by spans against the display, then keeps it by ids', () => {
    const grid = make({ mergeCells: [{ rowId: 2, colId: 'qty', rowSpan: 2, colSpan: 2 }] });
    expect(grid.getMergedCells()).toEqual([
      {
        rowId: '2',
        colId: 'qty',
        rowSpan: 2,
        colSpan: 2,
        rowIds: ['2', '3'],
        colIds: ['qty', 'price'],
      },
    ]);
  });

  it('follows its rows: hidden while a sort parts them, back after', () => {
    const grid = make({ mergeCells: [{ rowIds: [1, 2, 3], colIds: ['item'] } as never] });
    const h = hosts[0];
    const merged = () => [...h.querySelectorAll<HTMLElement>('.gn-cell-merged')];
    expect(merged()).toHaveLength(1);
    grid.setSortModel([{ colId: 'price', dir: 'asc' }]); // sum(0), pen(2), cup(5), book(12)
    expect(merged()).toHaveLength(0);
    grid.setSortModel([]);
    expect(merged()).toHaveLength(1);
    // a filtered-out row inside the area: the rows left still merge, from the first
    grid.setFilterModel({ qty: { op: 'gt', value: 1 } });
    expect(grid.getDisplayedRowCount()).toBe(2);
    expect(merged()).toHaveLength(1);
    expect(merged()[0].closest('.gn-row')?.getAttribute('data-row-id')).toBe('1');
  });

  it('saves and restores the merges part of the state', () => {
    const grid = make();
    expect(grid.getState().merges).toEqual([]);
    grid.mergeCells({ startRow: 2, endRow: 3, startCol: 1, endCol: 2 });
    const state = grid.getState();
    expect(state.merges).toEqual([
      expect.objectContaining({ rowIds: ['3', '4'], colIds: ['qty', 'price'] }),
    ]);
    const other = make();
    other.setState({ merges: state.merges });
    expect(other.getMergedCells()).toEqual(grid.getMergedCells());
    other.setState({ merges: [] });
    expect(other.getMergedCells()).toEqual([]);
    // a grid outside spreadsheet mode without merges keeps its state as before
    const plain = make({ spreadsheet: false });
    expect('merges' in plain.getState()).toBe(false);
  });

  it('keeps merges with persistState', () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    };
    const grid = make({ persistState: { key: 'm', storage } });
    grid.mergeCells({ startRow: 0, endRow: 0, startCol: 0, endCol: 2 });
    grid.destroy();
    expect(JSON.parse(store.get('m')!).merges[0].colIds).toEqual(['item', 'qty', 'price']);
    const again = make({ persistState: { key: 'm', storage } });
    expect(again.getMergedCells()[0].colIds).toEqual(['item', 'qty', 'price']);
  });
});

/** Opens the menu of a row number and clicks an item; returns the items' ids and labels. */
function rowMenu(grid: Grid<Row>, rowId: number, item?: string): Array<[string, string]> {
  const h = hosts[grids.indexOf(grid)];
  const cell = h.querySelector<HTMLElement>(
    `.gn-row[data-row-id="${rowId}"] .gn-cell[data-col-id="__rownum"]`,
  )!;
  cell.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 5, clientY: 5 }));
  const items = [...document.querySelectorAll<HTMLElement>('.gn-menu-item')];
  const out = items.map((e): [string, string] => [e.dataset.id ?? '', e.textContent ?? '']);
  if (item) items.find((e) => e.dataset.id === item)!.click();
  grid.closeMenu();
  return out;
}

describe('the menu of the row numbers', () => {
  const sheet = (options: Partial<GridOptions<Row>> = {}) =>
    make({ spreadsheet: true, enableRangeSelection: true, ...options });

  it('offers insert, delete and hide on a row number in spreadsheet mode only', () => {
    const grid = sheet();
    expect(rowMenu(grid, 2).map(([id]) => id)).toEqual([
      'insertRowAbove',
      'insertRowBelow',
      'deleteRow',
      'hideRows',
    ]);
    // a right click outside the selected rows selects the row
    expect(grid.getSelectedRange()).toMatchObject({ startRow: 1, endRow: 1 });
    // read-only: hiding only
    expect(rowMenu(sheet({ editable: false }), 2).map(([id]) => id)).toEqual(['hideRows']);
    // without spreadsheet mode the row numbers have no menu
    const plain = make({ spreadsheet: false, rowNumbers: true, enableRangeSelection: true });
    expect(rowMenu(plain, 2)).toEqual([]);
  });

  it('inserts as many rows as are selected, in one undo step', () => {
    const grid = sheet();
    grid.setSelectedRange({ startRow: 1, endRow: 2, startCol: 1, endCol: 4 });
    const items = rowMenu(grid, 3);
    expect(items[0]).toEqual(['insertRowAbove', 'Insert 2 rows above']);
    expect(items[2]).toEqual(['deleteRow', 'Delete 2 rows']);
    rowMenu(grid, 3, 'insertRowAbove');
    expect(grid.getRowData()).toHaveLength(6);
    expect(grid.getChanges().added).toHaveLength(2);
    expect(totals(grid)).toEqual([
      '=B1*C1',
      undefined,
      undefined,
      '=B4*C4',
      '=B5*C5',
      '=SUM(D1:D5)',
    ]);
    expect(grid.getValue(4, 'total')).toBe(38);
    grid.undo();
    expect(grid.getRowData()).toHaveLength(4);
    expect(totals(grid)).toEqual(['=B1*C1', '=B2*C2', '=B3*C3', '=SUM(D1:D3)']);
    expect(grid.canUndo).toBe(false);
  });

  it('inserts below the last selected row; insertRows from code', () => {
    const grid = sheet();
    grid.setSelectedRange({ startRow: 0, endRow: 1, startCol: 1, endCol: 1 });
    rowMenu(grid, 1, 'insertRowBelow');
    expect(grid.getRowData().map((r) => r.id)).toEqual([1, 2, undefined, undefined, 3, 4]);
    const made = grid.insertRows(3, 'above', [
      { id: 7, item: 'a', qty: 1, price: 1 },
      { id: 8, item: 'b', qty: 1, price: 1 },
      { id: 9, item: 'c', qty: 1, price: 1 },
    ]);
    expect(made.map((n) => n.id)).toEqual(['7', '8', '9']);
    expect(totalOf(grid, 4)).toBe('=SUM(D1:D8)');
    grid.undo();
    expect(totalOf(grid, 4)).toBe('=SUM(D1:D5)');
  });

  it('hides the rows and shows them again', () => {
    const grid = sheet();
    grid.setSelectedRange({ startRow: 1, endRow: 2, startCol: 1, endCol: 1 });
    expect(rowMenu(grid, 2, 'hideRows').find(([id]) => id === 'hideRows')?.[1]).toBe('Hide 2 rows');
    expect(grid.getHiddenRows()).toEqual(['2', '3']);
    // the formulas still number the rows as before
    expect(grid.getValue(4, 'total')).toBe(38);
    expect(rowMenu(grid, 4, 'showRows').map(([id]) => id)).toContain('showRows');
    expect(grid.getHiddenRows()).toEqual([]);
  });

  it('inserts as many rows as are selected from the cell menu too', () => {
    const grid = sheet();
    grid.setSelectedRange({ startRow: 0, endRow: 2, startCol: 1, endCol: 4 });
    menu(grid, 2, 'qty', 'insertRowAbove');
    expect(grid.getRowData()).toHaveLength(7);
    expect(totalOf(grid, 4)).toBe('=SUM(D4:D6)');
  });
});

describe('rows added and deleted from code follow their references', () => {
  it('addRows moves the references below, as Insert row does, in one undo step', () => {
    const grid = make();
    grid.addRows([{ id: 9, item: 'new', qty: 2, price: 2, total: '=B2*C2' }], { index: 1 });
    // the new row's own formula is taken as written for where it is
    expect(totals(grid)).toEqual(['=B1*C1', '=B2*C2', '=B3*C3', '=B4*C4', '=SUM(D1:D4)']);
    expect(grid.getValue(4, 'total')).toBe(42);
    expect(grid.getChanges().added).toHaveLength(1);
    grid.undo();
    expect(totals(grid)).toEqual(['=B1*C1', '=B2*C2', '=B3*C3', '=SUM(D1:D3)']);
    expect(grid.getChanges()).toEqual({ added: [], changed: [], deleted: [] });
    expect(grid.canUndo).toBe(false);
    grid.redo();
    expect(totalOf(grid, 4)).toBe('=SUM(D1:D4)');
  });

  it('deleteRows of a new row gives #REF! and moves the rest up; marked rows keep numbers', () => {
    const grid = make();
    grid.addRows([{ id: 9, item: 'new', qty: 1, price: 1, total: 1 }], { index: 1 });
    grid.setValue(1, 'total', '=B2+B3');
    grid.deleteRows([9]);
    expect(totalOf(grid, 1)).toBe('=#REF!+B2');
    expect(totalOf(grid, 4)).toBe('=SUM(D1:D3)');
    grid.undo();
    expect(totalOf(grid, 1)).toBe('=B2+B3');
    grid.deleteRows([2]);
    expect(totalOf(grid, 1)).toBe('=B2+B3');
  });

  it('applyTransaction moves references without counting as the user changes', () => {
    const grid = make();
    grid.setValue(1, 'item', 'changed');
    grid.applyTransaction({ add: [{ id: 9, item: 'pushed', qty: 1, price: 1 }], addIndex: 0 });
    expect(totals(grid)).toEqual([undefined, '=B2*C2', '=B3*C3', '=B4*C4', '=SUM(D2:D4)']);
    expect(grid.getValue(4, 'total')).toBe(38);
    // the item edit is the only change, and the only undo step
    expect(grid.getChanges().changed).toHaveLength(1);
    grid.undo();
    expect(grid.canUndo).toBe(false);
    grid.applyTransaction({ remove: [{ id: 9 } as Row] });
    expect(totalOf(grid, 4)).toBe('=SUM(D1:D3)');
    expect(grid.getChanges().changed).toHaveLength(0);
  });

  it('a merged area takes in rows added inside it', () => {
    const grid = make({ mergeCells: [{ rowIds: [1, 2], colIds: ['item', 'qty'] } as never] });
    grid.addRows(
      [
        { id: 8, item: 'a', qty: 0, price: 0 },
        { id: 9, item: 'b', qty: 0, price: 0 },
      ],
      { index: 1 },
    );
    expect(grid.getMergedCells()[0].rowIds).toEqual(['1', '8', '9', '2']);
    grid.undo();
    expect(grid.getMergedCells()[0].rowIds).toEqual(['1', '2']);
  });

  it('leaves grids outside spreadsheet mode as they were', () => {
    const grid = make({ spreadsheet: false });
    grid.addRows([{ id: 9, item: 'new', qty: 1, price: 1 }], { index: 0 });
    expect(totalOf(grid, 4)).toBe('=SUM(D1:D3)');
  });
});
