// The timeline's time axis: dates as day numbers, the range a column shows, and the scale.
import type { GridCore } from '../../core/GridCore';
import type { Column } from '../../model/ColumnModel';
import type { RowNode, TimelineOptions } from '../../types';
import { getPath, toDate } from '../../utils/value';

const DAY = 864e5;

/**
 * A date as days since 1970-01-01 on the local calendar, the time of day as the fraction.
 * Read through `Date.UTC`, so a day is always one unit, summer time or not.
 */
export function dayNumber(d: Date): number {
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()) / DAY;
}

/** The local date of a day number. */
export function fromDayNumber(n: number): Date {
  const u = new Date(Math.round(n * DAY));
  return new Date(
    u.getUTCFullYear(),
    u.getUTCMonth(),
    u.getUTCDate(),
    u.getUTCHours(),
    u.getUTCMinutes(),
  );
}

/** The day number of a cell's value, or null when it is no date. */
export function dayOf(value: unknown): number | null {
  const d = toDate(value);
  return d ? dayNumber(d) : null;
}

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * A day number written back in the form `like` was read: a `Date`, a timestamp, or text
 * (`'2026-03-01'`, with the time when `like` had one).
 */
export function writeLike(like: unknown, n: number): unknown {
  const d = fromDayNumber(n);
  if (like instanceof Date) return d;
  if (typeof like === 'number') return d.getTime();
  const day = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  if (typeof like === 'string' && /^\d{4}-\d{1,2}-\d{1,2}$/.test(like.trim())) return day;
  return `${day}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * Where a row's bar is, in day numbers: from `start` up to `end`. An end without a time
 * covers its whole day (a task from the 1st to the 3rd takes three days).
 */
export interface Span {
  start: number;
  end: number;
  /** A row without an end: a diamond at `start`. */
  milestone: boolean;
  /** Worked out from the children (a tree parent without dates): drawn as a summary. */
  summary: boolean;
}

/** Reads a row's field: its value now, or the one it is about to get (auto-scheduling). */
export type ReadField<T> = (node: RowNode<T>, field: string) => unknown;

/** The span of a row: its own dates, else the span of its children (tree data). */
export function spanOf<T>(
  o: TimelineOptions<T>,
  node: RowNode<T>,
  read: ReadField<T> = (n, field) => getPath(n.data, field),
): Span | null {
  if (node.group || node.total) return null;
  const start = dayOf(read(node, o.start));
  if (start !== null) {
    const stored = o.end ? dayOf(read(node, o.end)) : null;
    if (stored === null) return { start, end: start, milestone: true, summary: false };
    const end = stored === Math.floor(stored) ? stored + 1 : stored;
    return { start, end: Math.max(start, end), milestone: false, summary: false };
  }
  let lo = Infinity;
  let hi = -Infinity;
  for (const child of node.children ?? []) {
    const s = spanOf(o, child, read);
    if (!s) continue;
    lo = Math.min(lo, s.start);
    hi = Math.max(hi, s.end);
  }
  return lo <= hi ? { start: lo, end: hi, milestone: false, summary: true } : null;
}

/** The days a column's axis shows: `from` at its left edge, `to` at its right edge. */
export interface Range {
  from: number;
  to: number;
}

const ranges = new WeakMap<Column<unknown>, { version: number; range: Range }>();

/**
 * The range of a timeline column: `from` and `to` of its options, else from a day before the
 * earliest start to a day after the latest end of the rows, whole days. Worked out again
 * when the rows change.
 */
export function rangeOf<T>(g: GridCore<T>, col: Column<T>): Range {
  const o = col.def.timeline;
  const version = g.rows.dataVersion;
  const key = col as Column<unknown>;
  const known = ranges.get(key);
  if (known && known.version === version) return known.range;
  let from = o?.from !== undefined ? dayOf(o.from) : null;
  let to = o?.to !== undefined ? dayOf(o.to) : null;
  if (o && (from === null || to === null)) {
    let lo = Infinity;
    let hi = -Infinity;
    for (const node of g.rows.allNodes()) {
      const s = spanOf(o, node);
      if (!s) continue;
      lo = Math.min(lo, s.start);
      hi = Math.max(hi, s.end);
    }
    if (lo > hi) lo = hi = dayNumber(new Date());
    from ??= Math.floor(lo) - 1;
    to ??= Math.ceil(hi) + 1;
  }
  from = Math.floor(from ?? dayNumber(new Date()));
  to = Math.ceil(to ?? from + 30);
  if (to <= from) to = from + 1;
  const range = { from, to };
  ranges.set(key, { version, range });
  return range;
}

/** Pixels a day gets in a column of this width. */
export function dayWidth(range: Range, width: number): number {
  return width / (range.to - range.from);
}

/** One mark of a scale: a cell from `start` to `end` (day numbers) and its text. */
export interface Tick {
  start: number;
  end: number;
  text: string;
}

export type ScaleUnit = 'year' | 'month' | 'week' | 'day';

/** The lower and upper scales for the room a day gets. */
export function scalesFor(unit: TimelineOptions['scale'], perDay: number): [ScaleUnit, ScaleUnit] {
  const lower = unit ?? (perDay >= 18 ? 'day' : perDay >= 4 ? 'week' : 'month');
  return [lower, lower === 'month' ? 'year' : 'month'];
}

/** The start of the unit that holds a day, as a day number. */
function unitStart(unit: ScaleUnit, n: number): number {
  const d = fromDayNumber(Math.floor(n));
  if (unit === 'year') return dayNumber(new Date(d.getFullYear(), 0, 1));
  if (unit === 'month') return dayNumber(new Date(d.getFullYear(), d.getMonth(), 1));
  if (unit === 'week') return Math.floor(n) - ((d.getDay() + 6) % 7); // weeks start on Monday
  return Math.floor(n);
}

function nextStart(unit: ScaleUnit, n: number): number {
  const d = fromDayNumber(n);
  if (unit === 'year') return dayNumber(new Date(d.getFullYear() + 1, 0, 1));
  if (unit === 'month') return dayNumber(new Date(d.getFullYear(), d.getMonth() + 1, 1));
  return n + (unit === 'week' ? 7 : 1);
}

/** The marks of one scale over a range, in the grid's language. */
export function ticks(unit: ScaleUnit, range: Range, locale: string | undefined): Tick[] {
  const fmt = new Intl.DateTimeFormat(
    locale,
    unit === 'year'
      ? { year: 'numeric' }
      : unit === 'month'
        ? { month: 'short', year: 'numeric' }
        : { day: 'numeric' },
  );
  const out: Tick[] = [];
  for (let n = unitStart(unit, range.from); n < range.to; n = nextStart(unit, n))
    out.push({ start: n, end: nextStart(unit, n), text: fmt.format(fromDayNumber(n)) });
  return out;
}

/** A date for people: the day, and the time when it has one. */
export function dateText(n: number, locale: string | undefined): string {
  const timed = n !== Math.floor(n);
  return new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    ...(timed ? { timeStyle: 'short' } : {}),
  }).format(fromDayNumber(n));
}
