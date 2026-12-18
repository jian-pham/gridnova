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
const fields = (grid: Grid<Row>) => grid.getColumns().map((c) => c.colId);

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

describe('merged areas by ids', () => {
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
});
