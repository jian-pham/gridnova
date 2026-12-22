import type { Meta, StoryObj } from '@storybook/html-vite';
import type { ColumnDef, SchedulerOptions } from 'gridnova';
import { argsWith, controlsFor } from '../docs/controls';
import { mount, params } from '../support';

// The guide is scheduler.mdx; these are the demos it shows.
const meta: Meta = { title: 'Scheduler/Scheduler column' };
export default meta;

interface Person {
  id: number;
  name: string;
  team: string;
}

interface Booking {
  id: number;
  resourceId: number;
  title: string;
  start: string;
  end?: string;
  color?: string;
}

const TEAM: Person[] = [
  { id: 1, name: 'An', team: 'Sales' },
  { id: 2, name: 'Binh', team: 'Sales' },
  { id: 3, name: 'Chi', team: 'Support' },
  { id: 4, name: 'Dung', team: 'Support' },
  { id: 5, name: 'Giang', team: 'Engineering' },
  { id: 6, name: 'Ha', team: 'Engineering' },
];

const BLUE = '#1d4ed8';
const GREEN = '#15803d';
const PURPLE = '#7e22ce';
const AMBER = '#fbbf24';

/** One working day, Monday 2 March 2026: meetings, calls and focus time, some overlapping. */
function dayPlan(): Booking[] {
  const at = (h: string) => `2026-03-02T${h}`;
  let id = 0;
  const b = (resourceId: number, title: string, from: string, to: string, color?: string) => ({
    id: ++id,
    resourceId,
    title,
    start: at(from),
    end: at(to),
    ...(color ? { color } : {}),
  });
  return [
    b(1, 'Stand-up', '09:00', '09:15', BLUE),
    b(1, 'Client call', '10:00', '11:30'),
    b(1, 'Proposal review', '11:00', '12:00', PURPLE),
    b(1, 'Lunch', '12:30', '13:30', AMBER),
    b(2, 'Stand-up', '09:00', '09:15', BLUE),
    b(2, 'Demo', '13:00', '14:30'),
    b(3, 'Ticket triage', '08:00', '10:00', GREEN),
    b(3, 'Escalation', '09:30', '10:30'),
    b(3, 'Escalation follow-up', '10:00', '11:00'),
    b(4, 'Phone rota', '12:00', '16:00', GREEN),
    b(5, 'Focus time', '09:00', '12:00', PURPLE),
    b(5, 'Design review', '14:00', '15:00'),
    b(6, 'On call', '17:00', '20:00', AMBER),
  ];
}

/** Two working weeks from Monday 2 March 2026: leave, trips and training, whole days. */
function weekPlan(): Booking[] {
  let id = 100;
  const b = (resourceId: number, title: string, from: string, to: string, color?: string) => ({
    id: ++id,
    resourceId,
    title,
    start: from,
    end: to,
    ...(color ? { color } : {}),
  });
  return [
    b(1, 'Trip to Da Nang', '2026-03-03', '2026-03-06', BLUE),
    b(2, 'Leave', '2026-03-09', '2026-03-12', AMBER),
    b(3, 'Training', '2026-03-02', '2026-03-04', GREEN),
    b(3, 'Workshop', '2026-03-03', '2026-03-05'),
    b(4, 'Leave', '2026-03-05', '2026-03-07', AMBER),
    b(5, 'Release week', '2026-03-09', '2026-03-14', PURPLE),
    b(6, 'Conference', '2026-03-04', '2026-03-06', BLUE),
  ];
}

/** The scheduler column, with its events and options on top of the day view's. */
function scheduler(
  events: Booking[] | (() => Booking[]),
  options: Partial<SchedulerOptions<Booking>> = {},
  extra: Partial<ColumnDef<Person>> = {},
): ColumnDef<Person> {
  return {
    colId: 'plan',
    header: 'Schedule',
    renderer: 'scheduler',
    flex: 1,
    minWidth: 480,
    sortable: false,
    filter: false,
    scheduler: {
      events,
      from: '2026-03-02T07:00',
      to: '2026-03-02T21:00',
      ...options,
    } as SchedulerOptions,
    ...extra,
  };
}

const people: ColumnDef<Person>[] = [
  { field: 'name', header: 'Person', width: 110, pinned: 'left' },
  { field: 'team', header: 'Team', width: 110 },
];

const base = {
  getRowId: (r: Person) => r.id,
  locale: 'en-GB',
};

/** A log line for an event change. */
function changeText(c: {
  event: Booking;
  start: Date;
  end: Date;
  resourceId: string;
  source: string;
}): string {
  const t = (d: Date) => d.toTimeString().slice(0, 5);
  return `${c.source}: ${c.event.title} → ${t(c.start)}–${t(c.end)} on row ${c.resourceId}`;
}

// the options on this page, as controls described from the core's comments
const tryControls = controlsFor('SchedulerOptions', ['scale', 'snap', 'now', 'editable'], {
  prefix: 'scheduler.',
  category: 'scheduler',
});

export const TryIt: StoryObj = {
  name: 'Try it',
  ...tryControls,
  parameters: params(
    "Change the scheduler's options in Controls: the header's lower scale, the snap step in minutes, the line at the current moment and editing. Drag an event in time or to another person, drag its ends, or drag over empty space to add one. The log shows each change.",
    [{ 'scheduler.scale': 'hour', 'scheduler.snap': 30 }, { 'scheduler.editable': false }],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Person>({
        ...base,
        columns: [
          ...people,
          scheduler(dayPlan(), {
            workingHours: true,
            onEventChange: (c) => s.log(changeText(c)),
            onEventCreate: (c) => {
              c.event.title = 'New event';
              s.log(`${c.source}: added on row ${c.resourceId}`);
            },
            ...(argsWith(args, 'scheduler.') as Partial<SchedulerOptions<Booking>>),
          }),
        ],
        rowData: TEAM,
      });
    }),
};

export const Basic: StoryObj = {
  parameters: params(
    'Each row is a person and each box an event on their day. Events that overlap stack in lanes, and the row grows to fit them. The header shows hours under the day.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Person>({ ...base, columns: [...people, scheduler(dayPlan())], rowData: TEAM });
    }),
};

export const Dragging: StoryObj = {
  parameters: params(
    'Drag an event to move it in time or onto another person, drag either end to change its length, or drag over empty space to add one. Steps snap to 15 minutes; Escape during a drag gives up. Each change is one undo step.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Person>({
        ...base,
        columns: [
          ...people,
          scheduler(dayPlan(), {
            onEventChange: (c) => s.log(changeText(c)),
            onEventCreate: (c) => {
              c.event.title = 'New event';
              s.log(`${c.source}: added on row ${c.resourceId}`);
            },
            onEventRemove: (p) => s.log(`removed ${String(p.event.title)}`),
            onEventClick: (p) => s.log(`clicked ${String(p.event.title)}`),
          }),
        ],
        rowData: TEAM,
      });
      s.button(bar, 'Undo', () => grid.undo());
      s.button(bar, 'Redo', () => grid.redo());
    }),
};

export const Refusing: StoryObj = {
  parameters: params(
    'onEventChange returns false to refuse a change, and onEventCreate to refuse a new event. Here nothing may move onto Ha, who is on call, and new events must be at least 30 minutes long.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Person>({
        ...base,
        columns: [
          ...people,
          scheduler(dayPlan(), {
            onEventChange: (c) => {
              if (c.resourceId === '6' && c.oldResourceId !== '6') {
                s.log(`refused: ${c.event.title} onto Ha`);
                return false;
              }
              s.log(changeText(c));
            },
            onEventCreate: (c) => {
              if (c.end.getTime() - c.start.getTime() < 30 * 60e3) {
                s.log('refused: shorter than 30 minutes');
                return false;
              }
              c.event.title = 'Booked';
            },
          }),
        ],
        rowData: TEAM,
      });
    }),
};

const ZOOM: Record<string, Partial<SchedulerOptions<Booking>>> = {
  Day: { from: '2026-03-02T07:00', to: '2026-03-02T21:00', scale: 'hour' },
  Week: { from: '2026-03-02', to: '2026-03-09', scale: 'day' },
  'Two weeks': { from: '2026-03-02', to: '2026-03-16', scale: 'day' },
  Quarter: { from: '2026-01-01', to: '2026-04-01', scale: 'week' },
};

export const Zoom: StoryObj<{ zoom: string }> = {
  args: { zoom: 'Two weeks' },
  argTypes: { zoom: { control: 'inline-radio', options: Object.keys(ZOOM) } },
  parameters: params(
    "The axis runs from `from` to `to` across the column, so the range is the zoom, and `scale` picks the header's lower tier: hours under days, days or weeks under months, months under years. Whole-day events snap to days; the day view snaps to 15 minutes.",
    [{ zoom: 'Day' }, { zoom: 'Quarter' }],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const events = [...weekPlan(), ...dayPlan()];
      const grid = s.grid<Person>({
        ...base,
        columns: [...people, scheduler(events, ZOOM[args.zoom])],
        rowData: TEAM,
      });
      for (const name of Object.keys(ZOOM))
        s.button(bar, name, () => grid.setColumns([...people, scheduler(events, ZOOM[name])]));
    }),
};

export const WorkingHours: StoryObj = {
  parameters: params(
    '`workingHours` shades the time outside working hours on an hour scale, and the days off on every scale. Here work runs from 8:30 to 18:00, Monday to Saturday.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Person>({
        ...base,
        columns: [
          ...people,
          scheduler(dayPlan(), {
            from: '2026-03-02T06:00',
            to: '2026-03-03T00:00',
            workingHours: { start: 8.5, end: 18, days: [1, 2, 3, 4, 5, 6] },
          }),
        ],
        rowData: TEAM,
      });
    }),
};

export const Rooms: StoryObj = {
  parameters: params(
    'Resources are any rows: here meeting rooms, with the events naming their room in `room` (`resourceField`), the title in `subject` (`title`), the times in `from` and `until`, and a colour worked out from the event. `eventRenderer` draws the subject with the organiser.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      interface Room {
        code: string;
        name: string;
        seats: number;
      }
      interface Meeting {
        room: string;
        subject: string;
        organiser: string;
        from: string;
        until: string;
      }
      const meetings: Meeting[] = [
        { room: 'A', subject: 'Board', organiser: 'An', from: '09:00', until: '11:00' },
        { room: 'A', subject: 'Budget', organiser: 'Binh', from: '13:00', until: '14:00' },
        { room: 'B', subject: 'Interview', organiser: 'Chi', from: '10:00', until: '11:00' },
        { room: 'B', subject: 'Interview', organiser: 'Chi', from: '11:00', until: '12:00' },
        { room: 'C', subject: 'Training', organiser: 'Dung', from: '09:00', until: '17:00' },
      ].map((m) => ({ ...m, from: `2026-03-02T${m.from}`, until: `2026-03-02T${m.until}` }));
      s.grid<Room>({
        getRowId: (r) => r.code,
        locale: 'en-GB',
        columns: [
          { field: 'name', header: 'Room', width: 120, pinned: 'left' },
          { field: 'seats', header: 'Seats', width: 70, type: 'number' },
          {
            colId: 'plan',
            header: 'Bookings',
            renderer: 'scheduler',
            flex: 1,
            minWidth: 480,
            scheduler: {
              events: meetings,
              resourceField: 'room',
              title: 'subject',
              start: 'from',
              end: 'until',
              from: '2026-03-02T08:00',
              to: '2026-03-02T18:00',
              color: (m: Meeting) => (m.subject === 'Interview' ? GREEN : BLUE),
              eventRenderer: (m: Meeting) => `${m.subject} · ${m.organiser}`,
            },
          },
        ],
        rowData: [
          { code: 'A', name: 'Hanoi', seats: 12 },
          { code: 'B', name: 'Hue', seats: 6 },
          { code: 'C', name: 'Saigon', seats: 20 },
        ],
      });
    }),
};

export const FromCode: StoryObj = {
  parameters: params(
    'getSchedulerEvents reads the events, setSchedulerEvents gives a new list (or draws the same one again after it changed in place), and updateSchedulerEvent moves an event as a drag would: through onEventChange, as one undo step.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const events = dayPlan();
      const grid = s.grid<Person>({
        ...base,
        columns: [...people, scheduler(events)],
        rowData: TEAM,
      });
      s.button(bar, 'Demo one hour later', () => {
        const demo = events.find((e) => e.title === 'Demo')!;
        const at = new Date(2026, 2, 2, 14);
        grid.updateSchedulerEvent('plan', demo, { start: at });
        s.log(`Demo: start ${demo.start}, end ${String(demo.end)}`);
      });
      s.button(bar, 'Clear Ha', () =>
        grid.setSchedulerEvents(
          'plan',
          events.filter((e) => e.resourceId !== 6),
        ),
      );
      s.button(bar, 'Count', () => s.log(`${grid.getSchedulerEvents('plan').length} events`));
      s.button(bar, 'Undo', () => grid.undo());
    }),
};

export const ReadOnly: StoryObj = {
  parameters: params(
    "`editable: false` (in the column's `scheduler` options, or on the column) keeps the events in place: no handles, no drags, no menu, and Alt+arrows move the focus as on any cell. `now: false` hides the line at the current moment.",
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Person>({
        ...base,
        columns: [...people, scheduler(dayPlan(), { editable: false, now: false })],
        rowData: TEAM,
      });
    }),
};

export const Export: StoryObj = {
  parameters: params(
    "CSV, Excel, Word, PDF and print write each row's events as text, in time order: the title and the times, with the date when the events lie on more than one day.",
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Person>({
        ...base,
        columns: [...people, scheduler(dayPlan())],
        rowData: TEAM,
      });
      s.button(bar, 'Show CSV', () => s.log(grid.getCsv()));
      s.button(bar, 'Download Excel', () => grid.exportExcel({ fileName: 'schedule' }));
    }),
};
