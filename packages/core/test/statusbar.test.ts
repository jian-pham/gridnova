import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type Grid, type GridOptions } from '../src';

interface Row {
  id: number;
  name: string;
  qty: number | null;
}

let host: HTMLElement;
let grid: Grid<Row>;

function make(options: Partial<GridOptions<Row>> = {}): Grid<Row> {
  host = document.createElement('div');
  document.body.appendChild(host);
  return createGrid<Row>(host, {
    columns: [{ field: 'name' }, { field: 'qty', type: 'number' }],
    rowData: [
      { id: 1, name: 'Ann', qty: 1000 },
      { id: 2, name: 'Bob', qty: 5 },
      { id: 3, name: 'Cid', qty: null },
      { id: 4, name: 'Dan', qty: 2.5 },
    ],
    getRowId: (r) => r.id,
    statusBar: true,
    locale: 'en-US',
    ...options,
  });
}

afterEach(() => {
  grid?.destroy();
  host?.remove();
});

const frame = () => new Promise((r) => requestAnimationFrame(r));
const bar = () => host.querySelector<HTMLElement>('.gn-statusbar')!;
const value = (agg: string) =>
  bar().querySelector(`.gn-statusbar-${agg} .gn-statusbar-value`)?.textContent ?? null;

describe('status bar', () => {
  it('sums the selected range', async () => {
    grid = make();
    grid.setSelectedRange({ startRow: 0, endRow: 3, startCol: 0, endCol: 1 });
    expect(grid.getRangeSummary()).toEqual({
      cells: 8,
      count: 7,
      numbers: 3,
      sum: 1007.5,
      avg: 1007.5 / 3,
      min: 2.5,
      max: 1000,
    });
    await frame();
    expect(bar().hidden).toBe(false);
    expect(host.querySelector('.gn-root')!.classList.contains('gn-has-statusbar')).toBe(true);
    expect(value('sum')).toBe('1,007.5');
    expect(value('avg')).toBe('335.83');
    expect(value('count')).toBe('7');
    expect(bar().querySelector('.gn-statusbar-rows')!.textContent).toBe('4 rows');
  });

  it('shows nothing for one cell, and no sums for text', async () => {
    grid = make({ statusBar: { aggregates: ['count', 'sum', 'max'] } });
    grid.setSelectedRange({ startRow: 0, endRow: 0, startCol: 1, endCol: 1 });
    await frame();
    expect(value('count')).toBeNull();
    grid.setSelectedRange({ startRow: 0, endRow: 2, startCol: 0, endCol: 0 });
    await frame();
    expect(value('count')).toBe('3');
    expect(value('sum')).toBeNull();
    grid.setSelectedRange({ startRow: 0, endRow: 1, startCol: 1, endCol: 1 });
    await frame();
    expect(value('max')).toBe('1,000');
    expect(value('avg')).toBeNull(); // not asked for
  });

  it('counts filtered and selected rows, and follows edits', async () => {
    grid = make();
    grid.setQuickFilter('an');
    grid.selectRows([1]);
    await frame();
    expect(bar().querySelector('.gn-statusbar-rows')!.textContent).toBe('2 of 4 rows · 1 selected');
    grid.setQuickFilter('');
    grid.setSelectedRange({ startRow: 0, endRow: 1, startCol: 1, endCol: 1 });
    await frame();
    expect(value('sum')).toBe('1,005');
    grid.setValue(2, 'qty', 10);
    await frame();
    expect(value('sum')).toBe('1,010');
  });

  it('is off by default', () => {
    grid = make({ statusBar: undefined });
    expect(bar().hidden).toBe(true);
  });
});
