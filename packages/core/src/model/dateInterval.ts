import type { DateInterval } from '../types';
import { toDate } from '../utils/value';
import { Column } from './ColumnModel';

/**
 * Date intervals a group or pivot field can take: `'orderDate:month'` groups the dates of
 * `orderDate` by month. The first five cut the timeline (a month of one year is not the same
 * month of another year); the last three are parts of a date that repeat every year or week.
 */
export const DATE_INTERVALS: readonly DateInterval[] = [
  'year',
  'quarter',
  'month',
  'week',
  'day',
  'quarterOfYear',
  'monthOfYear',
  'dayOfWeek',
];

const INTERVALS = new Set<string>(DATE_INTERVALS);

/** Texts and locale the labels of an interval column are made with. */
export interface IntervalContext {
  locale?: string;
  /** "Order date (month)" */
  header(column: string, interval: DateInterval): string;
  /** "Q1 2026" for a quarter, "Q1" for a quarter of the year */
  quarter(quarter: number, year?: number): string;
  /** "W5 2026" */
  week(week: number, year: number): string;
}

export const DEFAULT_INTERVAL_CONTEXT: IntervalContext = {
  header: (column, interval) => `${column} (${interval})`,
  quarter: (q, y) => (y === undefined ? `Q${q}` : `Q${q} ${y}`),
  week: (w, y) => `W${w} ${y}`,
};

/** Splits `'orderDate:month'` into its field and interval; null for any other name. */
export function parseIntervalName(name: string): { base: string; interval: DateInterval } | null {
  const at = name.lastIndexOf(':');
  if (at <= 0) return null;
  const interval = name.slice(at + 1);
  return INTERVALS.has(interval)
    ? { base: name.slice(0, at), interval: interval as DateInterval }
    : null;
}

/**
 * True for a field whose keys are dates (`'orderDate:month'`): the intervals that cut the
 * timeline. Parts of a date (`monthOfYear`, …) are numbers, and other names are not intervals.
 */
export function isDateIntervalName(name: string): boolean {
  const parsed = parseIntervalName(name);
  return (
    !!parsed &&
    parsed.interval !== 'quarterOfYear' &&
    parsed.interval !== 'monthOfYear' &&
    parsed.interval !== 'dayOfWeek'
  );
}

/** Monday of the ISO week of `d`, and that week's number and year (the year of its Thursday). */
export function isoWeek(d: Date): { monday: Date; week: number; year: number } {
  const monday = new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7));
  const thursday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 3);
  const year = thursday.getFullYear();
  const jan4 = new Date(year, 0, 4);
  const firstMonday = new Date(year, 0, 4 - ((jan4.getDay() + 6) % 7));
  // whole days between local midnights: round away the daylight-saving hour
  const days = Math.round((monday.getTime() - firstMonday.getTime()) / 86_400_000);
  return { monday, week: 1 + Math.floor(days / 7), year };
}

/**
 * The key a date falls in: the first day of its year, quarter, month, ISO week or day (a
 * `Date`), or the number of its quarter (1–4), month (1–12) or weekday (1 Monday – 7 Sunday).
 */
export function intervalKey(value: unknown, interval: DateInterval): Date | number | null {
  const d = toDate(value);
  if (!d) return null;
  const y = d.getFullYear();
  const m = d.getMonth();
  switch (interval) {
    case 'year':
      return new Date(y, 0, 1);
    case 'quarter':
      return new Date(y, m - (m % 3), 1);
    case 'month':
      return new Date(y, m, 1);
    case 'week':
      return isoWeek(d).monday;
    case 'day':
      return new Date(y, m, d.getDate());
    case 'quarterOfYear':
      return Math.floor(m / 3) + 1;
    case 'monthOfYear':
      return m + 1;
    case 'dayOfWeek':
      return ((d.getDay() + 6) % 7) + 1;
  }
}

const formats = new Map<string, Intl.DateTimeFormat>();
function dateFormat(locale: string | undefined, opts: Intl.DateTimeFormatOptions) {
  const key = `${locale}|${JSON.stringify(opts)}`;
  let f = formats.get(key);
  if (!f) formats.set(key, (f = new Intl.DateTimeFormat(locale, opts)));
  return f;
}

/** The label of an interval key: "2026", "Q1 2026", "Jan 2026", "W5 2026", "Monday", … */
export function intervalLabel(key: unknown, interval: DateInterval, ctx: IntervalContext): string {
  if (key == null || key === '') return '';
  const { locale } = ctx;
  if (typeof key === 'number') {
    switch (interval) {
      case 'quarterOfYear':
        return ctx.quarter(key);
      case 'monthOfYear':
        return dateFormat(locale, { month: 'long' }).format(new Date(2000, key - 1, 1));
      case 'dayOfWeek':
        // 3 January 2000 was a Monday
        return dateFormat(locale, { weekday: 'long' }).format(new Date(2000, 0, 2 + key));
    }
  }
  const d = toDate(key);
  if (!d) return String(key);
  switch (interval) {
    case 'year':
      return String(d.getFullYear());
    case 'quarter':
      return ctx.quarter(Math.floor(d.getMonth() / 3) + 1, d.getFullYear());
    case 'month':
      return dateFormat(locale, { year: 'numeric', month: 'short' }).format(d);
    case 'week': {
      const w = isoWeek(d);
      return ctx.week(w.week, w.year);
    }
    default:
      return dateFormat(locale, {}).format(d);
  }
}

/**
 * A column that reads the interval key of `base`'s dates, for grouping and pivots. Not one of
 * the grid's columns: it lives only where a group or pivot field names it.
 */
export function intervalColumn<T>(
  base: Column<T>,
  name: string,
  interval: DateInterval,
  ctx: () => IntervalContext,
): Column<T> {
  const parts =
    interval === 'quarterOfYear' || interval === 'monthOfYear' || interval === 'dayOfWeek';
  const col = new Column<T>(
    {
      colId: name,
      header: ctx().header(base.header, interval),
      type: parts ? 'number' : 'date',
      width: base.width,
      editable: false,
      valueGetter: (row) => intervalKey(base.read(row), interval),
      formatter: (value) => intervalLabel(value, interval, ctx()),
    },
    name,
    [],
  );
  col.model = base.model;
  return col;
}
