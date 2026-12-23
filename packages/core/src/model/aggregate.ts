import type { AggregateContext, AggregateFn, AggregateName, RowData, RowNode } from '../types';
import type { Column } from './ColumnModel';
import { toNumber } from '../utils/value';

export const aggregates: Record<AggregateName, AggregateFn> = {
  sum: (values) => values.reduce((s: number, v) => s + (toNumber(v) ?? 0), 0),
  avg: (values) => {
    const nums = values.map(toNumber).filter((n): n is number => n !== null);
    return nums.length ? nums.reduce((s, n) => s + n, 0) / nums.length : null;
  },
  // a loop, not Math.min(...nums): spreading 100k+ values overflows the call stack
  min: (values) => extreme(values, (a, b) => a < b),
  max: (values) => extreme(values, (a, b) => a > b),
  count: (values) => values.length,
};

function extreme(values: unknown[], better: (a: number, b: number) => boolean): number | null {
  let out: number | null = null;
  for (const v of values) {
    const n = toNumber(v);
    if (n !== null && (out === null || better(n, out))) out = n;
  }
  return out;
}

/** Numeric-value count behind each `avg` result, keyed by the record holding the results. */
export const avgCounts = new WeakMap<object, Record<string, { n: number }>>();

/**
 * Fills `out[colId]` for every aggregate column over the rows that are not deleted.
 * Built-in aggregates run in one loop without building arrays; custom ones get the
 * usual `(values, rows, context)`; `context` is asked only for them. Returns the number of
 * live rows.
 */
export function computeAggregates<T>(
  cols: Column<T>[],
  nodes: RowNode<T>[],
  registry: Record<string, AggregateFn<unknown>> = aggregates,
  out: Record<string, unknown> = {},
  context?: () => AggregateContext,
): number {
  let live: T[] | null = null;
  let counts: Record<string, { n: number }> | null = null;
  // built-in aggregates of every column in one pass over the rows: at a million rows each
  // pass costs more in memory reads than in arithmetic
  const fast: Array<{ col: Column<T>; agg: AggregateName; read: (row: T) => unknown }> = [];
  for (const c of cols) {
    const agg = c.def.aggregate!;
    const builtin =
      typeof agg === 'string' &&
      agg in aggregates &&
      registry[agg] === aggregates[agg as AggregateName];
    if (builtin) {
      if (agg !== 'count') fast.push({ col: c, agg: agg as AggregateName, read: c.read });
      continue;
    }
    live ??= nodes.filter((n) => n.state !== 'deleted').map((n) => n.data);
    out[c.colId] = runAggregate(
      agg,
      live.map((r) => c.getValue(r)),
      live,
      registry,
      context?.(),
    );
  }
  const k = fast.length;
  const sum = new Float64Array(k);
  const num = new Float64Array(k);
  const min = new Float64Array(k).fill(Infinity);
  const max = new Float64Array(k).fill(-Infinity);
  const reads = fast.map((f) => f.read);
  let liveCount = 0;
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    if (node.state === 'deleted') continue;
    liveCount++;
    const data = node.data;
    for (let j = 0; j < k; j++) {
      const raw = reads[j](data);
      const v = typeof raw === 'number' ? (raw === raw ? raw : null) : toNumber(raw);
      if (v === null) continue;
      sum[j] += v;
      num[j]++;
      if (v < min[j]) min[j] = v;
      if (v > max[j]) max[j] = v;
    }
  }
  for (const c of cols)
    if (c.def.aggregate === 'count' && !(c.colId in out)) out[c.colId] = liveCount;
  fast.forEach(({ col, agg }, j) => {
    const n = num[j];
    if (agg === 'sum') out[col.colId] = sum[j];
    else if (agg === 'min') out[col.colId] = n ? min[j] : null;
    else if (agg === 'max') out[col.colId] = n ? max[j] : null;
    else {
      out[col.colId] = n ? sum[j] / n : null;
      (counts ??= {})[col.colId] = { n };
    }
  });
  if (counts) avgCounts.set(out, counts);
  return liveCount;
}

/** Runs a built-in, registered (by name) or inline aggregate. */
export function runAggregate<T = RowData>(
  agg: AggregateName | string | AggregateFn<T>,
  values: unknown[],
  rows: T[],
  registry: Record<string, AggregateFn<unknown>> = aggregates,
  context?: AggregateContext,
): unknown {
  const fn = typeof agg === 'function' ? agg : (registry[agg] as AggregateFn<T> | undefined);
  if (!fn) return undefined;
  return context ? fn(values, rows, context) : fn(values, rows);
}

/** Rounds away float noise that repeated `+=` leaves behind (0.1 + 0.2 → 0.3). */
const clean = (v: number) => Number(v.toPrecision(15));

/**
 * Updates one built-in total in place after a single value changed from `before` to `after`,
 * without reading the other rows. Returns false when that is not possible (custom or
 * overridden aggregate, the old min/max was removed, unknown count for `avg`): recompute then.
 *
 * `count` is the number of numeric values behind an `avg`, kept up to date here.
 */
export function adjustAggregate(
  agg: unknown,
  registry: Record<string, AggregateFn<unknown>>,
  current: unknown,
  before: unknown,
  after: unknown,
  count?: { n: number },
): { ok: boolean; value?: unknown } {
  if (typeof agg !== 'string' || !(agg in aggregates)) return { ok: false };
  if (registry[agg] !== aggregates[agg as AggregateName]) return { ok: false };
  const b = toNumber(before);
  const a = toNumber(after);
  switch (agg as AggregateName) {
    case 'count':
      return { ok: true, value: current };
    case 'sum':
      return { ok: true, value: clean((toNumber(current) ?? 0) + (a ?? 0) - (b ?? 0)) };
    case 'avg': {
      if (!count) return { ok: false };
      const sum = (toNumber(current) ?? 0) * count.n + (a ?? 0) - (b ?? 0);
      count.n += (a === null ? 0 : 1) - (b === null ? 0 : 1);
      return { ok: true, value: count.n ? clean(sum / count.n) : null };
    }
    case 'min':
    case 'max': {
      const better = (x: number, y: number) => (agg === 'min' ? x < y : x > y);
      if (
        a !== null &&
        (current === null || current === undefined || better(a, current as number))
      ) {
        return { ok: true, value: a };
      }
      // the old extreme went away (or got worse): only a full pass can find the new one
      if (b !== null && b === current) return { ok: false };
      return { ok: true, value: current };
    }
  }
  return { ok: false };
}

/** The number `computeAggregates` adds for a raw value; NaN for none (skipped). */
function numberOf(raw: unknown): number {
  if (typeof raw === 'number') return raw;
  const n = toNumber(raw);
  return n === null ? NaN : n;
}

/**
 * Default of `totalsCacheSize`: the most numbers the totals kept for pushes may hold (8 bytes
 * each, so 128 MB), well above a million rows with a few aggregate columns.
 */
export const TOTALS_CACHE_SIZE = 2 ** 24;

/** The numbers `ColumnTotals` keeps for `rows` rows: one per row and built-in non-count column. */
export function keptNumbers<T>(aggCols: Column<T>[], rows: number): number {
  let cols = 0;
  for (const c of aggCols) if (c.def.aggregate !== 'count') cols++;
  return cols * rows;
}

/** Above this, a sum of whole numbers may round on the way: it is worked out again instead. */
const EXACT = 2 ** 53;

interface ColumnState<T> {
  agg: 'sum' | 'avg' | 'min' | 'max';
  read: (row: T) => unknown;
  /** Each top-level row's number, NaN when it is not counted (filtered out, deleted, blank). */
  values: Float64Array;
  sum: number;
  n: number;
  min: number;
  max: number;
  /** Counted values that are not whole numbers; the sum moves by the difference only at 0. */
  fractions: number;
  /** Sum of absolute values, exact while every value is whole and it stays below 2^53. */
  abs: number;
}

/**
 * Footer totals of a flat list kept between passes, for pushes that change values only.
 * Each built-in aggregate column keeps every top-level row's number in a typed array, in
 * data order, so the totals come out exactly as `computeAggregates` gives them:
 *
 * - `count`, and `min` / `max` while the old extreme is not the value that went away (nor
 *   a zero, whose sign the order decides), move by the difference;
 * - `sum` and `avg` move by the difference while every value is a whole number and the sum
 *   of their sizes stays below 2^53: every partial sum is then exact, in any order;
 * - otherwise that column is added up again from the array, in the same order and with the
 *   same operations as the full pass (so with the same rounding), which reads no row.
 *
 * Moving a float sum by the difference (even with Kahan or Neumaier compensation) would
 * round differently from the full pass, so it is never done.
 */
export class ColumnTotals<T> {
  private constructor(
    /** The aggregate columns' ids in order, and their state (none for `count`). */
    private readonly ids: Array<{ id: string; state: ColumnState<T> | null }>,
    private readonly cols: ColumnState<T>[],
  ) {}

  /**
   * Null when a column has a custom or overridden aggregate (its function may read rows in
   * any way). `rows` lists the counted rows with their index in `size` top-level rows.
   */
  static build<T>(
    aggCols: Column<T>[],
    registry: Record<string, AggregateFn<unknown>> = aggregates,
    size: number,
    rows: (visit: (node: RowNode<T>, index: number) => void) => void,
  ): ColumnTotals<T> | null {
    const ids: Array<{ id: string; state: ColumnState<T> | null }> = [];
    const cols: ColumnState<T>[] = [];
    for (const c of aggCols) {
      const agg = c.def.aggregate;
      if (typeof agg !== 'string' || !(agg in aggregates)) return null;
      if (registry[agg] !== aggregates[agg as AggregateName]) return null;
      let state: ColumnState<T> | null = null;
      if (agg !== 'count')
        cols.push(
          (state = {
            agg: agg as ColumnState<T>['agg'],
            read: c.read,
            values: new Float64Array(size).fill(NaN),
            sum: 0,
            n: 0,
            min: Infinity,
            max: -Infinity,
            fractions: 0,
            abs: 0,
          }),
        );
      ids.push({ id: c.colId, state });
    }
    const out = new ColumnTotals<T>(ids, cols);
    if (cols.length)
      rows((node, index) => {
        for (const s of cols) s.values[index] = numberOf(s.read(node.data));
      });
    for (const s of cols) ColumnTotals.rescan(s);
    return out;
  }

  /** Works one column out again from its array, in order, as `computeAggregates` does. */
  private static rescan<T>(s: ColumnState<T>): void {
    const v = s.values;
    let sum = 0;
    let n = 0;
    let min = Infinity;
    let max = -Infinity;
    let fractions = 0;
    let abs = 0;
    for (let i = 0; i < v.length; i++) {
      const x = v[i];
      if (x !== x) continue;
      sum += x;
      n++;
      if (x < min) min = x;
      if (x > max) max = x;
      if (!Number.isInteger(x)) fractions++;
      else abs += x < 0 ? -x : x;
    }
    s.sum = sum;
    s.n = n;
    s.min = min;
    s.max = max;
    s.fractions = fractions;
    s.abs = abs;
  }

  /**
   * The new numbers of rows whose values changed: `index` is the row's place among the
   * top-level rows, `counted` whether it is among the counted rows now.
   */
  update(changes: Array<{ node: RowNode<T>; index: number; counted: boolean }>): void {
    for (const s of this.cols) {
      // a column shows its sum (or average) or an extreme: only that one is kept up to date
      const extreme = s.agg === 'min' || s.agg === 'max';
      let dirty = false;
      for (const { node, index, counted } of changes) {
        const old = s.values[index];
        const now = counted ? numberOf(s.read(node.data)) : NaN;
        if (Object.is(old, now) || (old !== old && now !== now)) continue;
        s.values[index] = now;
        const had = old === old;
        const has = now === now;
        s.n += (has ? 1 : 0) - (had ? 1 : 0);
        if (extreme) {
          // a zero's sign depends on which zero the pass met first: worked out again
          if ((had && (old === s.min || old === s.max)) || (has && now === 0)) dirty = true;
          else if (has) {
            if (now < s.min) s.min = now;
            if (now > s.max) s.max = now;
          }
          continue;
        }
        // the sum: by the difference only while every number is whole
        const whole =
          s.fractions === 0 && (!had || Number.isInteger(old)) && (!has || Number.isInteger(now));
        s.fractions +=
          (has && !Number.isInteger(now) ? 1 : 0) - (had && !Number.isInteger(old) ? 1 : 0);
        if (!whole) dirty = true;
        else if (!dirty) {
          const abs = s.abs - (had ? Math.abs(old) : 0) + (has ? Math.abs(now) : 0);
          if (abs >= EXACT || s.abs >= EXACT) dirty = true;
          else {
            if (had) s.sum -= old;
            if (has) s.sum += now;
            s.abs = abs;
          }
        }
      }
      if (!dirty) continue;
      // `abs` is read only once no fraction is left, and then it is worked out here again
      if (!extreme && s.fractions > 0) ColumnTotals.addUp(s);
      else ColumnTotals.rescan(s);
    }
  }

  /** The sum alone, in the order and with the operations of `rescan`. */
  private static addUp<T>(s: ColumnState<T>): void {
    const v = s.values;
    let sum = 0;
    for (let i = 0; i < v.length; i++) {
      const x = v[i];
      if (x === x) sum += x;
    }
    s.sum = sum;
  }

  /**
   * Rows taken out of the list (`drop`, positions ascending, already at NaN through `update`)
   * and rows coming in (`add`, a NaN slot before the item at each position, ascending), as
   * `rebuild` moves a group's rows. A NaN slot is not counted, so no total changes, and the
   * other numbers keep their order: a later pass over the array adds them up as before.
   */
  resize(drop: number[], add: number[]): void {
    for (const s of this.cols) {
      const old = s.values;
      const v = new Float64Array(old.length - drop.length + add.length);
      let w = 0;
      let d = 0;
      let a = 0;
      for (let o = 0; o <= old.length; o++) {
        while (a < add.length && add[a] === o) {
          v[w++] = NaN;
          a++;
        }
        if (o === old.length) break;
        if (d < drop.length && drop[d] === o) {
          d++;
          continue;
        }
        v[w++] = old[o];
      }
      s.values = v;
    }
  }

  /** Writes the totals into `out`, as `computeAggregates` does for `count` counted rows. */
  write(out: Record<string, unknown>, count: number): void {
    let counts: Record<string, { n: number }> | null = null;
    // the counts first, as the full pass writes them
    for (const { id, state } of this.ids) if (!state) out[id] = count;
    for (const { id, state: s } of this.ids) {
      if (!s) continue;
      if (s.agg === 'sum') out[id] = s.sum;
      else if (s.agg === 'min') out[id] = s.n ? s.min : null;
      else if (s.agg === 'max') out[id] = s.n ? s.max : null;
      else {
        out[id] = s.n ? s.sum / s.n : null;
        (counts ??= {})[id] = { n: s.n };
      }
    }
    if (counts) avgCounts.set(out, counts);
  }
}
