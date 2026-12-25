// `timeline.workingDays` and `timeline.holidays`: the days work is done on. Links and lengths
// are counted in working days by mapping dates onto working time: a day number becomes the
// number of working days before it, so the link rules (`linkMath`) run unchanged on spans in
// working time, and their answers are mapped back to dates.
import type { TimelineOptions } from 'gridnova/internal';
import { dayOf } from './time';
import type { Span } from './time';

/** The working days of a timeline, and the mapping between dates and working time. */
export interface Calendar {
  /** Whether work is done on a day (a day number; its time is ignored). */
  working(day: number): boolean;
  /** A day number in working time: the working days before it, and the time of a working day. */
  toWork(n: number): number;
  /** The day number of a time in working time: a working day, and the time on it. */
  fromWork(w: number): number;
}

/** Every day a working day: dates and working time are the same. */
const EVERY_DAY: Calendar = { working: () => true, toWork: (n) => n, fromWork: (w) => w };

const known = new WeakMap<object, Calendar>();

/** Day number 0, 1970-01-01, was a Thursday. */
const THURSDAY = 4;
const weekday = (day: number) => (((THURSDAY + day) % 7) + 7) % 7;

/** The calendar of a timeline's options, made once per options object. */
export function calendarOf<T>(o: TimelineOptions<T>): Calendar {
  if (!o.workingDays && !o.holidays?.length) return EVERY_DAY;
  let cal = known.get(o);
  if (!cal) known.set(o, (cal = makeCalendar(o.workingDays, o.holidays)));
  return cal;
}

/** Whether the options set working days or holidays. */
export function hasCalendar<T>(o: TimelineOptions<T>): boolean {
  return calendarOf(o) !== EVERY_DAY;
}

function makeCalendar(
  workingDays: readonly number[] | undefined,
  holidays: ReadonlyArray<unknown> | undefined,
): Calendar {
  const week = [0, 1, 2, 3, 4, 5, 6].map((d) => !workingDays || workingDays.includes(d));
  // a week without a working day would never end: every day works instead
  if (!week.some(Boolean)) week.fill(true);
  const perWeek = week.filter(Boolean).length;
  /** Working weekdays among the first `k` days of a week starting on day 0's weekday. */
  const head: number[] = [0];
  for (let k = 0; k < 7; k++) head.push(head[k] + (week[weekday(k)] ? 1 : 0));

  // the holidays that fall on working weekdays, sorted, once each
  const off = new Set<number>();
  for (const h of holidays ?? []) {
    const d = dayOf(h);
    if (d !== null && week[weekday(Math.floor(d))]) off.add(Math.floor(d));
  }
  const offDays = [...off].sort((a, b) => a - b);
  /** The holidays before a day. */
  const offBefore = (day: number) => {
    let lo = 0;
    let hi = offDays.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (offDays[mid] < day) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  const working = (n: number) => {
    const day = Math.floor(n);
    return week[weekday(day)] && !off.has(day);
  };
  /** The working days before a whole day (from any fixed point: only differences count). */
  const before = (day: number) => {
    const weeks = Math.floor(day / 7);
    return weeks * perWeek + head[day - weeks * 7] - offBefore(day);
  };
  const toWork = (n: number) => {
    const day = Math.floor(n);
    return before(day) + (working(day) ? n - day : 0);
  };
  const fromWork = (w: number) => {
    const whole = Math.floor(w);
    // the working day with `whole` working days before it: the first day with whole + 1
    // working days up to and including it
    let lo = Math.floor((whole / perWeek) * 7) - 7;
    let hi = Math.ceil(((whole + 1) / perWeek) * 7) + 7 + offDays.length * 2;
    while (before(lo + 1) > whole) lo -= 7 + offDays.length;
    while (before(hi + 1) <= whole) hi += 7 + offDays.length;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (before(mid + 1) > whole) hi = mid;
      else lo = mid + 1;
    }
    return lo + (w - whole);
  };
  return { working, toWork, fromWork };
}

/** A span in working time. */
export function toWorkSpan(cal: Calendar, s: Span): Span {
  if (cal === EVERY_DAY) return s;
  const start = cal.toWork(s.start);
  return { ...s, start, end: s.milestone ? start : Math.max(start, cal.toWork(s.end)) };
}

/**
 * The end, as a date, of a task in working time: a whole end is the day after the last
 * working day it covers (not the next working day, after a weekend).
 */
export function endFromWork(cal: Calendar, w: number): number {
  return w === Math.floor(w) ? cal.fromWork(w - 1) + 1 : cal.fromWork(w);
}
