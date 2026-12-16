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
 * collator, dates become timestamps. The sort itself then only compares numbers,
 * which keeps 100k rows well under a frame budget per column instead of seconds.
 */
export function sortNodes<T>(list: RowNode<T>[], sorters: Sorter<T>[]): RowNode<T>[] {
  if (!sorters.length || list.length < 2) return list;
  const n = list.length;
  const columns: Keys<T>[] = sorters.map(({ col, dir }) => {
    const values = new Array(n);
    for (let i = 0; i < n; i++) values[i] = col.valueOf(list[i]);
    const compare = col.def.comparator;
    if (compare) return { dir, values, compare };
    // fold the direction and "blanks last" into the key, so comparing is one subtraction
    const keys = toKeys(values, col.type);
    for (let i = 0; i < n; i++) keys[i] = keys[i] !== keys[i] ? Infinity : keys[i] * dir;
    return { dir, keys };
  });

  const order = new Array<number>(n);
  for (let i = 0; i < n; i++) order[i] = i;
  const only = columns.length === 1 ? columns[0] : null;
  if (only && 'keys' in only) {
    const k = only.keys;
    // Infinity - Infinity is NaN, which falls through to the index: stable, blanks last
    order.sort((x, y) => k[x] - k[y] || x - y);
  } else {
    order.sort((x, y) => {
      for (const c of columns) {
        if ('compare' in c) {
          const r = c.compare(c.values[x], c.values[y], list[x].data, list[y].data);
          if (r) return r * c.dir;
        } else {
          const d = c.keys[x] - c.keys[y];
          if (d) return d;
        }
      }
      return x - y;
    });
  }
  const out = new Array<RowNode<T>>(n);
  for (let i = 0; i < n; i++) out[i] = list[order[i]];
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
  const ranks = new Map<string, number>();
  for (const v of values) if (!isBlank(v)) ranks.set(String(v), 0);
  const unique = [...ranks.keys()].sort(textCollator.compare);
  let rank = 0;
  for (let i = 0; i < unique.length; i++) {
    // values the collator calls equal ("a" / "A") share a rank, so the sort stays stable
    if (i > 0 && textCollator.compare(unique[i - 1], unique[i]) !== 0) rank++;
    ranks.set(unique[i], rank);
  }
  for (let i = 0; i < n; i++) keys[i] = isBlank(values[i]) ? NaN : ranks.get(String(values[i]))!;
  return keys;
}
