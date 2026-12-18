/* eslint-disable @typescript-eslint/no-explicit-any */
import type { ColumnType, RowNode } from '../types';
import type { Column } from './ColumnModel';
import { isBlank, textCollator, toDate, toNumber } from '../utils/value';

export interface Sorter<T> {
  col: Column<T>;
  /** 1 ascending, -1 descending. */
  dir: number;
}

/** Sort keys for one column: numbers (direction applied, Infinity = blank) or the raw values for a custom comparator. */
type Keys<T> =
  | { dir: number; keys: Float64Array }
  | { dir: number; values: any[]; compare: NonNullable<Column<T>['def']['comparator']> };

/**
 * Sorts nodes by one or more columns. Stable; blanks stay last in both directions.
 *
 * Each value is read and converted once, up front: text is ranked with one shared
 * collator, dates become timestamps. Without custom comparators the keys are then turned
 * into dense ranks and the rows ordered by counting sorts, one per column from the last
 * (a stable radix sort): no comparison callback at all, which matters at a million rows.
 */
export function sortNodes<T>(list: RowNode<T>[], sorters: Sorter<T>[]): RowNode<T>[] {
  if (!sorters.length || list.length < 2) return list;
  const n = list.length;
  const columns: Keys<T>[] = sorters.map(({ col, dir }) => {
    const values = new Array(n);
    const read = col.read;
    const id = col.colId;
    for (let i = 0; i < n; i++) {
      // col.valueOf, inlined: parents of a tree show their totals
      const node = list[i];
      const agg = node.aggregates;
      values[i] = agg && id in agg ? agg[id] : read(node.data);
    }
    const compare = col.def.comparator;
    if (compare) return { dir, values, compare };
    // fold the direction and "blanks last" into the key, so comparing is one subtraction
    const keys = toKeys(values, col.type);
    for (let i = 0; i < n; i++) keys[i] = keys[i] !== keys[i] ? Infinity : keys[i] * dir;
    return { dir, keys };
  });

  if (columns.every((c) => 'keys' in c)) {
    let order: Uint32Array = new Uint32Array(n);
    for (let i = 0; i < n; i++) order[i] = i;
    for (let c = columns.length - 1; c >= 0; c--) {
      const { ranks, count } = denseRanks((columns[c] as { keys: Float64Array }).keys);
      order = countingSort(order, ranks, count);
    }
    const out = new Array<RowNode<T>>(n);
    for (let i = 0; i < n; i++) out[i] = list[order[i]];
    return out;
  }

  // a custom comparator: compare row pairs, keys first where a column has them
  const order = new Array<number>(n);
  for (let i = 0; i < n; i++) order[i] = i;
  order.sort((x, y) => {
    for (const c of columns) {
      if ('compare' in c) {
        const r = c.compare(c.values[x], c.values[y], list[x].data, list[y].data);
        if (r) return r * c.dir;
      } else {
        // Infinity - Infinity is NaN, which falls through: blanks stay last
        const d = c.keys[x] - c.keys[y];
        if (d) return d;
      }
    }
    return x - y;
  });
  const out = new Array<RowNode<T>>(n);
  for (let i = 0; i < n; i++) out[i] = list[order[i]];
  return out;
}

/**
 * Ranks of the keys: equal keys share a rank, smaller keys get smaller ranks (Infinity, the
 * blanks, the last). Sorting a copy of the keys natively and binary-searching each key is
 * far cheaper at a million rows than a Map of every distinct value.
 */
export function denseRanks(keys: Float64Array): { ranks: Uint32Array; count: number } {
  const n = keys.length;
  const stepped = steppedRanks(keys);
  if (stepped) return stepped;
  const sorted = keys.slice().sort();
  const uniq = new Float64Array(n);
  let u = 0;
  for (let i = 0; i < n; i++) if (i === 0 || sorted[i] !== sorted[i - 1]) uniq[u++] = sorted[i];
  const ranks = new Uint32Array(n);
  // many columns repeat values next to each other: try the last answer first
  let lastKey = NaN;
  let lastRank = 0;
  for (let i = 0; i < n; i++) {
    const k = keys[i];
    if (k === lastKey) {
      ranks[i] = lastRank;
      continue;
    }
    let lo = 0;
    let hi = u - 1;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (uniq[mid] < k) lo = mid + 1;
      else hi = mid;
    }
    ranks[i] = lastRank = lo;
    lastKey = k;
  }
  return { ranks, count: u };
}

/**
 * Ranks without sorting when the keys are on a grid of a common step (whole numbers, text
 * ranks, dates at midnight) and the range is small: rank = (key - min) / step. Not dense,
 * but ordered and below `count`, which is all the counting sort needs. Null otherwise.
 */
function steppedRanks(keys: Float64Array): { ranks: Uint32Array; count: number } | null {
  const n = keys.length;
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < n; i++) {
    const k = keys[i];
    if (k === Infinity) continue;
    if (k < min) min = k;
    if (k > max) max = k;
  }
  const limit = Math.max(1 << 16, n * 2);
  if (min === Infinity) return { ranks: new Uint32Array(n), count: 1 }; // all blank
  if (!Number.isSafeInteger(min) || !Number.isSafeInteger(max)) return null;
  // greatest common divisor of the distances from the smallest key
  let step = 0;
  for (let i = 0; i < n; i++) {
    const k = keys[i];
    if (k === Infinity) continue;
    let a = k - min;
    // every key is checked: a fraction after a step of 1 was found still rules this out
    if (a !== Math.floor(a)) return null;
    if (step === 1) continue;
    let b = step;
    while (b) [a, b] = [b, a % b];
    step = a;
  }
  if (step === 0) step = 1;
  const span = (max - min) / step;
  if (span + 2 > limit) return null;
  const blank = span + 1;
  const ranks = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    const k = keys[i];
    ranks[i] = k === Infinity ? blank : (k - min) / step;
  }
  return { ranks, count: blank + 1 };
}

/** Stable counting sort of `order` (row indexes) by `ranks[index]`, ranks below `count`. */
function countingSort(order: Uint32Array, ranks: Uint32Array, count: number): Uint32Array {
  const starts = new Uint32Array(count + 1);
  for (let i = 0; i < order.length; i++) starts[ranks[order[i]] + 1]++;
  for (let r = 1; r <= count; r++) starts[r] += starts[r - 1];
  const out = new Uint32Array(order.length);
  for (let i = 0; i < order.length; i++) {
    const idx = order[i];
    out[starts[ranks[idx]]++] = idx;
  }
  return out;
}

/** Turns values into numeric keys with the same order as `compareValues`. NaN marks a blank. */
function toKeys(values: any[], type: ColumnType | undefined): Float64Array {
  const n = values.length;
  const keys = new Float64Array(n);
  if (type === 'number' || type === 'date' || type === 'boolean') {
    const parsed = new Map<string, number>(); // dates often repeat as strings
    for (let i = 0; i < n; i++) {
      const v = values[i];
      if (isBlank(v)) keys[i] = NaN;
      else if (type === 'number') keys[i] = toNumber(v) ?? 0;
      else if (type === 'boolean') keys[i] = v ? 1 : 0;
      else if (typeof v === 'string') {
        let t = parsed.get(v);
        if (t === undefined) parsed.set(v, (t = toDate(v)?.getTime() ?? 0));
        keys[i] = t;
      } else keys[i] = toDate(v)?.getTime() ?? 0;
    }
    return keys;
  }

  // text and select: numbers compare as numbers; anything else is ranked by the collator
  const numbers = values.every((v) => isBlank(v) || typeof v === 'number');
  if (numbers) {
    for (let i = 0; i < n; i++) keys[i] = isBlank(values[i]) ? NaN : values[i];
    return keys;
  }
  // one Map lookup per row: each distinct text gets an id on first sight, ids get ranks after
  const ids = new Map<string, number>();
  const texts: string[] = [];
  const idOf = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const v = values[i];
    if (isBlank(v)) {
      idOf[i] = -1;
      continue;
    }
    const t = typeof v === 'string' ? v : String(v);
    let id = ids.get(t);
    if (id === undefined) {
      id = texts.length;
      ids.set(t, id);
      texts.push(t);
    }
    idOf[i] = id;
  }
  const byText = texts.map((_, i) => i).sort((a, b) => textCollator.compare(texts[a], texts[b]));
  const rankOf = new Float64Array(texts.length);
  let rank = 0;
  for (let i = 0; i < byText.length; i++) {
    // values the collator calls equal ("a" / "A") share a rank, so the sort stays stable
    if (i > 0 && textCollator.compare(texts[byText[i - 1]], texts[byText[i]]) !== 0) rank++;
    rankOf[byText[i]] = rank;
  }
  for (let i = 0; i < n; i++) keys[i] = idOf[i] < 0 ? NaN : rankOf[idOf[i]];
  return keys;
}
