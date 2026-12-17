import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type Grid, type GridOptions } from '../src';

interface Row {
  id: number;
  name: string;
  qty: number;
}

let host: HTMLElement;
let grid: Grid<Row>;

function make(options: Partial<GridOptions<Row>> = {}): Grid<Row> {
  host = document.createElement('div');
  document.body.appendChild(host);
  return createGrid<Row>(host, {
    columns: [
      { field: 'name', pinned: 'left' },
      { field: 'qty', type: 'number', numberFormat: { minimumFractionDigits: 1 } },
    ],
    rowData: [
      { id: 1, name: 'Ann', qty: 3 },
      { id: 2, name: 'Bob', qty: 1 },
    ],
    getRowId: (r) => r.id,
    editable: true,
    locale: 'en-US',
    pinnedTopRowData: [{ id: -1, name: 'Target', qty: 10 }],
    pinnedBottomRowData: [{ id: -2, name: 'Total', qty: 4 }],
    ...options,
  });
}

afterEach(() => {
  grid?.destroy();
  host?.remove();
});

const texts = (sel: string) =>
  [...host.querySelectorAll(`${sel} .gn-row`)].map((r) =>
    [...r.querySelectorAll('.gn-cell')].map((c) => c.textContent).join('|'),
  );

describe('pinned rows', () => {
  it('draws pinned rows above and below the scrolling rows, formatted', () => {
    grid = make();
    expect(texts('.gn-pinned-top')).toEqual(['Target', '10.0']);
    expect(texts('.gn-pinned-bottom')).toEqual(['Total', '4.0']);
    // not part of the data
    expect(grid.getDisplayedRowCount()).toBe(2);
    expect(grid.getRowData().map((r) => r.name)).toEqual(['Ann', 'Bob']);
    // header, top, 2 rows, bottom
    const root = host.querySelector('.gn-scroller')!;
    expect(root.getAttribute('aria-rowcount')).toBe('5');
    expect(host.querySelector('.gn-body .gn-row')!.getAttribute('aria-rowindex')).toBe('3');
    expect(host.querySelector('.gn-pinned-bottom .gn-row')!.getAttribute('aria-rowindex')).toBe(
      '5',
    );
  });

  it('stays put when rows are sorted, and is not editable', () => {
    grid = make();
    grid.setSortModel([{ colId: 'qty', dir: 'asc' }]);
    expect(texts('.gn-pinned-top')).toEqual(['Target', '10.0']);
    expect(host.querySelector('.gn-pinned-top .gn-cell-editable')).toBeNull();
    expect(host.querySelector('.gn-body .gn-cell-editable')).not.toBeNull();
  });

  it('can be replaced and removed', () => {
    grid = make({ pinnedTopRowData: undefined });
    const top = host.querySelector<HTMLElement>('.gn-pinned-top')!;
    expect(top.style.display).toBe('none');
    grid.setPinnedRows({ top: [{ id: -3, name: 'Goal', qty: 1 }], bottom: [] });
    expect(top.style.display).toBe('');
    expect(top.style.height).toBe('34px');
    expect(texts('.gn-pinned-top')).toEqual(['Goal', '1.0']);
    expect(texts('.gn-pinned-bottom')).toEqual([]);
    expect(grid.getPinnedRows().top[0].name).toBe('Goal');
  });
});
