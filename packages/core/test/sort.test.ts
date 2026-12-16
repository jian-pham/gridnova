import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type Grid } from '../src';

interface Row {
  id: number;
  name: string | null;
  qty: number | null;
  date: string | null;
}

let host: HTMLElement;
let grid: Grid<Row>;

function make(rows: Row[]): Grid<Row> {
  host = document.createElement('div');
  document.body.appendChild(host);
  return createGrid<Row>(host, {
    columns: [{ field: 'name' }, { field: 'qty', type: 'number' }, { field: 'date', type: 'date' }],
    rowData: rows,
    getRowId: (r) => r.id,
  });
}

afterEach(() => {
  grid.destroy();
  host.remove();
});

const ids = () => grid.getDisplayedRows().map((r) => r.id);

describe('sort', () => {
  it('sorts text naturally, ignores case and keeps blanks last both ways', () => {
    grid = make([
      { id: 1, name: 'item 10', qty: 1, date: null },
      { id: 2, name: null, qty: 1, date: null },
      { id: 3, name: 'Item 2', qty: 1, date: null },
      { id: 4, name: 'apple', qty: 1, date: null },
      { id: 5, name: 'item 2', qty: 1, date: null },
    ]);
    grid.setSortModel([{ colId: 'name', dir: 'asc' }]);
    expect(ids()).toEqual([4, 3, 5, 1, 2]); // "Item 2" and "item 2" tie: original order kept
    grid.setSortModel([{ colId: 'name', dir: 'desc' }]);
    expect(ids()).toEqual([1, 3, 5, 4, 2]);
  });

  it('sorts numbers and dates, and by several columns', () => {
    grid = make([
      { id: 1, name: 'b', qty: 5, date: '2026-03-01' },
      { id: 2, name: 'a', qty: null, date: '2025-12-31' },
      { id: 3, name: 'a', qty: 5, date: null },
      { id: 4, name: 'b', qty: -1, date: '2026-01-15' },
    ]);
    grid.setSortModel([{ colId: 'qty', dir: 'desc' }]);
    expect(ids()).toEqual([1, 3, 4, 2]);
    grid.setSortModel([{ colId: 'date', dir: 'asc' }]);
    expect(ids()).toEqual([2, 4, 1, 3]);
    grid.setSortModel([
      { colId: 'qty', dir: 'asc' },
      { colId: 'name', dir: 'desc' },
    ]);
    expect(ids()).toEqual([4, 1, 3, 2]);
  });
});

describe('range outline', () => {
  it('draws one box over the selected range', () => {
    grid = make([
      { id: 1, name: 'a', qty: 1, date: null },
      { id: 2, name: 'b', qty: 2, date: null },
      { id: 3, name: 'c', qty: 3, date: null },
    ]);
    grid.setSelectedRange({ startRow: 0, endRow: 2, startCol: 0, endCol: 1 });
    const boxes = [...host.querySelectorAll<HTMLElement>('.gn-range-box')].filter((b) => !b.hidden);
    expect(boxes).toHaveLength(1);
    expect(boxes[0].style.height).toBe(`${3 * 34}px`);
    expect(boxes[0].classList.contains('gn-range-single')).toBe(false);
    // one cell: the same box, thicker, round the focused cell
    grid.setSelectedRange({ startRow: 1, endRow: 1, startCol: 1, endCol: 1 });
    const single = [...host.querySelectorAll<HTMLElement>('.gn-range-box')].filter(
      (b) => !b.hidden,
    );
    expect(single).toHaveLength(1);
    expect(single[0].classList.contains('gn-range-single')).toBe(true);
    expect(single[0].style.height).toBe('34px');
  });
});

describe('sort inside groups', () => {
  it('orders groups by key and rows inside each open group', () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    grid = createGrid<Row>(host, {
      columns: [
        { field: 'name' },
        { field: 'qty', type: 'number', aggregate: 'sum' },
        { field: 'date' },
      ],
      rowData: [
        { id: 1, name: 'b', qty: 3, date: 'x' },
        { id: 2, name: 'a', qty: 1, date: 'y' },
        { id: 3, name: 'b', qty: 1, date: 'x' },
        { id: 4, name: 'a', qty: 7, date: 'x' },
        { id: 5, name: 'b', qty: null, date: 'y' },
      ],
      getRowId: (r) => r.id,
      groupBy: ['date'],
      groupDefaultExpanded: true,
    });
    grid.setSortModel([{ colId: 'qty', dir: 'desc' }]);
    expect(ids()).toEqual([4, 1, 3, 2, 5]); // group x: 7, 3, 1; group y: 1, blank last
    grid.setSortModel([
      { colId: 'date', dir: 'desc' },
      { colId: 'name', dir: 'asc' },
    ]);
    expect(ids()).toEqual([2, 5, 4, 1, 3]); // y before x; stable inside equal names
  });
});
