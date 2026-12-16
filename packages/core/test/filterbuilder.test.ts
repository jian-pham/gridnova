import { afterEach, describe, expect, it } from 'vitest';
import {
  createGrid,
  type AdvancedFilter,
  type DataSourceParams,
  type Grid,
  type GridOptions,
  type GridState,
} from '../src';
import { matchesAdvanced, pruneAdvanced } from '../src/model/filter';

interface Row {
  id: number;
  name: string | null;
  team: string;
  qty: number;
}

let host: HTMLElement;
let grid: Grid<Row>;

const rows = (): Row[] => [
  { id: 1, name: 'Ann', team: 'A', qty: 1 },
  { id: 2, name: 'Bob', team: 'B', qty: 2 },
  { id: 3, name: null, team: 'A', qty: 3 },
  { id: 4, name: 'Cid', team: 'B', qty: 4 },
  { id: 5, name: 'Dan', team: 'C', qty: 5 },
];

function make(options: Partial<GridOptions<Row>> = {}): Grid<Row> {
  host = document.createElement('div');
  document.body.appendChild(host);
  return createGrid<Row>(host, {
    columns: [{ field: 'name' }, { field: 'team' }, { field: 'qty', type: 'number' }],
    rowData: rows(),
    getRowId: (r) => r.id,
    ...options,
  });
}

afterEach(() => {
  grid?.destroy();
  host?.remove();
});

const ids = () => grid.getDisplayedRows().map((r) => r.id);

/** team A, or (qty > 3 and name starts with C) */
const sample = (): AdvancedFilter => ({
  op: 'or',
  conditions: [
    { colId: 'team', op: 'equals', value: 'A' },
    {
      op: 'and',
      conditions: [
        { colId: 'qty', op: 'gt', value: 3 },
        { colId: 'name', op: 'startsWith', value: 'c' },
      ],
    },
  ],
});

describe('advanced filter model', () => {
  it('prunes empty groups and rejected conditions', () => {
    expect(pruneAdvanced(null)).toBeNull();
    expect(pruneAdvanced({ op: 'and', conditions: [] })).toBeNull();
    expect(pruneAdvanced({ op: 'or', conditions: [{ op: 'and', conditions: [] }] })).toBeNull();
    const kept = pruneAdvanced(sample(), (c) => c.colId !== 'name');
    expect(kept).toEqual({
      op: 'or',
      conditions: [
        { colId: 'team', op: 'equals', value: 'A' },
        { op: 'and', conditions: [{ colId: 'qty', op: 'gt', value: 3 }] },
      ],
    });
  });

  it('walks and / or groups', () => {
    const f = sample();
    const pass = new Set(['team', 'qty']);
    expect(matchesAdvanced(f, (c) => pass.has(c.colId))).toBe(true);
    pass.delete('team');
    expect(matchesAdvanced(f, (c) => pass.has(c.colId))).toBe(false);
    pass.add('name');
    expect(matchesAdvanced(f, (c) => pass.has(c.colId))).toBe(true);
  });
});

describe('setAdvancedFilter', () => {
  it('filters across columns with nested and / or', () => {
    grid = make();
    grid.setAdvancedFilter(sample());
    expect(ids()).toEqual([1, 3, 4]);
    expect(grid.getAdvancedFilter()).toEqual(sample());
    grid.setAdvancedFilter(null);
    expect(ids()).toEqual([1, 2, 3, 4, 5]);
    expect(grid.getAdvancedFilter()).toBeNull();
  });

  it('applies with the column filters and the quick filter (and)', () => {
    grid = make();
    grid.setAdvancedFilter(sample());
    grid.setColumnFilter('qty', { op: 'gte', value: 3 });
    expect(ids()).toEqual([3, 4]);
    grid.setQuickFilter('cid');
    expect(ids()).toEqual([4]);
    // the other filters keep it
    expect(grid.getAdvancedFilter()).toEqual(sample());
  });

  it('keeps a copy: changing the given or returned model does nothing', () => {
    grid = make();
    const f = sample();
    grid.setAdvancedFilter(f);
    f.op = 'and';
    grid.getAdvancedFilter()!.op = 'and';
    expect(ids()).toEqual([1, 3, 4]);
  });

  it('ignores conditions on unknown columns and drops empty groups', () => {
    grid = make();
    grid.setAdvancedFilter({
      op: 'and',
      conditions: [
        { colId: 'nope', op: 'equals', value: 'x' },
        { colId: 'team', op: 'equals', value: 'b' },
        { op: 'or', conditions: [] },
      ],
    });
    expect(ids()).toEqual([2, 4]);
    expect(grid.getAdvancedFilter()!.conditions).toHaveLength(2);
    grid.setAdvancedFilter({ op: 'and', conditions: [{ op: 'or', conditions: [] }] });
    expect(grid.getAdvancedFilter()).toBeNull();
  });

  it('works with grouping', () => {
    grid = make({ groupBy: ['team'], groupDefaultExpanded: true });
    grid.setAdvancedFilter({
      op: 'or',
      conditions: [
        { colId: 'qty', op: 'lt', value: 2 },
        { colId: 'qty', op: 'gt', value: 4 },
      ],
    });
    expect(ids()).toEqual([1, 5]);
    // groups A and C, each with its open row
    expect(grid.getDisplayedRowCount()).toBe(4);
  });

  it('is cleared in pivot mode and comes back after', () => {
    grid = make();
    grid.setAdvancedFilter(sample());
    grid.setPivot({ rows: ['team'], values: ['qty'] });
    expect(grid.getAdvancedFilter()).toBeNull();
    grid.setPivot(null);
    expect(grid.getAdvancedFilter()).toEqual(sample());
    expect(ids()).toEqual([1, 3, 4]);
  });

  it('shows the filtered count in the status bar', async () => {
    grid = make({ statusBar: true });
    grid.setAdvancedFilter({
      op: 'and',
      conditions: [{ colId: 'team', op: 'equals', value: 'a' }],
    });
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    expect(host.querySelector('.gn-statusbar')!.textContent).toContain('2 of 5 rows');
  });
});

describe('events', () => {
  it('goes through beforeFilter and filterChanged', () => {
    grid = make();
    const seen: Array<AdvancedFilter | null> = [];
    grid.on('filterChanged', (e) => seen.push(e.advancedFilter));
    grid.on('beforeFilter', (e) => {
      // a handler can change it: here, team B only
      if (e.advancedFilter?.conditions.length === 2)
        e.advancedFilter = {
          op: 'and',
          conditions: [{ colId: 'team', op: 'equals', value: 'B' }],
        };
    });
    grid.setAdvancedFilter(sample());
    expect(ids()).toEqual([2, 4]);
    expect(seen).toEqual([
      { op: 'and', conditions: [{ colId: 'team', op: 'equals', value: 'B' }] },
    ]);
    // column filter changes carry the advanced filter along
    grid.setColumnFilter('qty', { op: 'gt', value: 2 });
    expect(seen[1]).toEqual(seen[0]);
    expect(ids()).toEqual([4]);
  });

  it('a cancelled beforeFilter keeps the old filter', () => {
    grid = make();
    grid.on('beforeFilter', (e) => {
      if (e.advancedFilter) e.cancel();
    });
    grid.setAdvancedFilter(sample());
    expect(grid.getAdvancedFilter()).toBeNull();
    expect(ids()).toEqual([1, 2, 3, 4, 5]);
  });
});

describe('state', () => {
  it('is part of getState / setState', () => {
    grid = make();
    expect(grid.getState().advancedFilter).toBeNull();
    grid.setAdvancedFilter(sample());
    const state = grid.getState(['advancedFilter']);
    expect(state).toEqual({ advancedFilter: sample() });
    grid.setAdvancedFilter(null);
    grid.setState(state);
    expect(ids()).toEqual([1, 3, 4]);
    grid.setState({ advancedFilter: null });
    expect(ids()).toEqual([1, 2, 3, 4, 5]);
    // other parts leave it alone
    grid.setState({ advancedFilter: sample() });
    grid.setState({ sort: [{ colId: 'qty', dir: 'desc' }] });
    expect(ids()).toEqual([4, 3, 1]);
  });

  it('is saved and restored by persistState', async () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    };
    grid = make({ persistState: { key: 'fb', storage } });
    grid.setAdvancedFilter(sample());
    grid.destroy();
    host.remove();
    const saved = JSON.parse(store.get('fb')!) as GridState;
    expect(saved.advancedFilter).toEqual(sample());
    grid = make({ persistState: { key: 'fb', storage } });
    expect(ids()).toEqual([1, 3, 4]);
  });
});

describe('data source', () => {
  const settle = async () => {
    for (let i = 0; i < 100; i++) await Promise.resolve();
  };

  it('passes the advanced filter in the request and reloads when it changes', async () => {
    const calls: DataSourceParams[] = [];
    host = document.createElement('div');
    document.body.appendChild(host);
    grid = createGrid<Row>(host, {
      columns: [{ field: 'name' }, { field: 'team' }, { field: 'qty', type: 'number' }],
      getRowId: (r) => r.id,
      dataSource: {
        getRows(p) {
          calls.push(p);
          return { rows: rows(), rowCount: 5 };
        },
      },
    });
    await settle();
    expect(calls.length).toBeGreaterThan(0);
    expect('advancedFilter' in calls[0]).toBe(false);
    grid.setAdvancedFilter(sample());
    await settle();
    expect(calls[calls.length - 1].advancedFilter).toEqual(sample());
  });
});
