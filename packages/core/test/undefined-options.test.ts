import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type Grid } from '../src';
import { DEFAULT_OPTIONS } from '../src/core/options';

interface Row {
  id: number;
  name: string;
}

let grid: Grid<Row> | undefined;

afterEach(() => {
  grid?.destroy();
  grid = undefined;
  document.body.innerHTML = '';
});

function make(options: Record<string, unknown>): Grid<Row> {
  const host = document.createElement('div');
  document.body.appendChild(host);
  grid = createGrid<Row>(host, {
    columns: [{ field: 'name', header: 'Name' }],
    rowData: [{ id: 1, name: 'a' }],
    getRowId: (r) => r.id,
    ...options,
  });
  return grid;
}

describe('options given as undefined', () => {
  it('keep their defaults at creation', () => {
    const g = make({
      fitColumns: undefined,
      rowHeight: undefined,
      groupBy: undefined,
      undoLimit: undefined,
    });
    const opts = g.getOptions();
    expect(opts.fitColumns).toBe(true);
    expect(opts.rowHeight).toBe(DEFAULT_OPTIONS.rowHeight);
    expect(opts.groupBy).toEqual([]);
    expect(opts.undoLimit).toBe(DEFAULT_OPTIONS.undoLimit);
  });

  it('go back to their defaults in setOptions', () => {
    const g = make({ fitColumns: false, rowHeight: 50, filterRow: true });
    g.setOptions({ fitColumns: undefined, rowHeight: undefined, filterRow: undefined });
    const opts = g.getOptions();
    expect(opts.fitColumns).toBe(true);
    expect(opts.rowHeight).toBe(DEFAULT_OPTIONS.rowHeight);
    expect(opts.filterRow).toBe(false);
  });

  it('still set an option without a default to undefined', () => {
    const g = make({ tooltipDelay: 100 });
    g.setOptions({ tooltipDelay: undefined });
    expect(g.getOptions().tooltipDelay).toBeUndefined();
  });

  it('do not share the default groupBy array between grids', () => {
    const a = make({}).getOptions().groupBy;
    grid!.destroy();
    const b = make({}).getOptions().groupBy;
    expect(a).not.toBe(b);
    expect(DEFAULT_OPTIONS.groupBy).toEqual([]);
  });
});
