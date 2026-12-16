import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type Grid, type GridOptions } from '../src';

interface Row {
  id: number;
  name: string;
  qty: number;
  team?: string;
  parentId?: number | null;
}

let host: HTMLElement;
let grid: Grid<Row>;

const ROWS: Row[] = [
  { id: 1, name: 'Ann', qty: 3, team: 'A' },
  { id: 2, name: 'Bob', qty: 1, team: 'A' },
  { id: 3, name: 'Cid', qty: 5, team: 'B' },
];

function make(options: Partial<GridOptions<Row>> = {}, rows: Row[] = ROWS): Grid<Row> {
  host = document.createElement('div');
  document.body.appendChild(host);
  return createGrid<Row>(host, {
    columns: [
      { field: 'name' },
      { field: 'qty', type: 'number', aggregate: 'sum' },
      { field: 'team' },
    ],
    rowData: rows.map((r) => ({ ...r })),
    getRowId: (r) => r.id,
    ...options,
  });
}

afterEach(() => {
  grid?.destroy();
  host?.remove();
});

const shown = () => grid.getDisplayedRows().map((r) => r.id);

describe('hideRows / showRows', () => {
  it('hides rows without filtering, and shows them again', () => {
    grid = make();
    const seen: string[][] = [];
    grid.on('hiddenRowsChanged', (e) => seen.push(e.rowIds));
    grid.hideRows([2, 99]);
    expect(shown()).toEqual([1, 3]);
    expect(grid.getHiddenRows()).toEqual(['2']); // unknown ids are skipped
    expect(grid.isRowHidden(2)).toBe(true);
    expect(grid.getFilterModel()).toEqual({});
    expect(grid.getRowData().map((r) => r.id)).toEqual([1, 2, 3]); // still in the data
    grid.hideRows([2]); // no change, no event
    grid.showRows([2]);
    expect(shown()).toEqual([1, 2, 3]);
    grid.hideRows([1, 3]);
    grid.showRows();
    expect(shown()).toEqual([1, 2, 3]);
    expect(seen).toEqual([['2'], [], ['1', '3'], []]);
  });

  it('combines with filters and sort', () => {
    grid = make();
    grid.setSortModel([{ colId: 'qty', dir: 'desc' }]);
    grid.hideRows([3]);
    expect(shown()).toEqual([1, 2]);
    grid.setColumnFilter('qty', { op: 'gt', value: 1 });
    expect(shown()).toEqual([1]);
    grid.setColumnFilter('qty', null);
    grid.showRows([3]);
    expect(shown()).toEqual([3, 1, 2]);
  });

  it('keeps changes of hidden rows, and forgets ids of rows gone after setRowData', () => {
    grid = make();
    grid.hideRows([1]);
    grid.setValue(1, 'name', 'Anna');
    expect(grid.getChanges().changed.map((r) => r.id)).toEqual([1]);
    grid.setRowData([
      { id: 1, name: 'A', qty: 1 },
      { id: 4, name: 'D', qty: 1 },
    ]);
    expect(grid.getHiddenRows()).toEqual(['1']);
    expect(shown()).toEqual([4]);
    grid.setRowData([{ id: 4, name: 'D', qty: 1 }]);
    expect(grid.getHiddenRows()).toEqual([]);
  });

  it('works with grouping: a group whose rows are all hidden goes away', () => {
    grid = make({ groupBy: ['team'], groupDefaultExpanded: true });
    grid.hideRows([3]);
    const groups = () =>
      Array.from({ length: grid.getDisplayedRowCount() }, (_, i) => grid.getNodeAt(i))
        .filter((n) => n?.group)
        .map((n) => n!.group!.key);
    expect(groups()).toEqual(['A']);
    expect(shown()).toEqual([1, 2]);
  });

  it('hides a tree parent with its children', () => {
    grid = make({ treeData: { parentIdField: 'parentId', defaultExpanded: true } }, [
      { id: 1, name: 'P', qty: 0, parentId: null },
      { id: 2, name: 'C', qty: 1, parentId: 1 },
      { id: 3, name: 'Q', qty: 2, parentId: null },
    ]);
    expect(shown()).toEqual([1, 2, 3]);
    grid.hideRows([1]);
    expect(shown()).toEqual([3]);
  });

  it('leaves hidden rows out of exports unless includeHiddenRows', () => {
    grid = make();
    grid.hideRows([2]);
    expect(grid.getCsv()).not.toContain('Bob');
    const all = grid.getCsv({ includeHiddenRows: true });
    expect(all.indexOf('Ann')).toBeLessThan(all.indexOf('Bob'));
    expect(all.indexOf('Bob')).toBeLessThan(all.indexOf('Cid'));
    expect(shown()).toEqual([1, 3]); // the view is unchanged
  });
});
