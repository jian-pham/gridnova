// The scheduler's time axis: the range a column shows, the scales of its header, the snap
// step, and dates written back in the form they were read. Times are day numbers
// (`utils/days.ts`): days since 1970-01-01 on the local calendar, the time as the fraction.
import type { SchedulerOptions, SchedulerWorkingHours } from '../../types';
import { dayNumber, dayOf, fromDayNumber, writeLike, type Range } from '../../utils/days';
import type { EventSpan } from '../../utils/schedule';

export type { Range };

/** A unit of the header's scales. */
export type SchedulerUnit = 'year' | 'month' | 'week' | 'day' | 'hour';

/** Pixels a day gets from which the lower scale shows hours (20 an hour). */
const HOURS_FROM = 480;

/**
 * The range of a scheduler: `from` and `to` of its options, else from the start of the day
 * before the first event to the end of the day after the last one.
 */
export function rangeFrom(o: SchedulerOptions, spans: Iterable<EventSpan>): Range {
  let from = o.from !== undefined ? dayOf(o.from) : null;
  let to = o.to !== undefined ? dayOf(o.to) : null;
  if (from === null || to === null) {
    let lo = Infinity;
    let hi = -Infinity;
    for (const s of spans) {
      lo = Math.min(lo, s.start);
      hi = Math.max(hi, s.end);
    }
    if (lo > hi) lo = hi = Math.floor(dayNumber(new Date()));
    from ??= Math.floor(lo) - 1;
    to ??= Math.ceil(hi) + 1;
  }
  if (to <= from) to = from + 1;
  return { from, to };
}

/** The lower and upper scales for a unit, or for the room a day gets. */
export function scalesOf(
  unit: SchedulerOptions['scale'],
  perDay: number,
): [SchedulerUnit, SchedulerUnit] {
  const lower: SchedulerUnit =
    unit ?? (perDay >= HOURS_FROM ? 'hour' : perDay >= 18 ? 'day' : perDay >= 4 ? 'week' : 'month');
  const upper: SchedulerUnit = lower === 'hour' ? 'day' : lower === 'month' ? 'year' : 'month';
  return [lower, upper];
}

/**
 * The step drags, keys and the menu use, in days: the column's `snap` (minutes), else 15
 * minutes on an hour scale and a day on the others.
 */
export function snapOf(o: SchedulerOptions, lower: SchedulerUnit): number {
  const minutes = o.snap && o.snap > 0 ? o.snap : lower === 'hour' ? 15 : 1440;
  return minutes / 1440;
}

/** A time rounded to the nearest step (or down, or up), kept to whole minutes. */
export function snapTo(n: number, step: number, how: 'round' | 'floor' | 'ceil' = 'round'): number {
  const k = Math[how](n / step - (how === 'round' ? 0 : how === 'floor' ? -1e-9 : 1e-9));
  return Math.round(k * step * 1440) / 1440;
}

/** One mark of a scale: from `start` to `end` (day numbers), and its text. */
export interface Tick {
  start: number;
  end: number;
  text: string;
}

/** Hours between two marks of an hour scale: the fewest that leave each 36 pixels. */
export function hourStep(perDay: number): number {
  const perHour = perDay / 24;
  return [1, 2, 3, 4, 6, 12].find((h) => h * perHour >= 36) ?? 24;
}

function unitStart(unit: SchedulerUnit, n: number, step: number): number {
  const d = fromDayNumber(Math.floor(n));
  if (unit === 'year') return dayNumber(new Date(d.getFullYear(), 0, 1));
  if (unit === 'month') return dayNumber(new Date(d.getFullYear(), d.getMonth(), 1));
  if (unit === 'week') return Math.floor(n) - ((d.getDay() + 6) % 7); // weeks start on Monday
  if (unit === 'hour')
    return Math.floor(n) + (Math.floor(((n % 1) * 24 + 1e-9) / step) * step) / 24;
  return Math.floor(n);
}

function nextStart(unit: SchedulerUnit, n: number, step: number): number {
  const d = fromDayNumber(n);
  if (unit === 'year') return dayNumber(new Date(d.getFullYear() + 1, 0, 1));
  if (unit === 'month') return dayNumber(new Date(d.getFullYear(), d.getMonth() + 1, 1));
  if (unit === 'hour') {
    // a step never runs past midnight: every day starts with its own mark
    const next = Math.round((n + step / 24) * 1440) / 1440;
    return Math.min(next, Math.floor(n) + 1);
  }
  return n + (unit === 'week' ? 7 : 1);
}

/** The marks of one scale over a range, in the grid's language. */
export function ticks(
  unit: SchedulerUnit,
  range: Range,
  locale: string | undefined,
  perDay: number,
  under?: SchedulerUnit,
): Tick[] {
  const options: Intl.DateTimeFormatOptions =
    unit === 'year'
      ? { year: 'numeric' }
      : unit === 'month'
        ? { month: 'short', year: 'numeric' }
        : unit === 'hour'
          ? { hour: '2-digit', minute: '2-digit' }
          : unit === 'day' && under === 'hour'
            ? { weekday: 'short', day: 'numeric', month: 'short' }
            : { day: 'numeric' };
  const fmt = new Intl.DateTimeFormat(locale, options);
  const step = unit === 'hour' ? hourStep(perDay) : 1;
  const out: Tick[] = [];
  for (let n = unitStart(unit, range.from, step); n < range.to; n = nextStart(unit, n, step))
    out.push({ start: n, end: nextStart(unit, n, step), text: fmt.format(fromDayNumber(n)) });
  return out;
}

/** The working hours of `workingHours`, with their defaults; null when it is off. */
export function workingOf(o: SchedulerOptions): Required<SchedulerWorkingHours> | null {
  const w = o.workingHours;
  if (!w) return null;
  const own = w === true ? {} : w;
  return {
    start: own.start ?? 8,
    end: own.end ?? 17,
    days: own.days ?? [1, 2, 3, 4, 5],
  };
}

/**
 * The time off over a range, as `[start, end]` pieces in day numbers: whole days off, and
 * with `hours` the time outside working hours on working days.
 */
export function offTime(
  w: Required<SchedulerWorkingHours>,
  range: Range,
  hours: boolean,
): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  const add = (a: number, b: number) => {
    a = Math.max(a, range.from);
    b = Math.min(b, range.to);
    if (b <= a) return;
    const last = out[out.length - 1];
    if (last && Math.abs(last[1] - a) < 1e-9) last[1] = b;
    else out.push([a, b]);
  };
  for (let d = Math.floor(range.from); d < range.to; d++) {
    if (!w.days.includes(fromDayNumber(d).getDay())) add(d, d + 1);
    else if (hours) {
      add(d, d + w.start / 24);
      add(d + w.end / 24, d + 1);
    }
  }
  return out;
}

const whole = (n: number) => n === Math.floor(n);

/**
 * A time written back in the form `like` was read: a `Date`, a timestamp, or text. Text
 * that held only a day keeps that form while the time is a whole day.
 */
export function writeTime(like: unknown, n: number): unknown {
  if (like instanceof Date || typeof like === 'number' || whole(n)) return writeLike(like, n);
  return writeLike(null, n);
}
