import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGrid, type ColumnDef, type Grid } from '../src';
import { ColumnTotals, aggregates, computeAggregates } from '../src/model/aggregate';
import type { Column } from '../src/model/ColumnModel';
import { RowPipeline } from '../src/model/rowPipeline/RowPipeline';
import type { RowNode } from '../src/types';

// Footer totals of a push that moves rows (round 6, item 93): kept column numbers move by the
// difference where that is exact and are added up again otherwise. Every case must give the
// very same numbers as a full pass (`Object.is`, so a -0 or a last bit counts).

function random(seed: number) {
  // spread small seeds: their first few numbers would all be near 0
  let s = (seed * 2654435761) % 2147483647 || 1;
  const next = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 4; i++) next();
  return { next, int: (n: number) => Math.floor(next() * n) };
}

type Kind = 'ints' | 'floats' | 'mixed' | 'big' | 'odd';

/** A value of a column of this kind: whole numbers, prices, both, near 2^53, or anything. */
function value(r: ReturnType<typeof random>, kind: Kind): unknown {
  if (r.next() < 0.08) return null;
  switch (kind) {
    case 'ints':
      return r.int(41) - 20;
    case 'floats':
      return Math.round(r.next() * 200000) / 100;
    case 'mixed':
      return r.next() < 0.7 ? r.int(100) : r.int(1000) / 10;
    case 'big':
      return (r.next() < 0.5 ? 1 : -1) * (2 ** 52 + r.int(1000));
    case 'odd': {
      const list = [0, -0, 1, -1, 0.1, 0.2, Infinity, -Infinity, NaN, '3', '0.5', 'x', '', true];
      return list[r.int(list.length)];
    }
  }
}

const AGGS = ['sum', 'avg', 'min', 'max', 'count'] as const;
const KINDS: Kind[] = ['ints', 'floats', 'mixed', 'big', 'odd'];

function columns(): Column<Record<string, unknown>>[] {
  const out: Column<Record<string, unknown>>[] = [];
  for (const kind of KINDS)
    for (const agg of AGGS) {
      const colId = `${kind}_${agg}`;
      out.push({
        colId,
        def: { field: kind, aggregate: agg },
        read: (row: Record<string, unknown>) => row[kind],
        getValue: (row: Record<string, unknown>) => row[kind],
      } as unknown as Column<Record<string, unknown>>);
    }
  return out;
}

function same(got: Record<string, unknown>, want: Record<string, unknown>, at: string) {
  expect(Object.keys(got), at).toEqual(Object.keys(want));
  for (const k of Object.keys(want))
    expect(Object.is(got[k], want[k]), `${at}, ${k}: ${got[k]} vs ${want[k]}`).toBe(true);
}

describe('ColumnTotals', () => {
  it('gives the numbers of a full pass after random changes (property test)', () => {
    const cols = columns();
    let checks = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const r = random(seed);
      const size = 1 + r.int(80);
      const nodes: RowNode<Record<string, unknown>>[] = [];
      for (let i = 0; i < size; i++) {
        const data: Record<string, unknown> = {};
        for (const k of KINDS) data[k] = value(r, k);
        nodes.push({ id: String(i), data, state: 'normal' } as RowNode<Record<string, unknown>>);
      }
      // which rows are counted (a filter, deleted rows)
      const counted = nodes.map(() => r.next() < 0.8);
      const live = () => nodes.filter((_, i) => counted[i]);
      const totals = ColumnTotals.build(cols, aggregates, size, (visit) =>
        nodes.forEach((n, i) => counted[i] && visit(n, i)),
      )!;
      for (let step = 0; step < 25; step++) {
        const changes: Array<{
          node: RowNode<Record<string, unknown>>;
          index: number;
          counted: boolean;
        }> = [];
        const k = 1 + r.int(6);
        for (let c = 0; c < k; c++) {
          const index = r.int(size);
          const node = nodes[index];
          for (const kind of KINDS) if (r.next() < 0.6) node.data[kind] = value(r, kind);
          if (r.next() < 0.15) counted[index] = !counted[index];
          changes.push({ node, index, counted: counted[index] });
        }
        totals.update(changes);
        const got: Record<string, unknown> = {};
        totals.write(got, live().length);
        const want: Record<string, unknown> = {};
        computeAggregates(cols, live(), aggregates, want);
        same(got, want, `seed ${seed}, step ${step}`);
        checks++;
      }
    }
    expect(checks).toBe(60 * 25);
  });

  it('keeps the sign of a zero extreme as the full pass meets it', () => {
    const cols = columns().filter((c) => c.colId.startsWith('odd_'));
    const nodes = [5, 0, 7].map(
      (odd, i) =>
        ({ id: String(i), data: { odd }, state: 'normal' }) as unknown as RowNode<
          Record<string, unknown>
        >,
    );
    const totals = ColumnTotals.build(cols, aggregates, 3, (visit) => nodes.forEach(visit))!;
    // -0 before the +0: the full pass keeps the first of two equal minimums
    nodes[0].data.odd = -0;
    totals.update([{ node: nodes[0], index: 0, counted: true }]);
    const got: Record<string, unknown> = {};
    totals.write(got, 3);
    const want: Record<string, unknown> = {};
    computeAggregates(cols, nodes, aggregates, want);
    expect(Object.is(want.odd_min, -0)).toBe(true);
    same(got, want, 'zero');
  });

  it('is null for a custom or overridden aggregate', () => {
    const col = {
      colId: 'a',
      def: { aggregate: (v: unknown[]) => v.length },
      read: () => 1,
    } as unknown as Column<unknown>;
    expect(ColumnTotals.build([col], aggregates, 1, () => {})).toBeNull();
    const sum = {
      colId: 'a',
      def: { aggregate: 'sum' },
      read: () => 1,
    } as unknown as Column<unknown>;
    expect(ColumnTotals.build([sum], { ...aggregates, sum: () => 0 }, 1, () => {})).toBeNull();
  });
});

interface Row {
  id: number;
  price: number | null;
  qty: number;
}

let host: HTMLElement;
let grid: Grid<Row>;

afterEach(() => {
  grid?.destroy();
  host?.remove();
  vi.restoreAllMocks();
});

const core = () => (grid as unknown as { core: any }).core;

describe('a push into a sorted column', () => {
  const make = (rows: Row[], cols: ColumnDef<Row>[]) => {
    host = document.createElement('div');
    document.body.appendChild(host);
    grid = createGrid<Row>(host, { columns: cols, rowData: rows, getRowId: (row) => row.id });
    grid.setSortModel([{ colId: 'price', dir: 'asc' }]);
  };

  it('shows the very totals of a full pass, floats included', () => {
    const r = random(3);
    const rows = Array.from({ length: 300 }, (_, i) => ({
      id: i + 1,
      price: r.next() < 0.1 ? null : Math.round(r.next() * 1e5) / 100,
      qty: r.int(20),
    }));
    make(rows, [
      { field: 'price', type: 'number', aggregate: 'avg' },
      { colId: 'total', field: 'price', type: 'number', aggregate: 'sum' },
      { colId: 'low', field: 'price', type: 'number', aggregate: 'min' },
      { colId: 'high', field: 'price', type: 'number', aggregate: 'max' },
      { field: 'qty', type: 'number', aggregate: 'sum' },
      { colId: 'n', field: 'qty', aggregate: 'count' },
    ]);
    grid.setFilterModel({ qty: { op: 'gt', value: 2 } });
    const kept = vi.spyOn(RowPipeline.prototype as any, 'movedTotals');
    for (let push = 0; push < 40; push++) {
      const update = Array.from({ length: 1 + r.int(20) }, () => ({
        id: 1 + r.int(300),
        price: r.next() < 0.05 ? null : Math.round(r.next() * 1e5) / 100,
        ...(r.next() < 0.3 ? { qty: r.int(20) } : {}),
      }));
      grid.applyTransaction({ update });
      // what a full pass adds up: the rows that pass the filter, in data order
      const want: Record<string, unknown> = {};
      const c = core();
      computeAggregates(
        c.columns.all.filter((col: Column<Row>) => col.def.aggregate),
        c.rows.roots.filter((n: RowNode<Row>) => n.data.qty > 2),
        aggregates,
        want,
      );
      same({ ...c.display.totals }, want, `push ${push}`);
      // and every tenth push, the grid's own full pass
      if (push % 10 === 9) {
        const got = { ...c.display.totals };
        c.rows.touch();
        c.renderer.refresh();
        same(got, c.display.totals, `push ${push}, full pass`);
      }
    }
    // the pushes took the kept numbers, not a full pass
    expect(kept.mock.results.filter((x) => x.value).length).toBeGreaterThan(30);
  }, 60_000);

  it('does not read every row for the totals of the second push on', () => {
    let reads = 0;
    const rows = Array.from({ length: 2000 }, (_, i) => ({ id: i + 1, price: i % 97, qty: 1 }));
    make(rows, [
      { field: 'price', type: 'number' },
      {
        field: 'qty',
        type: 'number',
        aggregate: 'sum',
        valueGetter: (row) => {
          reads++;
          return row.qty;
        },
      },
    ]);
    grid.applyTransaction({ update: [{ id: 5, price: -1 }] });
    reads = 0;
    grid.applyTransaction({ update: [{ id: 6, price: -2, qty: 3 }] });
    expect(reads).toBeLessThan(100);
    expect(core().display.totals.qty).toBe(2002);
  });

  it('works custom aggregates out in full, as before', () => {
    const custom = vi.fn((values: unknown[]) => values.length);
    make(
      [1, 2, 3].map((id) => ({ id, price: id, qty: 1 })),
      [
        { field: 'price', type: 'number' },
        { field: 'qty', type: 'number', aggregate: custom },
      ],
    );
    custom.mockClear();
    grid.applyTransaction({ update: [{ id: 1, price: 9 }] });
    grid.applyTransaction({ update: [{ id: 2, price: 8 }] });
    expect(custom).toHaveBeenCalledTimes(2);
    expect(grid.getDisplayedRows().map((r) => r.id)).toEqual([3, 2, 1]);
  });
});
