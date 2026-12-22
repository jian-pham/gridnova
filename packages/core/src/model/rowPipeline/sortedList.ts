// Lists kept sorted between pushes: taking changed rows out and putting them back by binary
// search, without sorting every row again.
import type { RowNode } from '../../types';
import { compareNodes, type SortMode, type Sorter } from '../sort';

/**
 * `list` without the items at `drop` (positions, ascending) and with each `add` value put in
 * before the item at its `at` (positions into `list`, ascending; equal ones in order). Built
 * from slices: one copy of the list, where a splice per row would move it each time.
 */
export function rebuild<V>(list: V[], drop: number[], add: Array<{ at: number; value: V }>): V[] {
  const parts: V[][] = [];
  let from = 0;
  let d = 0;
  let a = 0;
  while (d < drop.length || a < add.length) {
    const nextDrop = d < drop.length ? drop[d] : Infinity;
    const nextAdd = a < add.length ? add[a].at : Infinity;
    if (nextAdd <= nextDrop) {
      parts.push(list.slice(from, nextAdd), [add[a++].value]);
      from = nextAdd;
    } else {
      parts.push(list.slice(from, nextDrop));
      from = nextDrop + 1;
      d++;
    }
  }
  parts.push(list.slice(from));
  return ([] as V[]).concat(...parts);
}

/** The first index in an ascending list not below `value`. */
export function lowerBound(list: number[], value: number): number {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (list[mid] < value) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * Where row `c` sits in a sorted list, found by binary search on the values each row had
 * before the change (`old`), as the last sort ordered them; -1 when it is not there.
 */
export function findSorted<T>(
  data: RowNode<T>[],
  sorters: Sorter<T>[],
  modes: SortMode[],
  c: RowNode<T>,
  old: (n: RowNode<T>) => T,
): number {
  const oc = old(c);
  let lo = 0;
  let hi = data.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    const x = data[mid];
    if (compareNodes(sorters, modes, x, old(x), c, oc) < 0) lo = mid + 1;
    else hi = mid;
  }
  let pos = data.indexOf(c, lo);
  if (pos < 0 && lo > 0) pos = data.lastIndexOf(c, lo - 1);
  return pos;
}

/**
 * Where rows go back into a sorted list (`data`, each row's index in `roots` in `dataIdx`)
 * from which the rows at the positions `out` were taken: by binary search on their new
 * values among the rows that stay, ties by place in `roots` (`r`) as the stable full sort
 * breaks them. Sorts `back`; the result is in the order `rebuild` takes.
 */
export function placeSorted<T>(
  data: RowNode<T>[],
  dataIdx: number[],
  out: Set<number>,
  back: RowNode<T>[],
  r: (c: RowNode<T>) => number,
  sorters: Sorter<T>[],
  modes: SortMode[],
): Array<{ at: number; value: RowNode<T>; r: number }> {
  back.sort((a, b) => compareNodes(sorters, modes, a, a.data, b, b.data) || r(a) - r(b));
  return back.map((c) => {
    const rc = r(c);
    let lo = 0;
    let hi = data.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      // a row taken out reads as the nearest row before it that stays (none: not below)
      let at = mid;
      while (at >= 0 && out.has(at)) at--;
      const x = data[at];
      const below =
        at >= 0 && (compareNodes(sorters, modes, x, x.data, c, c.data) || dataIdx[at] - rc) < 0;
      if (below) lo = mid + 1;
      else hi = mid;
    }
    return { at: lo, value: c, r: rc };
  });
}
