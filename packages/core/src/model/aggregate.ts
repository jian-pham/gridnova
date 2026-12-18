/* eslint-disable @typescript-eslint/no-explicit-any */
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

function extreme(values: any[], better: (a: number, b: number) => boolean): number | null {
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
  registry: Record<string, AggregateFn<any>> = aggregates,
  out: Record<string, any> = {},
  context?: () => AggregateContext,
): number {
  let live: T[] | null = null;
  let counts: Record<string, { n: number }> | null = null;
  // built-in aggregates of every column in one pass over the rows: at a million rows each
  // pass costs more in memory reads than in arithmetic
  const fast: Array<{ col: Column<T>; agg: AggregateName; read: (row: T) => any }> = [];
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
  values: any[],
  rows: T[],
  registry: Record<string, AggregateFn<any>> = aggregates,
  context?: AggregateContext,
): any {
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
  registry: Record<string, AggregateFn<any>>,
  current: any,
  before: any,
  after: any,
  count?: { n: number },
): { ok: boolean; value?: any } {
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
      if (a !== null && (current === null || current === undefined || better(a, current))) {
        return { ok: true, value: a };
      }
      // the old extreme went away (or got worse): only a full pass can find the new one
      if (b !== null && b === current) return { ok: false };
      return { ok: true, value: current };
    }
  }
  return { ok: false };
}
