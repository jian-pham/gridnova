import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type Grid } from '../src';

interface Row {
  id: number;
  team: string;
  name: string;
  qty: number | null;
  price: number;
}

let host: HTMLElement;
let grid: Grid<Row>;

const rows = (): Row[] => [
  { id: 1, team: 'A', name: 'apple', qty: 2, price: 0.1 },
  { id: 2, team: 'A', name: 'banana', qty: 5, price: 0.2 },
  { id: 3, team: 'B', name: 'cherry', qty: null, price: 1.5 },
  { id: 4, team: 'B', name: 'durian', qty: 9, price: 3 },
];

function make(groupBy: string[] = []): Grid<Row> {
  host = document.createElement('div');
  document.body.appendChild(host);
  return createGrid<Row>(host, {
    columns: [
      { field: 'team' },
      { field: 'name' },
      { colId: 'sum', field: 'qty', type: 'number', aggregate: 'sum' },
      { colId: 'avg', header: 'avg', type: 'number', aggregate: 'avg', valueGetter: (r) => r.qty },
      { colId: 'min', header: 'min', type: 'number', aggregate: 'min', valueGetter: (r) => r.qty },
      { colId: 'max', header: 'max', type: 'number', aggregate: 'max', valueGetter: (r) => r.qty },
      { colId: 'count', header: 'count', aggregate: 'count', valueGetter: (r) => r.qty },
      {
        colId: 'amount',
        header: 'amount',
        type: 'number',
        aggregate: 'sum',
        valueGetter: (r) => (r.qty ?? 0) * r.price,
      },
    ],
    rowData: rows(),
    getRowId: (r) => r.id,
    editable: true,
    groupBy,
    groupDefaultExpanded: true,
  });
}

afterEach(() => {
  grid.destroy();
  host.remove();
});

/** Totals as kept incrementally, then the same after a full recompute: they must match. */
function totalsMatchFullRecompute(): void {
  const core = (grid as any).core;
  const snapshot = () => ({
    totals: { ...core.display.totals },
    groups: core.display.rows
      .filter((n: any) => n.group)
      .map((n: any) => ({ ...n.group.aggregates })),
  });
  const incremental = snapshot();
  core.view.recalcAggregates();
  expect(incremental).toEqual(snapshot());
}

describe('footer and group totals after edits', () => {
  it.each([[[]], [['team']]])('stay correct with groupBy %j', (groupBy) => {
    grid = make(groupBy);
    grid.setValue(1, 'sum', 4); // sum, avg, amount move
    totalsMatchFullRecompute();
    grid.setValue(4, 'sum', 1); // the old max goes away: needs a full pass
    totalsMatchFullRecompute();
    grid.setValue(3, 'sum', 7); // blank → number: avg count grows
    totalsMatchFullRecompute();
    grid.setValue(2, 'sum', null); // number → blank
    totalsMatchFullRecompute();
    grid.undo();
    grid.undo();
    totalsMatchFullRecompute();
    expect((grid as any).core.display.totals.sum).toBe(4 + 5 + 1);
  });

  it('keeps float sums clean', () => {
    grid = make();
    grid.setValue(1, 'sum', 3);
    grid.setValue(1, 'sum', 2);
    expect((grid as any).core.display.totals.amount).toBe(2 * 0.1 + 5 * 0.2 + 9 * 3);
  });

  it('ignores rows hidden by a filter', () => {
    grid = make();
    grid.setColumnFilter('team', { op: 'equals', value: 'A' });
    grid.setValue(4, 'sum', 100);
    expect((grid as any).core.display.totals.sum).toBe(7);
  });
});

describe('quick filter text cache', () => {
  it('sees edited values and column changes', () => {
    grid = make();
    grid.setQuickFilter('kiwi');
    expect(grid.getDisplayedRowCount()).toBe(0);
    grid.setQuickFilter('');
    grid.setValue(2, 'name', 'kiwi');
    grid.setQuickFilter('kiwi');
    expect(grid.getDisplayedRows().map((r) => r.id)).toEqual([2]);
    grid.undo();
    grid.setQuickFilter('banana');
    expect(grid.getDisplayedRows().map((r) => r.id)).toEqual([2]);
    grid.setColumnVisible('name', false);
    grid.setQuickFilter('banana');
    expect(grid.getDisplayedRowCount()).toBe(0);
  });
});
