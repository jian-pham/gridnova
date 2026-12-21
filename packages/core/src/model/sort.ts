import type { ColumnType, RowNode } from '../types';
import type { Column } from './ColumnModel';
import { isBlank, textCollator, toDate, toNumber } from '../utils/value';
import { plainValue } from '../utils/richText';

export interface Sorter<T> {
  col: Column<T>;
  /** 1 ascending, -1 descending. */
  dir: number;
}

/** Sort keys for one column: numbers (direction applied, Infinity = blank) or the raw values for a custom comparator. */
type Keys<T> =
  | { dir: number; keys: Float64Array }
  | { dir: number; values: unknown[]; compare: NonNullable<Column<T>['def']['comparator']> };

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
  const { order } = sortOrder(list, sorters);
  const n = list.length;
  const out = new Array<RowNode<T>>(n);
  for (let i = 0; i < n; i++) out[i] = list[order[i]];
  return out;
}

/**
 * How a sorted column compared its values in the last full sort: `typed` (number, date,
 * boolean keys), `numbers` (a text column holding only numbers), `text` (ranked by the
 * collator) or `compare` (a custom comparator). A text column's mode depends on all its
 * values, so moving one row (`compareNodes`) needs to know it.
 */
export type SortMode = 'typed' | 'numbers' | 'text' | 'compare';

/** `sortNodes` as positions into `list`, in sorted order, with the mode of each column. */
export function sortOrder<T>(
  list: RowNode<T>[],
  sorters: Sorter<T>[],
): { order: Uint32Array; modes: SortMode[] } {
  const n = list.length;
  const modes: SortMode[] = [];
  const columns: Keys<T>[] = sorters.map(({ col, dir }) => {
    const values = new Array<unknown>(n);
    const read = col.read;
    const id = col.colId;
    for (let i = 0; i < n; i++) {
      // col.valueOf, inlined: parents of a tree show their totals
      const node = list[i];
      const agg = node.aggregates;
      values[i] = agg && id in agg ? agg[id] : read(node.data);
    }
    const compare = col.def.comparator;
    if (compare) {
      modes.push('compare');
      return { dir, values, compare };
    }
    // fold the direction and "blanks last" into the key, so comparing is one subtraction
    const { keys, mode } = toKeys(values, col.type);
    modes.push(mode);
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
    return { order, modes };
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
  return { order: Uint32Array.from(order), modes };
}

/** The value a sort reads from a row: tree parents show their totals. */
function sortValue<T>(col: Column<T>, node: RowNode<T>, data: T): unknown {
  const agg = node.aggregates;
  return agg && col.colId in agg ? agg[col.colId] : col.read(data);
}

/** True when a value keeps a text column compared as numbers (`numbers` mode). */
export function numberLike(v: unknown): boolean {
  return isBlank(v) || typeof v === 'number';
}

/**
 * Compares two rows the way `sortOrder` ordered them, given the modes it found, without
 * the final tie-break on the position in the list: negative when `a` sorts first, 0 for a
 * tie. `dataA` / `dataB` are the rows' values (a copy taken before a change, to find where
 * a row was). The same keys as the full sort, so a row put back by binary search lands
 * exactly where a full sort would put it.
 */
export function compareNodes<T>(
  sorters: Sorter<T>[],
  modes: SortMode[],
  a: RowNode<T>,
  dataA: T,
  b: RowNode<T>,
  dataB: T,
): number {
  for (let s = 0; s < sorters.length; s++) {
    const { col, dir } = sorters[s];
    const mode = modes[s];
    const va = sortValue(col, a, dataA);
    const vb = sortValue(col, b, dataB);
    if (mode === 'compare') {
      const r = col.def.comparator!(va, vb, dataA, dataB);
      if (r) return r * dir;
      continue;
    }
    if (mode === 'text') {
      const ba = isBlank(va);
      const bb = isBlank(vb);
      if (ba || bb) {
        if (ba && bb) continue;
        return ba ? 1 : -1; // blanks last in both directions
      }
      const r = textCollator.compare(
        typeof va === 'string' ? va : String(plainValue(va)),
        typeof vb === 'string' ? vb : String(plainValue(vb)),
      );
      if (r) return r * dir;
      continue;
    }
    // in `numbers` mode the column holds numbers and blanks only
    let ka = mode === 'numbers' ? (isBlank(va) ? NaN : (va as number)) : typedKey(va, col.type);
    let kb = mode === 'numbers' ? (isBlank(vb) ? NaN : (vb as number)) : typedKey(vb, col.type);
    ka = ka !== ka ? Infinity : ka * dir;
    kb = kb !== kb ? Infinity : kb * dir;
    // Infinity - Infinity is NaN: two blanks tie
    const d = ka - kb;
    if (d) return d;
  }
  return 0;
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

/** The key of one value of a number, date or boolean column. NaN marks a blank. */
function typedKey(v: unknown, type: ColumnType | undefined, parsed?: Map<string, number>): number {
  if (isBlank(v)) return NaN;
  if (type === 'number') return toNumber(v) ?? 0;
  if (type === 'boolean') return v ? 1 : 0;
  if (typeof v !== 'string') return toDate(v)?.getTime() ?? 0;
  let t = parsed?.get(v);
  if (t === undefined) {
    t = toDate(v)?.getTime() ?? 0;
    parsed?.set(v, t);
  }
  return t;
}

/** Turns values into numeric keys with the same order as `compareValues`. NaN marks a blank. */
function toKeys(
  values: unknown[],
  type: ColumnType | undefined,
): { keys: Float64Array; mode: SortMode } {
  const n = values.length;
  const keys = new Float64Array(n);
  if (type === 'number' || type === 'date' || type === 'boolean') {
    const parsed = new Map<string, number>(); // dates often repeat as strings
    for (let i = 0; i < n; i++) keys[i] = typedKey(values[i], type, parsed);
    return { keys, mode: 'typed' };
  }

  // text and select: numbers compare as numbers; anything else is ranked by the collator
  if (values.every(numberLike)) {
    for (let i = 0; i < n; i++) keys[i] = isBlank(values[i]) ? NaN : (values[i] as number);

    return { keys, mode: 'numbers' };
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
    const t = typeof v === 'string' ? v : String(plainValue(v));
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
  return { keys, mode: 'text' };
}
