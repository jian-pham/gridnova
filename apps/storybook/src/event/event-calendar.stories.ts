import type { Meta, StoryObj } from '@storybook/html-vite';
import type {
  CalendarEvent,
  CalendarRange,
  CalendarView,
  EventCalendarOptions,
} from 'gridnova-planner';
import { controlsFor } from '../docs/controls';
import { delay, mount, params, type Scope } from '../support';

// The guide is event-calendar.mdx; these are the demos it shows.
const meta: Meta = { title: 'Event/Event calendar' };
export default meta;

interface Meeting extends CalendarEvent {
  room?: string;
}

const COLORS = ['#2563eb', '#059669', '#d97706', '#db2777', '#7c3aed'];

/** Monday of the week `d` is in, at midnight. */
function mondayOf(d: Date): Date {
  const day = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  day.setDate(day.getDate() - ((day.getDay() + 6) % 7));
  return day;
}

/** `days` after `base` at `hour` (fractions are minutes), as a Date. */
function at(base: Date, days: number, hour = 0): Date {
  const d = new Date(base);
  d.setDate(d.getDate() + days);
  d.setHours(Math.floor(hour), Math.round((hour % 1) * 60), 0, 0);
  return d;
}

/**
 * A team's month around this week: meetings that overlap, all-day and multi-day events, a
 * busy Thursday, and something on most days, so every view has something to show.
 */
function teamEvents(): Meeting[] {
  const mon = mondayOf(new Date());
  let id = 0;
  const ev = (title: string, start: Date, end?: Date, extra: Partial<Meeting> = {}): Meeting => ({
    id: ++id,
    title,
    start,
    end,
    color: COLORS[id % COLORS.length],
    ...extra,
  });
  const out: Meeting[] = [
    ev('Sprint planning', at(mon, 0, 9), at(mon, 0, 10.5), { room: 'Lagoon' }),
    ev('Design review', at(mon, 0, 10), at(mon, 0, 11), { room: 'Harbor' }),
    ev('Customer call', at(mon, 0, 10.25), at(mon, 0, 11.5)),
    ev('Lunch with Binh', at(mon, 1, 12), at(mon, 1, 13)),
    ev('Trade fair', at(mon, 2), at(mon, 4), { allDay: true, color: '#0f766e' }),
    ev('Release 2.4', at(mon, 3, 16), at(mon, 3, 17)),
    ev('Interview', at(mon, 3, 9), at(mon, 3, 10)),
    ev('Budget', at(mon, 3, 11), at(mon, 3, 12)),
    ev('1:1 An', at(mon, 3, 14), at(mon, 3, 14.5)),
    ev('Retro', at(mon, 4, 15), at(mon, 4, 16)),
    ev('Night deploy', at(mon, 4, 22), at(mon, 5, 1.5), { color: '#b91c1c' }),
    ev('Team offsite', at(mon, 8), at(mon, 10), { allDay: true }),
    ev('Quarter review', at(mon, -5, 13), at(mon, -5, 15)),
    ev('Holiday', at(mon, 14), undefined, { allDay: true, color: '#9333ea' }),
  ];
  // a little every few days through the month around this week
  for (let d = -21; d <= 28; d += 3)
    out.push(ev(`Stand-up notes ${d + 22}`, at(mon, d, 9.5), at(mon, d, 9.75)));
  return out;
}

/** A calendar in the story's box with the toolbar's theme. */
const calendarIn = (s: Scope, options: EventCalendarOptions<Meeting>, height = 560) =>
  s.calendar<Meeting>(options, { height });

/** Logs moves, resizes, presses and selections; a selection becomes a new event. */
function logged(s: Scope): Partial<EventCalendarOptions<Meeting>> {
  let next = 1000;
  return {
    onEventChange: (c) => s.log(`${c.kind} ${c.event.title}: ${c.start.toLocaleString()}`),
    onEventClick: (e) => s.log(`pressed ${e.title}`),
    onSelect: (sel) => {
      s.log(`selected ${sel.start.toLocaleString()} – ${sel.end.toLocaleString()}`);
      const { start, end, allDay } = sel;
      calendar?.addEvent({ id: ++next, title: 'New event', start, end, allDay });
    },
  };
}
// the calendar the `onSelect` above adds to: each story sets it
let calendar: ReturnType<typeof calendarIn> | undefined;

export const TryIt: StoryObj = {
  name: 'Try it',
  ...controlsFor(
    'EventCalendarOptions',
    [
      'view',
      'header',
      'fixedWeeks',
      'dayMaxEvents',
      'slotMinutes',
      'nowIndicator',
      'editable',
      'selectable',
      'eventPopover',
    ],
    { args: { view: 'month' } },
  ),
  parameters: params(
    'Change the options in Controls: the view, the header, the month grid, the size of a slot, the line of the current time, editing and selecting.',
    [
      { view: 'week', slotMinutes: 15 },
      { view: 'day', nowIndicator: false },
      { view: 'agenda', header: false },
      { editable: false, selectable: false, eventPopover: false, dayMaxEvents: 1 },
    ],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      calendar = calendarIn(s, { ...args, events: teamEvents(), ...logged(s) });
    }),
};

export const Month: StoryObj = {
  parameters: params(
    'The month view: an event over several days is one bar across them, a cell with more events than it shows lists the rest under "+N more". Drag an event to another day, drag the end of an all-day bar, or drag over empty days to create one.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      calendar = calendarIn(s, { events: teamEvents(), dayMaxEvents: 3, ...logged(s) });
    }),
};

export const Week: StoryObj = {
  parameters: params(
    'The week view: all-day events in the row on top, timed events on the time grid, side by side where they overlap. Working hours (9 to 17 on weekdays) are unshaded; the red line is the current time. Drag an event by half hours or to another day, drag its lower edge to change its end.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      calendar = calendarIn(s, { view: 'week', events: teamEvents(), ...logged(s) });
    }),
};

export const Day: StoryObj = {
  parameters: params(
    'The day view, from 7:00 to 20:00 in 15-minute slots, with working hours from 8 to 18.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      calendar = calendarIn(s, {
        view: 'day',
        date: at(mondayOf(new Date()), 0),
        events: teamEvents(),
        dayStartHour: 7,
        dayEndHour: 20,
        slotMinutes: 15,
        slotHeight: 18,
        businessHours: { start: 8, end: 18 },
        ...logged(s),
      });
    }),
};

export const Agenda: StoryObj = {
  parameters: params(
    'The agenda view: the days with events as headings, their events as a list, 14 days at a time.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      calendar = calendarIn(s, { view: 'agenda', agendaDays: 14, events: teamEvents() });
    }),
};

export const Cancellable: StoryObj = {
  name: 'Refusing a change',
  parameters: params(
    '`onEventChange` returns false for a move onto a Saturday or a Sunday: the event goes back, and a screen reader hears that it was not changed.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      calendar = calendarIn(s, {
        view: 'week',
        events: teamEvents(),
        onEventChange: ({ event, start }) => {
          const weekend = start.getDay() === 0 || start.getDay() === 6;
          s.log(`${weekend ? 'refused' : 'kept'}: ${event.title} on ${start.toDateString()}`);
          return !weekend;
        },
      });
    }),
};

/** Events of a range as a server would send them: a few a day, made up from the dates. */
function serverEvents({ start, end }: CalendarRange): Meeting[] {
  const out: Meeting[] = [];
  for (let d = new Date(start); d < end; d.setDate(d.getDate() + 1)) {
    const n = (d.getDate() * 7 + d.getMonth()) % 4;
    for (let i = 0; i < n; i++) {
      const hour = 8 + ((d.getDate() + i * 3) % 9);
      out.push({
        id: `${d.toDateString()}-${i}`,
        title: ['Visit', 'Call', 'Workshop', 'Demo'][(d.getDate() + i) % 4]!,
        start: at(d, 0, hour),
        end: at(d, 0, hour + 1),
        color: COLORS[(d.getDate() + i) % COLORS.length],
      });
    }
  }
  return out;
}

export const Loading: StoryObj = {
  name: 'Loading events',
  parameters: params(
    '`loadEvents` fetches the events of the days on screen each time they change, here from a pretend server that takes 400 ms. Press next and previous quickly: an answer for days no longer shown is dropped.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const abort = new AbortController();
      s.onCleanup(() => abort.abort());
      calendar = calendarIn(s, {
        loadEvents: async (range) => {
          s.log(`fetch ${range.start.toDateString()} – ${range.end.toDateString()}`);
          await delay(400, abort.signal).catch(() => undefined);
          return serverEvents(range);
        },
      });
    }),
};

const VIEWS: CalendarView[] = ['month', 'week', 'day', 'agenda'];

export const OwnHeader: StoryObj = {
  name: 'A header of your own',
  parameters: params(
    '`header: false` hides the built-in header; these buttons call `prev`, `today`, `next` and `setView`, and `onRangeChange` writes the title.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const title = document.createElement('strong');
      s.button(bar, '‹', () => calendar?.prev());
      s.button(bar, 'Today', () => calendar?.today());
      s.button(bar, '›', () => calendar?.next());
      bar.appendChild(title);
      for (const v of VIEWS) s.button(bar, v, () => calendar?.setView(v));
      calendar = calendarIn(s, {
        header: false,
        events: teamEvents(),
        onRangeChange: (info) => (title.textContent = info.title),
      });
    }),
};
