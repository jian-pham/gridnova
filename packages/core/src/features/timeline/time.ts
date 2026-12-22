// The timeline's time axis: dates as day numbers, the range a column shows, and the scale.
import type { GridCore } from '../../core/GridCore';
import type { Column } from '../../model/ColumnModel';
import type { TimelineOptions } from '../../types';
import { dayNumber, fromDayNumber, spanRange, type Range } from '../../utils/days';

export {
  dateText,
  dayNumber,
  dayOf,
  fromDayNumber,
  lastDay,
  spanOf,
  spanText,
  type Range,
  type ReadField,
  type Span,
} from '../../utils/days';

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
  const range = spanRange(o, g.rows.allNodes());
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
