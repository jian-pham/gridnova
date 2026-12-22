// Dates of the event calendar: the days each view shows, its title, and events read into
// plain start / end pairs. Pure functions, tested on their own.
import { toDate } from '../../utils/value';
import type { CalendarEvent, CalendarView } from './types';

const MINUTE = 60_000;

/** Local midnight of `d`. */
export const dayStart = (d: Date): Date => new Date(d.getFullYear(), d.getMonth(), d.getDate());

/** `n` local days after `d`, same time of day (summer time does not shift it). */
export function plusDays(d: Date, n: number): Date {
  const out = new Date(d);
  out.setDate(out.getDate() + n);
  return out;
}

/** `n` minutes after `d`. */
export const plusMinutes = (d: Date, n: number): Date => new Date(d.getTime() + n * MINUTE);

/** Whole local days from `a` to `b` (midnights), summer time or not. */
export function daysBetween(a: Date, b: Date): number {
  const ua = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const ub = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((ub - ua) / 864e5);
}

/**
 * The wall-clock `minute` of `d`'s day (600 is 10:00), also on a day summer time starts or
 * ends, where counting minutes from midnight would be an hour off.
 */
export const atMinute = (d: Date, minute: number): Date =>
  new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, minute);

/** Minutes since local midnight. */
export const minuteOfDay = (d: Date): number => d.getHours() * 60 + d.getMinutes();

export const isMidnight = (d: Date): boolean =>
  d.getHours() === 0 && d.getMinutes() === 0 && d.getSeconds() === 0 && d.getMilliseconds() === 0;

export const sameDate = (a: Date, b: Date): boolean => daysBetween(a, b) === 0;

/** A day as a stable key (`2026-03-02`), for focus and data attributes. */
export function dayKey(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** The day a key names. */
export function fromDayKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y!, m! - 1, d!);
}

/** The first day of the week `d` is in. */
export function weekStart(d: Date, firstDay: number): Date {
  const day = dayStart(d);
  return plusDays(day, -((day.getDay() - firstDay + 7) % 7));
}

/** `n` months after `d`, on the same day or the month's last when it is shorter. */
export function plusMonths(d: Date, n: number): Date {
  const first = new Date(d.getFullYear(), d.getMonth() + n, 1);
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  return new Date(first.getFullYear(), first.getMonth(), Math.min(d.getDate(), last));
}

/** What a view's range depends on besides its date. */
export interface RangeSettings {
  firstDay: number;
  fixedWeeks: boolean;
  agendaDays: number;
}

/** The days a view shows around `date`: whole days, `end` exclusive. */
export function viewRange(
  view: CalendarView,
  date: Date,
  s: RangeSettings,
): { start: Date; end: Date } {
  const day = dayStart(date);
  switch (view) {
    case 'month': {
      const first = new Date(day.getFullYear(), day.getMonth(), 1);
      const start = weekStart(first, s.firstDay);
      const next = new Date(day.getFullYear(), day.getMonth() + 1, 1);
      const weeks = s.fixedWeeks ? 6 : Math.ceil(daysBetween(start, next) / 7);
      return { start, end: plusDays(start, weeks * 7) };
    }
    case 'week': {
      const start = weekStart(day, s.firstDay);
      return { start, end: plusDays(start, 7) };
    }
    case 'day':
      return { start: day, end: plusDays(day, 1) };
    case 'agenda':
      return { start: day, end: plusDays(day, Math.max(1, s.agendaDays)) };
  }
}

/** The date `next` (step 1) or `prev` (step -1) goes to. */
export function stepDate(view: CalendarView, date: Date, step: number, agendaDays: number): Date {
  switch (view) {
    case 'month':
      return plusMonths(date, step);
    case 'week':
      return plusDays(date, 7 * step);
    case 'day':
      return plusDays(date, step);
    case 'agenda':
      return plusDays(date, Math.max(1, agendaDays) * step);
  }
}

/** Two dates as one span of text ("Mar 2 – 8, 2026"), the engine's way where it can. */
export function formatSpan(fmt: Intl.DateTimeFormat, a: Date, b: Date, separator = ' – '): string {
  const f = fmt as Intl.DateTimeFormat & { formatRange?(a: Date, b: Date): string };
  if (typeof f.formatRange === 'function') {
    try {
      return f.formatRange(a, b);
    } catch {
      // fall through
    }
  }
  const x = fmt.format(a);
  const y = fmt.format(b);
  return x === y ? x : `${x}${separator}${y}`;
}

/** The header's title for a view over `range` built around `date`. */
export function viewTitle(
  view: CalendarView,
  date: Date,
  range: { start: Date; end: Date },
  locale: string | undefined,
): string {
  if (view === 'month')
    return new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(date);
  if (view === 'day')
    return new Intl.DateTimeFormat(locale, {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(date);
  const fmt = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' });
  return formatSpan(fmt, range.start, plusDays(range.end, -1));
}

// ------------------------------------------------------------------ events

/** An event read into dates: where it sits, `end` exclusive. */
export interface Item<E extends CalendarEvent = CalendarEvent> {
  ev: E;
  /** `String(ev.id)`. */
  key: string;
  start: Date;
  /** Exclusive: the day after the last for an all-day event. */
  end: Date;
  allDay: boolean;
}

/** Reads an event's dates; null when its start is no date. */
export function readEvent<E extends CalendarEvent>(ev: E, defaultDuration: number): Item<E> | null {
  const start = toDate(ev.start);
  if (!start) return null;
  const rawEnd = ev.end == null || ev.end === '' ? null : toDate(ev.end);
  const allDay = ev.allDay ?? (isMidnight(start) && (!rawEnd || isMidnight(rawEnd)));
  if (allDay) {
    const s = dayStart(start);
    const last = rawEnd ? dayStart(rawEnd) : s;
    const end = plusDays(last < s ? s : last, 1);
    return { ev, key: String(ev.id), start: s, end, allDay: true };
  }
  const end =
    rawEnd && rawEnd.getTime() > start.getTime()
      ? rawEnd
      : plusMinutes(start, Math.max(1, defaultDuration));
  return { ev, key: String(ev.id), start, end, allDay: false };
}

/** `end` as `CalendarEvent.end` writes it: the last day for an all-day event. */
export const publicEnd = (end: Date, allDay: boolean): Date => (allDay ? plusDays(end, -1) : end);

/** True when `item` takes some of the time from `start` up to `end`. */
export const overlaps = (item: { start: Date; end: Date }, start: Date, end: Date): boolean =>
  item.start < end && item.end > start;

/**
 * Events in calendar order: earlier first, then all-day before timed, then longer first (so
 * a long bar takes the top lane), then by title.
 */
export function byStart(a: Item, b: Item): number {
  return (
    a.start.getTime() - b.start.getTime() ||
    Number(b.allDay) - Number(a.allDay) ||
    b.end.getTime() - b.start.getTime() - (a.end.getTime() - a.start.getTime()) ||
    String(a.ev.title).localeCompare(String(b.ev.title))
  );
}

/** Whether the event shows in the all-day row of the time views (all-day, or a day or longer). */
export const inAllDayRow = (item: Item): boolean =>
  item.allDay || item.end.getTime() - item.start.getTime() >= 864e5;
