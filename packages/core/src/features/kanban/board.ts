// The Kanban board's model, without the DOM: lanes and swimlanes from the options and the
// rows, the cards of each cell, and where a moved row goes in the list of rows.
import type { KanbanKey, KanbanLane, KanbanSwimlane } from './types';

/** A lane or a swimlane as the board draws it. */
export interface Band {
  /** The id, as written to the rows. */
  id: KanbanKey;
  /** The id as text: how rows are matched to it (`keyOf`). */
  key: string;
  /** The header's text. */
  title: string;
  /** The work-in-progress limit (lanes). */
  limit?: number;
  /** Whether `collapsed` was given (applied when the lanes are given, at creation or setOptions). */
  collapsed?: boolean;
}

/** A field's value. */
export const valueOf = (row: unknown, field: string): unknown =>
  row != null && typeof row === 'object' ? (row as Record<string, unknown>)[field] : undefined;

/** Writes a field's value. */
export const writeValue = (row: unknown, field: string, value: unknown): void => {
  if (row != null && typeof row === 'object') (row as Record<string, unknown>)[field] = value;
};

/** How a lane, swimlane or card id is matched: as text; null and undefined are ''. */
export const keyOf = (v: unknown): string => (v == null ? '' : String(v));

/** The bands given in the options, as the board draws them. */
export function givenBands(list: ReadonlyArray<KanbanLane | KanbanSwimlane>): Band[] {
  return list.map((b) => ({
    id: b.id,
    key: keyOf(b.id),
    title: b.title ?? String(b.id),
    limit: (b as KanbanLane).limit,
    collapsed: b.collapsed,
  }));
}

/**
 * The bands named by a field of the rows, in the order they first appear, after the ones in
 * `known` (so a lane does not vanish when its last card leaves). Rows with no value are in none.
 */
export function derivedBands<R>(rows: readonly R[], field: string, known: Band[] = []): Band[] {
  const out = [...known];
  const seen = new Set(known.map((b) => b.key));
  for (const row of rows) {
    const v = valueOf(row, field);
    const key = keyOf(v);
    if (key === '' || seen.has(key)) continue;
    seen.add(key);
    out.push({ id: v as KanbanKey, key, title: String(v) });
  }
  return out;
}

/** The rows sorted by a field of numbers (stable; rows without a number last). */
export function sortByOrder<R>(rows: readonly R[], field: string): R[] {
  const rank = (row: R): number => {
    const v = valueOf(row, field);
    const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
    return Number.isFinite(n) ? n : Infinity;
  };
  return rows
    .map((row, i) => ({ row, i, r: rank(row) }))
    .sort((a, b) => (a.r === b.r ? a.i - b.i : a.r < b.r ? -1 : 1))
    .map((x) => x.row);
}

/**
 * The rows with `row` taken out and put back as the `index`th of the rows that pass `inCell`
 * (after the last of them when `index` is past the end, at the end when there are none).
 */
export function placeRow<R>(
  rows: readonly R[],
  row: R,
  inCell: (r: R) => boolean,
  index: number,
): R[] {
  const rest = rows.filter((r) => r !== row);
  const cell = rest.filter(inCell);
  const at =
    index < cell.length
      ? rest.indexOf(cell[Math.max(0, index)])
      : cell.length
        ? rest.indexOf(cell[cell.length - 1]) + 1
        : rest.length;
  rest.splice(at, 0, row);
  return rest;
}

/**
 * The index among `all` that the `visibleIndex`th place among `visible` (a subset of `all`, in
 * the same order) stands for: before that card, or after the last visible one.
 */
export function fullIndex<R>(
  all: readonly R[],
  visible: readonly R[],
  visibleIndex: number,
): number {
  if (visibleIndex < visible.length) return all.indexOf(visible[Math.max(0, visibleIndex)]);
  return visible.length ? all.indexOf(visible[visible.length - 1]) + 1 : all.length;
}
