import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type Grid, type GridOptions } from '../src';

interface Row {
  id: number;
  name: string;
}

let host: HTMLElement;
let grid: Grid<Row>;

function make(opts: Partial<GridOptions<Row>> = {}): Grid<Row> {
  host = document.createElement('div');
  document.body.appendChild(host);
  return createGrid<Row>(host, {
    columns: [{ field: 'name' }],
    rowData: Array.from({ length: 30 }, (_, i) => ({ id: i + 1, name: `R${i + 1}` })),
    getRowId: (r) => r.id,
    editable: true,
    ...opts,
  });
}

afterEach(() => {
  grid?.destroy();
  host?.remove();
});

const ids = () => grid.getRowData().map((r) => r.id);

describe('where new rows go', () => {
  it('under the focused row', () => {
    grid = make();
    grid.setFocusedCell(4, 'name');
    grid.addRows([{ id: 100, name: 'new' }]);
    expect(ids().indexOf(100)).toBe(5);
  });

  it('at the top of the page shown when no row is focused, not after the last row', () => {
    grid = make({ pagination: true, pageSize: 10 });
    grid.setPage(2);
    grid.addRows([{ id: 100, name: 'new' }]);
    expect(ids().indexOf(100)).toBe(20); // before R21, the first row of page 3
    expect(grid.getPage()).toBe(2);
  });

  it('newRowPosition: bottom appends, top ignores the focus', () => {
    grid = make({ newRowPosition: 'bottom' });
    grid.setFocusedCell(4, 'name');
    grid.addRows([{ id: 100, name: 'new' }]);
    expect(ids().at(-1)).toBe(100);
    grid.destroy();
    host.remove();
    grid = make({ newRowPosition: 'top' });
    grid.setFocusedCell(4, 'name');
    grid.addRows([{ id: 101, name: 'new' }]);
    expect(ids()[0]).toBe(101);
  });
});
