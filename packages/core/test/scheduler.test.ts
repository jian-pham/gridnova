// The scheduler module (gridnova/modules/scheduler): each row a resource, many events on it
// on a time axis that fills the column, stacked in lanes; the two-tier scale in its header;
// dragging, resizing and drawing events; the keys and the menu; exports.
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createGrid,
  readXlsx,
  type ColumnDef,
  type Grid,
  type SchedulerEvent,
  type SchedulerOptions,
} from '../src';
import {
  hourStep,
  offTime,
  rangeFrom,
  scalesOf,
  snapOf,
  snapTo,
  ticks,
  writeTime,
} from '../src/features/scheduler/time';
import { placeInLanes } from '../src/features/scheduler/SchedulerService';
import { dayNumber, fromDayNumber } from '../src/utils/days';
import { eventTimeText } from '../src/utils/schedule';

interface Person {
  id: number;
  name: string;
}

interface Booking {
  id: number;
  resourceId: number;
  title: string;
  start: string;
  end?: string;
  color?: string;
}

const PEOPLE: Person[] = [
  { id: 1, name: 'Ann' },
  { id: 2, name: 'Bob' },
  { id: 3, name: 'Cy' },
];

/** Ann has two events that overlap and one later; Bob one; Cy none. */
function bookings(): Booking[] {
  return [
    { id: 1, resourceId: 1, title: 'Meeting', start: '2026-03-02T09:00', end: '2026-03-02T10:00' },
    { id: 2, resourceId: 1, title: 'Review', start: '2026-03-02T09:30', end: '2026-03-02T11:00' },
    { id: 3, resourceId: 1, title: 'Lunch', start: '2026-03-02T12:00', end: '2026-03-02T13:00' },
    { id: 4, resourceId: 2, title: 'Call', start: '2026-03-02T14:00', end: '2026-03-02T15:00' },
  ];
}

let host: HTMLElement;
let grid: Grid<Person>;
let events: Booking[];

afterEach(() => {
  grid?.destroy();
  host?.remove();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

/** One day, 2 March 2026, over 480 pixels: 20 pixels an hour, 5 a quarter. */
const DAY: Partial<SchedulerOptions<Booking>> = {
  from: '2026-03-02T00:00',
  to: '2026-03-03T00:00',
  now: false,
};

function make(
  scheduler: Partial<SchedulerOptions<Booking>> = {},
  extra: Partial<ColumnDef<Person>> = {},
  options: Record<string, unknown> = {},
) {
  host = document.createElement('div');
  document.body.appendChild(host);
  events = bookings();
  grid = createGrid<Person>(host, {
    columns: [
      { field: 'name', header: 'Name' },
      {
        colId: 'plan',
        header: 'Plan',
        renderer: 'scheduler',
        width: 480,
        scheduler: { events, ...DAY, ...scheduler } as SchedulerOptions,
        ...extra,
      },
    ],
    rowData: PEOPLE.map((p) => ({ ...p })),
    getRowId: (r) => r.id,
    locale: 'en-GB',
    rowHeight: 30,
    ...options,
  });
  return grid;
}

const row = (id: number) =>
  host.querySelector<HTMLElement>(`.gn-body .gn-row[data-row-id="${id}"]`)!;
const boxesOf = (id: number) => [...row(id).querySelectorAll<HTMLElement>('.gn-sched-event')];
const box = (id: number, title: string) =>
  boxesOf(id).find((b) => b.textContent === title) as HTMLElement;
const px = (v: string) => parseFloat(v);
const find = (id: number) => events.find((e) => e.id === id)!;

function pointer(target: EventTarget, type: string, clientX: number) {
  const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX, button: 0 });
  Object.defineProperty(e, 'pointerId', { value: 1 });
  target.dispatchEvent(e);
  return e;
}

/** Drags from x 100 to `to`; the move and the release happen over `over` (default the page). */
function drag(target: Element, to: number, over: EventTarget = document) {
  pointer(target, 'pointerdown', 100);
  pointer(over, 'pointermove', to);
  pointer(over, 'pointerup', to);
}

const press = (k: string, init: KeyboardEventInit = {}) => {
  const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init });
  grid.elements.scroller.dispatchEvent(e);
  return e;
};

const live = () => {
  vi.advanceTimersByTime(1000);
  return host.querySelector('.gn-live')!.textContent;
};

describe('time axis', () => {
  it('picks the scales by the room a day gets, hours when zoomed in', () => {
    expect(scalesOf(undefined, 480)).toEqual(['hour', 'day']);
    expect(scalesOf(undefined, 20)).toEqual(['day', 'month']);
    expect(scalesOf(undefined, 5)).toEqual(['week', 'month']);
    expect(scalesOf(undefined, 2)).toEqual(['month', 'year']);
    expect(scalesOf('hour', 10)).toEqual(['hour', 'day']);
  });

  it('snaps to 15 minutes on an hour scale and a day on the others', () => {
    expect(snapOf({ events: [] }, 'hour') * 1440).toBeCloseTo(15);
    expect(snapOf({ events: [] }, 'day')).toBe(1);
    expect(snapOf({ events: [], snap: 30 }, 'day') * 1440).toBeCloseTo(30);
    const q = 15 / 1440;
    const nine = dayNumber(new Date(2026, 2, 2, 9, 0));
    expect(fromDayNumber(snapTo(nine + 0.4 * q, q))).toEqual(new Date(2026, 2, 2, 9, 0));
    expect(fromDayNumber(snapTo(nine + 0.6 * q, q))).toEqual(new Date(2026, 2, 2, 9, 15));
    expect(fromDayNumber(snapTo(nine + 0.6 * q, q, 'floor'))).toEqual(new Date(2026, 2, 2, 9, 0));
    expect(fromDayNumber(snapTo(nine + 0.1 * q, q, 'ceil'))).toEqual(new Date(2026, 2, 2, 9, 15));
  });

  it('spaces hour marks so each has room, and starts every day with its own', () => {
    expect(hourStep(480)).toBe(2); // 20 pixels an hour: a mark every 2 hours
    expect(hourStep(24 * 40)).toBe(1);
    const from = dayNumber(new Date(2026, 2, 2));
    const hours = ticks('hour', { from, to: from + 1 }, 'en-GB', 480);
    expect(hours).toHaveLength(12);
    expect(hours.slice(0, 2).map((t) => t.text)).toEqual(['00:00', '02:00']);
    const days = ticks('day', { from, to: from + 2 }, 'en-GB', 480, 'hour');
    expect(days.map((t) => t.text)).toEqual(['Mon 2 Mar', 'Tue 3 Mar']);
  });

  it('runs from the day before the first event to the day after the last', () => {
    const a = dayNumber(new Date(2026, 2, 2, 9));
    const b = dayNumber(new Date(2026, 2, 4, 15));
    const r = rangeFrom({ events: [] }, [{ start: a, end: b }]);
    expect(fromDayNumber(r.from)).toEqual(new Date(2026, 2, 1));
    expect(fromDayNumber(r.to)).toEqual(new Date(2026, 2, 6));
  });

  it('writes a time back in the form it was read', () => {
    const n = dayNumber(new Date(2026, 2, 2, 9, 45));
    expect(writeTime('2026-03-01T08:00', n)).toBe('2026-03-02T09:45');
    expect(writeTime('2026-03-01', n)).toBe('2026-03-02T09:45');
    expect(writeTime('2026-03-01', Math.floor(n))).toBe('2026-03-02');
    expect(writeTime(new Date(2026, 2, 1), n)).toEqual(new Date(2026, 2, 2, 9, 45));
    expect(writeTime(0, n)).toBe(new Date(2026, 2, 2, 9, 45).getTime());
  });

  it('finds the time off: days off whole, and outside working hours on an hour scale', () => {
    const sat = dayNumber(new Date(2026, 2, 7)); // a Saturday
    const w = { start: 8, end: 17, days: [1, 2, 3, 4, 5] };
    expect(offTime(w, { from: sat - 1, to: sat + 1 }, false)).toEqual([[sat, sat + 1]]);
    const fri = sat - 1;
    expect(offTime(w, { from: fri, to: fri + 1 }, true)).toEqual([
      [fri, fri + 8 / 24],
      [fri + 17 / 24, fri + 1],
    ]);
  });

  it('writes event times for people: times within a day, days for whole days', () => {
    const d = dayNumber(new Date(2026, 2, 2));
    expect(eventTimeText({ start: d + 9 / 24, end: d + 10 / 24 }, 'en-GB', false)).toBe(
      '09:00–10:00',
    );
    expect(eventTimeText({ start: d + 9 / 24, end: d + 10 / 24 }, 'en-GB')).toBe(
      '2 Mar 2026, 09:00–10:00',
    );
    expect(eventTimeText({ start: d, end: d + 1 }, 'en-GB')).toBe('2 Mar 2026');
    expect(eventTimeText({ start: d, end: d + 3 }, 'en-GB')).toBe('2 Mar 2026 – 4 Mar 2026');
    expect(eventTimeText({ start: d + 0.5, end: d + 1.5 }, 'en-GB')).toBe(
      '2 Mar 2026, 12:00 – 3 Mar 2026, 12:00',
    );
  });
});

describe('lanes', () => {
  it('stacks events that overlap and reuses a lane once it is free', () => {
    const at = (s: number, e: number) => ({ event: {}, span: { start: s, end: e } });
    const { placed, lanes } = placeInLanes([at(0, 2), at(1, 3), at(2, 4), at(2.5, 3)]);
    expect(placed.map((p) => p.lane)).toEqual([0, 1, 0, 2]);
    expect(lanes).toBe(3);
    expect(placeInLanes([]).lanes).toBe(1);
  });
});

describe('scheduler cells', () => {
  it('draws each row’s events on the axis, overlapping ones in lanes', () => {
    make();
    const meeting = box(1, 'Meeting');
    expect(px(meeting.style.left)).toBe(180);
    expect(px(meeting.style.width)).toBe(20);
    expect(meeting.getAttribute('role')).toBe('img');
    expect(meeting.getAttribute('aria-label')).toBe('Meeting 2 Mar 2026, 09:00–10:00');
    expect(px(meeting.style.top)).toBe(2);
    expect(px(box(1, 'Review').style.top)).toBe(32); // the second lane
    expect(px(box(1, 'Lunch').style.top)).toBe(2);
    expect(boxesOf(2)).toHaveLength(1);
    expect(boxesOf(3)).toHaveLength(0);
  });

  it('grows a row to fit its lanes', () => {
    make();
    expect(px(row(1).style.height)).toBe(60);
    expect(px(row(2).style.height)).toBe(30);
    // a lane height of its own
    grid.destroy();
    host.remove();
    make({ laneHeight: 24 });
    expect(px(row(1).style.height)).toBe(48);
    expect(px(row(2).style.height)).toBe(30);
  });

  it('draws two tiers of time in the header: hours under days', () => {
    make();
    const scale = host.querySelector('.gn-header-cell .gn-sched-scale')!;
    expect(scale.querySelector('.gn-sched-name')!.textContent).toBe('Plan');
    const upper = scale.querySelector<HTMLElement>('.gn-sched-upper')!;
    const lower = scale.querySelector<HTMLElement>('.gn-sched-lower')!;
    expect(upper.dataset.unit).toBe('day');
    expect(lower.dataset.unit).toBe('hour');
    expect([...upper.children].map((t) => t.textContent)).toEqual(['Mon 2 Mar']);
    expect(lower.children).toHaveLength(12);
    expect(lower.children[4].textContent).toBe('08:00');
    expect(px((lower.children[4] as HTMLElement).style.left)).toBe(160);
  });

  it('shows days under months over a longer range', () => {
    make({ from: '2026-03-01', to: '2026-03-31', scale: undefined });
    const lower = host.querySelector<HTMLElement>('.gn-sched-lower')!;
    expect(lower.dataset.unit).toBe('week');
    grid.destroy();
    host.remove();
    make({ from: '2026-03-01', to: '2026-03-21' });
    expect(host.querySelector<HTMLElement>('.gn-sched-lower')!.dataset.unit).toBe('day');
    expect(host.querySelector<HTMLElement>('.gn-sched-upper')!.textContent).toBe('Mar 2026');
  });

  it('colours an event from its property or the column’s function, with readable text', () => {
    make({ color: (e) => (e.title === 'Call' ? '#1e3a8a' : undefined) });
    const call = box(2, 'Call');
    expect(call.style.getPropertyValue('--gn-sched-color')).toBe('#1e3a8a');
    expect(call.style.getPropertyValue('--gn-sched-text')).toBe('#fff');
    expect(box(1, 'Meeting').style.getPropertyValue('--gn-sched-color')).toBe('');
    grid.destroy();
    host.remove();
    events = bookings();
    make({});
    events[0].color = '#fde047';
    grid.setSchedulerEvents('plan', events);
    expect(box(1, 'Meeting').style.getPropertyValue('--gn-sched-text')).toBe('#111');
  });

  it('draws the event content of eventRenderer', () => {
    make({ eventRenderer: (e) => `★ ${e.title}` });
    expect(boxesOf(2)[0].textContent).toBe('★ Call');
  });

  it('shades the time off and draws a line at the current moment', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 2, 2, 12, 0));
    make({ workingHours: true, now: true });
    const cell = row(2).querySelector<HTMLElement>('.gn-sched')!;
    const off = cell.style.getPropertyValue('--gn-sched-off-time');
    expect(off).toContain('var(--gn-sched-off) 0px 160px');
    expect(off).toContain('var(--gn-sched-off) 340px 480px');
    expect(px(cell.querySelector<HTMLElement>('.gn-sched-now')!.style.left)).toBe(240);
  });

  it('works out the range from the events when it has none', () => {
    make({ from: undefined, to: undefined, scale: 'hour' });
    // from the start of 1 March to the end of 3 March: 3 days over 480 pixels
    expect(px(box(1, 'Meeting').style.left)).toBeCloseTo((24 + 9) * (480 / 72), 0);
  });

  it('takes events from a function', () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    const list = bookings();
    grid = createGrid<Person>(host, {
      columns: [
        { field: 'name' },
        {
          colId: 'plan',
          renderer: 'scheduler',
          width: 480,
          scheduler: { events: () => list, ...DAY } as SchedulerOptions,
        },
      ],
      rowData: PEOPLE,
      getRowId: (r) => r.id,
    });
    expect(boxesOf(1)).toHaveLength(3);
    expect(grid.getSchedulerEvents('plan')).toBe(list);
  });
});

describe('dragging events', () => {
  it('moves an event in time by snapped steps, as one undo step', () => {
    make();
    drag(box(1, 'Lunch'), 142); // 42 pixels: 2 hours and 6 minutes, snapped to 2 hours
    expect(find(3)).toMatchObject({ start: '2026-03-02T14:00', end: '2026-03-02T15:00' });
    expect(px(box(1, 'Lunch').style.left)).toBe(280);
    grid.undo();
    expect(find(3)).toMatchObject({ start: '2026-03-02T12:00', end: '2026-03-02T13:00' });
    grid.redo();
    expect(find(3).start).toBe('2026-03-02T14:00');
  });

  it('moves an event to the row it is dropped on, and the rows follow', () => {
    make();
    const target = row(3).querySelector('.gn-sched')!;
    drag(box(1, 'Review'), 100, target);
    expect(find(2).resourceId).toBe(3); // a number stays a number
    expect(boxesOf(3).map((b) => b.textContent)).toEqual(['Review']);
    expect(px(row(1).style.height)).toBe(30); // no overlap left on Ann's row
    grid.undo();
    expect(find(2).resourceId).toBe(1);
    expect(px(row(1).style.height)).toBe(60);
  });

  it('changes the start or the end with the handles; an event keeps a step', () => {
    make();
    const end = box(2, 'Call').querySelector('[data-edge="end"]')!;
    drag(end, 130); // +30 pixels: 1.5 hours
    expect(find(4).end).toBe('2026-03-02T16:30');
    const start = box(2, 'Call').querySelector('[data-edge="start"]')!;
    drag(start, 500); // past the end: stops a quarter before it
    expect(find(4).start).toBe('2026-03-02T16:15');
  });

  it('leaves the event as it was on Escape, and shows where it would go while dragging', () => {
    make();
    const lunch = box(1, 'Lunch');
    pointer(lunch, 'pointerdown', 100);
    pointer(document, 'pointermove', 160);
    const ghost = row(1).querySelector<HTMLElement>('.gn-sched-ghost')!;
    expect(px(ghost.style.left)).toBe(300);
    expect(lunch.classList.contains('gn-sched-dragging')).toBe(true);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    pointer(document, 'pointerup', 160);
    expect(find(3).start).toBe('2026-03-02T12:00');
    expect(row(1).querySelector('.gn-sched-ghost')).toBeNull();
  });

  it('asks onEventChange, which can refuse', () => {
    const onEventChange = vi.fn(() => false as const);
    make({ onEventChange });
    drag(box(2, 'Call'), 120);
    expect(onEventChange).toHaveBeenCalledWith(
      expect.objectContaining({
        source: 'drag',
        colId: 'plan',
        start: new Date(2026, 2, 2, 15),
        end: new Date(2026, 2, 2, 16),
        oldStart: new Date(2026, 2, 2, 14),
        resourceId: '2',
        oldResourceId: '2',
      }),
    );
    expect(find(4).start).toBe('2026-03-02T14:00');
  });

  it('calls onEventClick on a click, and makes it the event the keyboard is on', () => {
    const onEventClick = vi.fn();
    make({ onEventClick });
    drag(box(2, 'Call'), 101);
    expect(onEventClick).toHaveBeenCalledWith(
      expect.objectContaining({ event: find(4), colId: 'plan', resourceId: '2' }),
    );
    expect(grid.getFocusedCell()).toMatchObject({ rowId: '2', colId: 'plan' });
    expect(box(2, 'Call').classList.contains('gn-sched-current')).toBe(true);
    expect(find(4).start).toBe('2026-03-02T14:00');
  });

  it('draws a new event over empty space, through onEventCreate, as one undo step', () => {
    const onEventCreate = vi.fn((c: { event: SchedulerEvent }) => {
      c.event.title = 'New';
      c.event.id = 99;
    });
    make({ onEventCreate });
    const cell = row(3).querySelector('.gn-sched')!;
    // from x 100 (05:00) to x 150 (07:30)
    drag(cell, 150);
    expect(onEventCreate).toHaveBeenCalledWith(
      expect.objectContaining({ source: 'drag', resourceId: '3' }),
    );
    expect(events).toHaveLength(5);
    expect(events[4]).toEqual({
      id: 99,
      resourceId: 3,
      title: 'New',
      start: '2026-03-02T05:00',
      end: '2026-03-02T07:30',
    });
    expect(boxesOf(3).map((b) => b.textContent)).toEqual(['New']);
    grid.undo();
    expect(events).toHaveLength(4);
    expect(boxesOf(3)).toHaveLength(0);
  });

  it('does nothing to the events when the column is not editable', () => {
    make({}, { editable: false });
    expect(box(1, 'Lunch').querySelector('[data-edge]')).toBeNull();
    drag(box(1, 'Lunch'), 160);
    expect(find(3).start).toBe('2026-03-02T12:00');
    drag(row(3).querySelector('.gn-sched')!, 200);
    expect(events).toHaveLength(4);
  });
});

describe('the keyboard', () => {
  it('goes into the row’s events with Enter, between them with arrows, out with Escape', () => {
    vi.useFakeTimers();
    make();
    grid.setFocusedCell(0, 'plan');
    expect(press('Enter').defaultPrevented).toBe(true);
    expect(box(1, 'Meeting').classList.contains('gn-sched-current')).toBe(true);
    expect(live()).toBe('Meeting 2 Mar 2026, 09:00–10:00, 1 of 3');
    expect(press('ArrowRight').defaultPrevented).toBe(true);
    expect(box(1, 'Review').classList.contains('gn-sched-current')).toBe(true);
    press('End');
    expect(live()).toBe('Lunch 2 Mar 2026, 12:00–13:00, 3 of 3');
    press('Escape');
    // out of the events: the arrows move the focus again
    expect(press('ArrowLeft').defaultPrevented).toBe(true);
    expect(grid.getFocusedCell()).toMatchObject({ colId: 'name' });
  });

  it('says so when a row has no events', () => {
    vi.useFakeTimers();
    make();
    grid.setFocusedCell(2, 'plan');
    press('Enter');
    expect(live()).toBe('No events');
  });

  it('moves the event with Alt+arrows, changes its end with Alt+Shift, as undo steps', () => {
    vi.useFakeTimers();
    make();
    grid.setFocusedCell(1, 'plan');
    expect(press('ArrowRight', { altKey: true }).defaultPrevented).toBe(true);
    expect(find(4)).toMatchObject({ start: '2026-03-02T14:15', end: '2026-03-02T15:15' });
    expect(live()).toBe('Call 2 Mar 2026, 14:15–15:15');
    press('ArrowRight', { altKey: true, shiftKey: true });
    expect(find(4).end).toBe('2026-03-02T15:30');
    press('ArrowLeft', { altKey: true });
    expect(find(4)).toMatchObject({ start: '2026-03-02T14:00', end: '2026-03-02T15:15' });
    grid.undo();
    grid.undo();
    expect(find(4)).toMatchObject({ start: '2026-03-02T14:15', end: '2026-03-02T15:15' });
  });

  it('moves the event to the row above or below with Alt+↑ / Alt+↓, the focus with it', () => {
    vi.useFakeTimers();
    make();
    grid.setFocusedCell(1, 'plan');
    press('ArrowDown', { altKey: true });
    expect(find(4).resourceId).toBe(3);
    expect(grid.getFocusedCell()).toMatchObject({ rowId: '3', colId: 'plan' });
    expect(live()).toBe('Call 2 Mar 2026, 14:00–15:00, Cy');
    // no row below the last: nothing moves, the key is still taken
    expect(press('ArrowDown', { altKey: true }).defaultPrevented).toBe(true);
    expect(find(4).resourceId).toBe(3);
    press('ArrowUp', { altKey: true });
    press('ArrowUp', { altKey: true });
    expect(find(4).resourceId).toBe(1);
  });

  it('removes the event with Delete, and goes on to the next', () => {
    vi.useFakeTimers();
    make();
    grid.setFocusedCell(0, 'plan');
    press('Enter');
    press('Delete');
    expect(events.map((e) => e.id)).toEqual([2, 3, 4]);
    expect(live()).toBe('Meeting 2 Mar 2026, 09:00–10:00, removed');
    expect(box(1, 'Review').classList.contains('gn-sched-current')).toBe(true);
    grid.undo();
    expect(events.map((e) => e.id)).toEqual([1, 2, 3, 4]);
  });

  it('calls onEventClick on Enter', () => {
    const onEventClick = vi.fn();
    make({ onEventClick });
    grid.setFocusedCell(1, 'plan');
    press('Enter');
    press('Enter');
    expect(onEventClick).toHaveBeenCalledWith(expect.objectContaining({ event: find(4) }));
  });

  it('leaves the keys alone when the column is not editable', () => {
    make({ editable: false });
    grid.setFocusedCell(1, 'plan');
    press('ArrowRight', { altKey: true });
    press('ArrowDown', { altKey: true });
    expect(find(4)).toMatchObject({ start: '2026-03-02T14:00', resourceId: 2 });
  });
});

describe('the event menu: every drag in one click', () => {
  const menuItems = () => [...document.querySelectorAll<HTMLElement>('.gn-menu [role="menuitem"]')];
  const choose = (label: string) => {
    const item = menuItems().find((i) => i.textContent?.includes(label));
    if (!item) throw new Error(`no item ${label}`);
    item.click();
  };
  const rightClick = (target: Element, clientX = 100) =>
    target.dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX, clientY: 10 }),
    );

  it('moves, resizes, moves to another row and deletes an event', () => {
    make();
    rightClick(box(2, 'Call'));
    expect(menuItems().map((i) => i.textContent)).toEqual(
      expect.arrayContaining([
        expect.stringContaining('Earlier'),
        expect.stringContaining('Later'),
        expect.stringContaining('Longer'),
        expect.stringContaining('Shorter'),
        expect.stringContaining('Move to Ann'),
        expect.stringContaining('Move to Cy'),
        expect.stringContaining('Delete event'),
      ]),
    );
    choose('Later');
    expect(find(4).start).toBe('2026-03-02T14:15');
    rightClick(box(2, 'Call'));
    choose('Longer');
    expect(find(4).end).toBe('2026-03-02T15:30');
    rightClick(box(2, 'Call'));
    choose('Move to Cy');
    expect(find(4).resourceId).toBe(3);
    rightClick(box(3, 'Call'));
    choose('Delete event');
    expect(events.map((e) => e.id)).toEqual([1, 2, 3]);
  });

  it('adds an event where empty space was right-clicked', () => {
    make();
    rightClick(row(3).querySelector('.gn-sched')!, 205); // 10:15
    choose('New event');
    expect(events[4]).toMatchObject({
      resourceId: 3,
      start: '2026-03-02T10:15',
      end: '2026-03-02T11:15',
    });
  });

  it('opens from the keyboard (Shift+F10) on the row or the event', () => {
    make();
    grid.setFocusedCell(2, 'plan');
    press('F10', { shiftKey: true });
    choose('New event');
    expect(events[4]).toMatchObject({ resourceId: 3, start: '2026-03-02T00:00' });
  });
});

describe('the scheduler API', () => {
  it('moves an event from code through onEventChange, as one undo step', () => {
    const onEventChange = vi.fn();
    make({ onEventChange });
    expect(
      grid.updateSchedulerEvent('plan', find(4), {
        start: new Date(2026, 2, 2, 16),
        end: new Date(2026, 2, 2, 17),
        resourceId: 1,
      }),
    ).toBe(true);
    expect(onEventChange).toHaveBeenCalledWith(expect.objectContaining({ source: 'api' }));
    expect(find(4)).toMatchObject({
      resourceId: 1,
      start: '2026-03-02T16:00',
      end: '2026-03-02T17:00',
    });
    expect(boxesOf(1)).toHaveLength(4);
    grid.undo();
    expect(find(4).resourceId).toBe(2);
  });

  it('draws a new list, or the same one changed in place', () => {
    make();
    grid.setSchedulerEvents('plan', []);
    expect(host.querySelectorAll('.gn-body .gn-sched-event')).toHaveLength(0);
    const list = bookings();
    grid.setSchedulerEvents('plan', list);
    list[3].start = '2026-03-02T06:00';
    grid.setSchedulerEvents('plan', list);
    expect(px(box(2, 'Call').style.left)).toBe(120);
    expect(grid.getSchedulerEvents('plan')).toBe(list);
  });
});

describe('scheduler columns in exports', () => {
  it('writes each row’s events as text in CSV and Excel', async () => {
    make();
    expect(grid.getCsv().split('\r\n')).toEqual([
      'Name,Plan',
      'Ann,Meeting 09:00–10:00; Review 09:30–11:00; Lunch 12:00–13:00',
      'Bob,Call 14:00–15:00',
      'Cy,',
    ]);
    const cells = await readXlsx(grid.getExcelBytes());
    expect(cells[2].slice(0, 2)).toEqual(['Bob', 'Call 14:00–15:00']);
  });

  it('names the dates when the events lie on more than one day', () => {
    make();
    events[3].start = '2026-03-03T14:00';
    events[3].end = '2026-03-03T15:00';
    expect(grid.getCsv().split('\r\n')[2]).toBe('Bob,"Call 3 Mar 2026, 14:00–15:00"');
  });
});

describe('review fixes', () => {
  it('grows a one-lane row to a lane height taller than the row', () => {
    make({ laneHeight: 44 });
    expect(px(row(2).style.height)).toBe(44);
    expect(px(row(3).style.height)).toBe(44);
    expect(px(row(1).style.height)).toBe(88);
  });

  it('leaves out an event whose time is no number, and draws the others', () => {
    make();
    grid.setSchedulerEvents('plan', [
      ...events,
      { id: 9, resourceId: 3, title: 'Broken', start: Number.NaN } as unknown as Booking,
      { id: 10, resourceId: 3, title: 'Far', start: 1e20 } as unknown as Booking,
    ]);
    expect(boxesOf(3)).toHaveLength(0);
    expect(px(box(2, 'Call').style.left)).toBe(280);
    expect(grid.getCsv().split('\r\n')[3]).toBe('Cy,');
  });

  it('writes nothing when the grid is destroyed during a drag', () => {
    make();
    const lunch = box(1, 'Lunch');
    pointer(lunch, 'pointerdown', 100);
    pointer(document, 'pointermove', 160);
    grid.destroy();
    expect(() => pointer(document, 'pointerup', 160)).not.toThrow();
    expect(find(3).start).toBe('2026-03-02T12:00');
  });

  it('does not draw the body twice a paint when the function returns a new array', () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    const list = bookings();
    const source = vi.fn(() => list.slice());
    grid = createGrid<Person>(host, {
      columns: [
        { field: 'name' },
        {
          colId: 'plan',
          renderer: 'scheduler',
          width: 480,
          scheduler: { events: source, ...DAY } as SchedulerOptions,
        },
      ],
      rowData: PEOPLE,
      getRowId: (r) => r.id,
    });
    expect(boxesOf(1)).toHaveLength(3);
    const renderer = (grid as any).core.renderer;
    const redraw = vi.spyOn(renderer, 'redrawBody');
    renderer.redrawBody();
    expect(redraw).toHaveBeenCalledTimes(1);
    // an event added to the app's list is still seen
    list.push({ id: 5, resourceId: 3, title: 'Late', start: '2026-03-02T18:00' });
    renderer.redrawBody();
    expect(boxesOf(3).map((b) => b.textContent)).toEqual(['Late']);
  });

  it('steps over the hour that summer time skips, in the direction asked', () => {
    const zone = process.env.TZ;
    process.env.TZ = 'Europe/Berlin';
    try {
      host = document.createElement('div');
      document.body.appendChild(host);
      // 29 March 2026: Berlin's clocks go from 02:00 to 03:00
      const list = [
        { id: 1, resourceId: 1, title: 'A', start: new Date(2026, 2, 29, 3) },
        {
          id: 2,
          resourceId: 2,
          title: 'B',
          start: new Date(2026, 2, 29, 1),
          end: new Date(2026, 2, 29, 1, 45),
        },
      ];
      grid = createGrid<Person>(host, {
        columns: [
          { field: 'name' },
          {
            colId: 'plan',
            renderer: 'scheduler',
            width: 480,
            scheduler: {
              events: list,
              from: '2026-03-29T00:00',
              to: '2026-03-30T00:00',
              now: false,
            } as SchedulerOptions,
          },
        ],
        rowData: PEOPLE,
        getRowId: (r) => r.id,
      });
      grid.setFocusedCell(0, 'plan');
      press('ArrowLeft', { altKey: true });
      expect(list[0].start).toEqual(new Date(2026, 2, 29, 1, 45));
      press('ArrowRight', { altKey: true });
      expect(list[0].start).toEqual(new Date(2026, 2, 29, 3));
      // an end one step before the skipped hour is made longer to 03:00, not to 03:15
      grid.setFocusedCell(1, 'plan');
      press('ArrowRight', { altKey: true, shiftKey: true });
      expect(list[1].end).toEqual(new Date(2026, 2, 29, 3));
      press('ArrowLeft', { altKey: true, shiftKey: true });
      expect(list[1].end).toEqual(new Date(2026, 2, 29, 1, 45));
    } finally {
      grid.destroy();
      if (zone === undefined) delete process.env.TZ;
      else process.env.TZ = zone;
    }
  });
});
