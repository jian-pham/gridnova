// The events of a scheduler column (`renderer: 'scheduler'`): where they are in time, which
// row they sit on, and their text. Shared by the scheduler module and the export, which
// writes each row's events as text without the module's code.
import type { SchedulerEvent, SchedulerOptions } from 'gridnova/internal';
import { getPath } from 'gridnova/internal';
import { dayOf, fromDayNumber } from './days';

/** The event fields a scheduler column reads, with their defaults. */
export interface SchedulerFields {
  resource: string;
  start: string;
  end: string;
  title: string;
}

/** The fields of a scheduler's events: its options, else the default names. */
export function schedulerFields(o: SchedulerOptions): SchedulerFields {
  return {
    resource: o.resourceField ?? 'resourceId',
    start: o.start ?? 'start',
    end: o.end ?? 'end',
    title: o.title ?? 'title',
  };
}

/** A scheduler's events: its array, or what its function returns. */
export function schedulerEvents(o: SchedulerOptions): readonly SchedulerEvent[] {
  const list = typeof o.events === 'function' ? o.events() : o.events;
  return Array.isArray(list) ? list : [];
}

/** Where an event lies, in day numbers: from `start` up to `end` (a moment: both equal). */
export interface EventSpan {
  start: number;
  end: number;
}

/** A field's day number, or null when it is no date (NaN and out-of-range timestamps too). */
function timeOf(event: SchedulerEvent, field: string): number | null {
  const n = dayOf(getPath(event, field));
  return n !== null && Number.isFinite(n) ? n : null;
}

/** An event's span, or null when its start is no date. */
export function eventSpan(o: SchedulerOptions, event: SchedulerEvent): EventSpan | null {
  const f = schedulerFields(o);
  const start = timeOf(event, f.start);
  if (start === null) return null;
  const end = timeOf(event, f.end);
  return { start, end: end === null ? start : Math.max(start, end) };
}

/** The id of the row an event sits on, as text ('' for none). */
export function eventResource(o: SchedulerOptions, event: SchedulerEvent): string {
  const v = getPath(event, schedulerFields(o).resource);
  return v === null || v === undefined ? '' : String(v);
}

/** An event's title, as text ('' for none). */
export function eventTitle(o: SchedulerOptions, event: SchedulerEvent): string {
  const v = getPath(event, schedulerFields(o).title);
  return v === null || v === undefined ? '' : String(v);
}

const whole = (n: number) => n === Math.floor(n);

/**
 * An event's time for people. Whole days: the day, or the first and last day. Within one
 * day: the times (`09:00–10:00`), after the date when `withDate`. Else both moments in full.
 */
export function eventTimeText(
  span: EventSpan,
  locale: string | undefined,
  withDate = true,
): string {
  const date = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' });
  const time = new Intl.DateTimeFormat(locale, { timeStyle: 'short' });
  const both = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' });
  const { start, end } = span;
  const a = fromDayNumber(start);
  if (whole(start) && whole(end) && end > start) {
    const last = fromDayNumber(end - 1);
    return end - start === 1 ? date.format(a) : `${date.format(a)} – ${date.format(last)}`;
  }
  const b = fromDayNumber(end);
  const sameDay = Math.floor(start) === Math.floor(end) || (whole(end) && end - start <= 1);
  if (sameDay) {
    const times = end > start ? `${time.format(a)}–${time.format(b)}` : time.format(a);
    return withDate ? `${date.format(a)}, ${times}` : times;
  }
  return `${both.format(a)} – ${both.format(b)}`;
}

/** An event's name for people: its title and its time. */
export function eventText(
  o: SchedulerOptions,
  event: SchedulerEvent,
  span: EventSpan,
  locale: string | undefined,
  withDate = true,
): string {
  const title = eventTitle(o, event);
  const when = eventTimeText(span, locale, withDate);
  return title ? `${title} ${when}` : when;
}

/** Whether a scheduler's events lie on more than one day (then texts name the date). */
export function spansDays(o: SchedulerOptions): boolean {
  let day: number | null = null;
  for (const ev of schedulerEvents(o)) {
    const s = eventSpan(o, ev);
    if (!s) continue;
    const last = Math.floor(whole(s.end) && s.end > s.start ? s.end - 1 : s.end);
    if (Math.floor(s.start) !== last) return true;
    if (day === null) day = last;
    else if (day !== last) return true;
  }
  return false;
}

/**
 * The events of a scheduler column by row id, each row's in time order (start, then the
 * longer first). Events without a start are left out. `events`: the list, when already read.
 */
export function eventsByResource(
  o: SchedulerOptions,
  events: readonly SchedulerEvent[] = schedulerEvents(o),
): Map<string, Array<{ event: SchedulerEvent; span: EventSpan }>> {
  const out = new Map<string, Array<{ event: SchedulerEvent; span: EventSpan }>>();
  for (const event of events) {
    const span = eventSpan(o, event);
    if (!span) continue;
    const id = eventResource(o, event);
    let list = out.get(id);
    if (!list) out.set(id, (list = []));
    list.push({ event, span });
  }
  for (const list of out.values())
    list.sort((a, b) => a.span.start - b.span.start || b.span.end - a.span.end);
  return out;
}
