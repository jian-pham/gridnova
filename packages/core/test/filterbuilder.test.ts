import { afterEach, describe, expect, it } from 'vitest';
import {
  createGrid,
  type AdvancedFilter,
  type DataSourceParams,
  type Grid,
  type GridOptions,
  type GridState,
} from '../src';
import { choose, labelOf, valueOf } from './helpers/select';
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

// ------------------------------------------------------------------ dialog

const dialog = () => host.querySelector<HTMLDialogElement>('.gn-filter-builder');
const conds = () => [...dialog()!.querySelectorAll<HTMLElement>('.gn-fb-cond')];
const set = (control: Element, value: string) => {
  if (control.classList.contains('gn-select')) return choose(control, value);
  (control as HTMLInputElement).value = value;
  control.dispatchEvent(new Event('input'));
};
const fill = (row: HTMLElement, colId: string, op: string, value = '', value2 = '') => {
  set(row.querySelector('.gn-fb-col')!, colId);
  set(row.querySelector('.gn-fb-op')!, op);
  const [a, b] = row.querySelectorAll<HTMLInputElement>('.gn-fb-value');
  set(a, value);
  set(b, value2);
};
const apply = () => dialog()!.querySelector<HTMLButtonElement>('.gn-fb-apply')!.click();
const key = (target: Element, k: string, shift = false) =>
  target.dispatchEvent(new KeyboardEvent('keydown', { key: k, shiftKey: shift, bubbles: true }));

describe('filter builder dialog', () => {
  it('opens with one empty condition and labelled controls', () => {
    grid = make();
    grid.openFilterBuilder();
    const d = dialog()!;
    expect(d).not.toBeNull();
    const title = d.querySelector(`#${d.getAttribute('aria-labelledby')}`)!;
    expect(title.textContent).toBe('Filter builder');
    expect(conds()).toHaveLength(1);
    for (const c of d.querySelectorAll('select, input, button.gn-fb-remove'))
      expect(c.getAttribute('aria-label') || c.textContent).toBeTruthy();
    // focus starts in the dialog
    expect(d.contains(document.activeElement)).toBe(true);
  });

  it('builds a filter with a nested group and applies it', () => {
    grid = make();
    grid.openFilterBuilder();
    const d = dialog()!;
    fill(conds()[0], 'team', 'equals', 'A');
    set(d.querySelector('.gn-fb-join')!, 'or');
    d.querySelector<HTMLButtonElement>('.gn-fb-root > .gn-fb-add .gn-fb-add-group')!.click();
    const inner = conds()[1];
    expect(inner.closest('.gn-fb-group:not(.gn-fb-root)')).not.toBeNull();
    fill(inner, 'qty', 'between', '4', '9');
    apply();
    expect(dialog()).toBeNull();
    expect(grid.getAdvancedFilter()).toEqual({
      op: 'or',
      conditions: [
        { colId: 'team', op: 'equals', value: 'A' },
        { op: 'and', conditions: [{ colId: 'qty', op: 'between', value: '4', value2: '9' }] },
      ],
    });
    expect(ids()).toEqual([1, 3, 4, 5]);
  });

  it('shows the current filter, keeps conditions it cannot show, and drops unfinished ones', () => {
    grid = make();
    grid.setAdvancedFilter({
      op: 'and',
      conditions: [
        { colId: 'qty', op: 'gte', value: 2 },
        { colId: 'team', op: 'in', values: ['A', 'B'] },
      ],
    });
    grid.openFilterBuilder();
    const [first, second] = conds();
    expect(valueOf(first.querySelector('.gn-fb-col')!)).toBe('qty');
    expect(valueOf(first.querySelector('.gn-fb-op')!)).toBe('gte');
    expect(first.querySelector<HTMLInputElement>('.gn-fb-value')!.value).toBe('2');
    // the grid's number box (`components.number`)
    expect(first.querySelector('.gn-fb-value')!.classList.contains('gn-number-box')).toBe(true);
    expect(labelOf(second.querySelector('.gn-fb-op')!)).toBe('(custom condition)');
    // a new condition without a value is left out
    dialog()!.querySelector<HTMLButtonElement>('.gn-fb-add-condition')!.click();
    expect(conds()).toHaveLength(3);
    expect(document.activeElement).toBe(conds()[2].querySelector('.gn-fb-col'));
    apply();
    expect(grid.getAdvancedFilter()).toEqual({
      op: 'and',
      conditions: [
        { colId: 'qty', op: 'gte', value: '2' },
        { colId: 'team', op: 'in', values: ['A', 'B'] },
      ],
    });
    expect(ids()).toEqual([2, 3, 4]);
  });

  it('removes conditions and groups', () => {
    grid = make();
    grid.setAdvancedFilter(sample());
    grid.openFilterBuilder();
    dialog()!
      .querySelector<HTMLButtonElement>('.gn-fb-group:not(.gn-fb-root) .gn-fb-remove')!
      .click();
    expect(conds()).toHaveLength(1);
    conds()[0].querySelector<HTMLButtonElement>('.gn-fb-remove')!.click();
    expect(conds()).toHaveLength(0);
    expect(dialog()!.querySelector<HTMLElement>('.gn-fb-empty')!.hidden).toBe(false);
    apply();
    expect(grid.getAdvancedFilter()).toBeNull();
  });

  it('Escape and Cancel close without changes; Clear clears', () => {
    grid = make();
    grid.setAdvancedFilter(sample());
    grid.openFilterBuilder();
    fill(conds()[0], 'team', 'equals', 'C');
    key(conds()[0].querySelector('.gn-fb-value')!, 'Escape');
    expect(dialog()).toBeNull();
    expect(grid.getAdvancedFilter()).toEqual(sample());
    grid.openFilterBuilder();
    dialog()!.querySelector<HTMLButtonElement>('.gn-fb-cancel')!.click();
    expect(grid.getAdvancedFilter()).toEqual(sample());
    grid.openFilterBuilder();
    dialog()!.querySelector<HTMLButtonElement>('.gn-fb-clear')!.click();
    expect(dialog()).toBeNull();
    expect(grid.getAdvancedFilter()).toBeNull();
  });

  it('keeps Tab inside the dialog and gives focus back on close', () => {
    grid = make();
    grid.root.focus();
    grid.openFilterBuilder();
    const d = dialog()!;
    const apply = d.querySelector<HTMLButtonElement>('.gn-fb-apply')!;
    apply.focus();
    key(apply, 'Tab');
    expect(document.activeElement).toBe(d.querySelector('.gn-fb-join'));
    key(document.activeElement!, 'Tab', true);
    expect(document.activeElement).toBe(apply);
    grid.closeFilterBuilder();
    expect(document.activeElement).toBe(grid.elements.scroller);
  });

  it('offers the entry in the header menu and side panel only with the option', () => {
    grid = make({ sidePanel: { open: 'filters', panels: ['filters'] } });
    grid.openHeaderMenu('name');
    expect(document.querySelector('[data-id="filterBuilder"]')).toBeNull();
    expect(host.querySelector('.gn-side-builder')).toBeNull();
    grid.closeMenu();
    grid.destroy();
    host.remove();

    grid = make({ filterBuilder: true, sidePanel: { open: 'filters', panels: ['filters'] } });
    const entry = host.querySelector<HTMLElement>('.gn-side-builder .gn-side-filter-open')!;
    entry.click();
    expect(dialog()).not.toBeNull();
    fill(conds()[0], 'name', 'contains', 'a');
    apply();
    expect(ids()).toEqual([1, 5]);
    expect(host.querySelector('.gn-side-builder')!.classList.contains('gn-active')).toBe(true);
    host.querySelector<HTMLButtonElement>('.gn-side-builder .gn-side-chip-remove')!.click();
    expect(grid.getAdvancedFilter()).toBeNull();
  });
});
