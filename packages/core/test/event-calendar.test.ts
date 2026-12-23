// The event calendar (gridnova/modules/calendar, createCalendar): its dates and layout, the
// month, week, day and agenda views, the header, keyboard, popovers, dragging and loading.
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createCalendar,
  type CalendarEvent,
  type CalendarEventChange,
  type EventCalendarHandle,
  type EventCalendarOptions,
} from '../src';
import { createCalendar as fromModule } from '../src/modules/calendar';
import {
  readEvent,
  stepDate,
  viewRange,
  viewTitle,
  weekStart,
  type Item,
} from '../src/features/calendar/dates';
import { placeDay, rowSegments } from '../src/features/calendar/layout';
import { vi as viText } from '../src/locales/vi';

interface Meeting extends CalendarEvent {
  room?: string;
}

let host: HTMLElement;
let cal: EventCalendarHandle<Meeting>;

afterEach(() => {
  cal?.destroy();
  host?.remove();
  vi.restoreAllMocks();
});

const EVENTS: Meeting[] = [
  { id: 1, title: 'Planning', start: '2026-03-02T09:00', end: '2026-03-02T10:30', room: 'A' },
  { id: 2, title: 'Trade fair', start: '2026-03-04', end: '2026-03-06', color: '#0a7' },
  { id: 3, title: 'Review', start: '2026-03-02T10:00', end: '2026-03-02T11:00' },
  { id: 4, title: 'Holiday', start: '2026-03-10', allDay: true },
];

function make(options: EventCalendarOptions<Meeting> = {}) {
  host = document.createElement('div');
  document.body.appendChild(host);
  cal = createCalendar<Meeting>(host, {
    locale: 'en-US',
    date: '2026-03-02',
    events: EVENTS.map((e) => ({ ...e })),
    ...options,
  });
  return cal;
}

const $ = <T extends Element = HTMLElement>(sel: string) =>
  host.querySelector<T & HTMLElement>(sel);
const $$ = (sel: string) => [...host.querySelectorAll<HTMLElement>(sel)];
const cell = (key: string) => $(`.gn-ec-day[data-day="${key}"]`)!;
const eventsOf = (key: string) => $$(`.gn-ec-event[data-event="${key}"]`);
const key = (el: Element, k: string, extra: KeyboardEventInit = {}) =>
  el.dispatchEvent(
    new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...extra }),
  );
const wait = (ms = 80) => new Promise((r) => setTimeout(r, ms));
const item = (start: Date, end: Date, id = 'x', allDay = false): Item =>
  ({ ev: { id, title: id, start }, key: id, start, end, allDay }) as Item;

function pointer(target: EventTarget, type: string, x: number, y: number) {
  const e = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: x,
    clientY: y,
    button: 0,
  });
  Object.defineProperty(e, 'pointerId', { value: 1 });
  target.dispatchEvent(e);
}

/**
 * A layout jsdom does not have: month cells 100 by 80 pixels from (0, 100), all-day cells 100
 * wide at y 150, time columns 100 wide from x 60, the day from y 200 (24 pixels a slot).
 */
function fakeLayout() {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    const box = (left: number, top: number, width: number, height: number) =>
      ({
        left,
        top,
        width,
        height,
        right: left + width,
        bottom: top + height,
        x: left,
        y: top,
      }) as DOMRect;
    if (this.classList.contains('gn-ec-day')) {
      const row = this.parentElement!;
      const r = [...row.parentElement!.children].indexOf(row);
      const c = [...row.children].indexOf(this);
      return box(c * 100, 100 + r * 80, 100, 80);
    }
    if (this.classList.contains('gn-ec-allday-cell')) {
      const c = [...this.parentElement!.querySelectorAll('.gn-ec-allday-cell')].indexOf(this);
      return box(60 + c * 100, 150, 100, 30);
    }
    if (this.classList.contains('gn-ec-col')) {
      const c = [...this.parentElement!.querySelectorAll('.gn-ec-col')].indexOf(this);
      return box(60 + c * 100, 200, 100, 48 * 24);
    }
    return box(0, 0, 800, 600);
  });
}

// ------------------------------------------------------------------ dates and layout

describe('dates', () => {
  const settings = { firstDay: 0, fixedWeeks: false, agendaDays: 7 };

  it('shows whole weeks of a month, from the first day of the week', () => {
    const sunday = viewRange('month', new Date(2026, 2, 15), settings);
    expect(sunday.start).toEqual(new Date(2026, 2, 1));
    expect(sunday.end).toEqual(new Date(2026, 3, 5)); // five weeks
    const monday = viewRange('month', new Date(2026, 2, 15), { ...settings, firstDay: 1 });
    expect(monday.start).toEqual(new Date(2026, 1, 23));
    expect(monday.end).toEqual(new Date(2026, 3, 6)); // six weeks
    const fixed = viewRange('month', new Date(2026, 1, 10), { ...settings, fixedWeeks: true });
    expect((fixed.end.getTime() - fixed.start.getTime()) / 864e5).toBeCloseTo(42, 0);
  });

  it('gives the week, the day and the agenda span', () => {
    expect(viewRange('week', new Date(2026, 2, 4), { ...settings, firstDay: 1 })).toEqual({
      start: new Date(2026, 2, 2),
      end: new Date(2026, 2, 9),
    });
    expect(viewRange('day', new Date(2026, 2, 4, 15), settings)).toEqual({
      start: new Date(2026, 2, 4),
      end: new Date(2026, 2, 5),
    });
    expect(viewRange('agenda', new Date(2026, 2, 4), { ...settings, agendaDays: 3 }).end).toEqual(
      new Date(2026, 2, 7),
    );
    expect(weekStart(new Date(2026, 2, 4), 6)).toEqual(new Date(2026, 1, 28));
  });

  it('steps by a month (to the last day of a shorter one), a week, a day or the agenda span', () => {
    expect(stepDate('month', new Date(2026, 0, 31), 1, 7)).toEqual(new Date(2026, 1, 28));
    expect(stepDate('week', new Date(2026, 2, 4), -1, 7)).toEqual(new Date(2026, 1, 25));
    expect(stepDate('day', new Date(2026, 2, 31), 1, 7)).toEqual(new Date(2026, 3, 1));
    expect(stepDate('agenda', new Date(2026, 2, 1), 1, 10)).toEqual(new Date(2026, 2, 11));
  });

  it('writes titles in the locale', () => {
    const d = new Date(2026, 2, 4);
    const r = viewRange('week', d, settings);
    expect(viewTitle('month', d, r, 'en-US')).toBe('March 2026');
    expect(viewTitle('day', d, r, 'en-US')).toBe('Wednesday, March 4, 2026');
    expect(viewTitle('week', d, r, 'en-US')).toMatch(/Mar 1.+7, 2026/);
    expect(viewTitle('month', d, r, 'vi-VN')).toMatch(/3/);
  });

  it('reads all-day events with an inclusive last day, timed ones with a default length', () => {
    const fair = readEvent({ id: 1, title: 'x', start: '2026-03-04', end: '2026-03-06' }, 60)!;
    expect(fair.allDay).toBe(true);
    expect(fair.end).toEqual(new Date(2026, 2, 7));
    const one = readEvent({ id: 2, title: 'x', start: new Date(2026, 2, 4) }, 60)!;
    expect(one.allDay).toBe(true);
    expect(one.end).toEqual(new Date(2026, 2, 5));
    const call = readEvent({ id: 3, title: 'x', start: '2026-03-04T09:15' }, 45)!;
    expect(call.allDay).toBe(false);
    expect(call.end).toEqual(new Date(2026, 2, 4, 10, 0));
    const forced = readEvent({ id: 4, title: 'x', start: '2026-03-04', allDay: false }, 30)!;
    expect(forced.allDay).toBe(false);
    expect(readEvent({ id: 5, title: 'x', start: 'not a date' }, 60)).toBeNull();
    // an end before the start: the default length
    const back = readEvent(
      { id: 6, title: 'x', start: '2026-03-04T09:00', end: '2026-03-04T08:00' },
      60,
    )!;
    expect(back.end).toEqual(new Date(2026, 2, 4, 10));
  });
});

describe('layout', () => {
  it('puts bars in the lowest free lane, longer ones first', () => {
    const start = new Date(2026, 2, 1);
    const long = item(new Date(2026, 2, 2), new Date(2026, 2, 6), 'long', true);
    const short = item(new Date(2026, 2, 3), new Date(2026, 2, 4), 'short', true);
    const later = item(new Date(2026, 2, 6), new Date(2026, 2, 7), 'later', true);
    const segs = rowSegments([short, later, long], start, 7);
    const by = Object.fromEntries(segs.map((s) => [s.item.key, s]));
    expect(by.long).toMatchObject({ col: 1, span: 4, lane: 0, head: true, tail: true });
    expect(by.short).toMatchObject({ col: 2, span: 1, lane: 1 });
    expect(by.later).toMatchObject({ col: 5, span: 1, lane: 0 });
  });

  it('cuts a bar at the edges of a week', () => {
    const start = new Date(2026, 2, 8);
    const across = item(new Date(2026, 2, 5), new Date(2026, 2, 18), 'a', true);
    const [s] = rowSegments([across], start, 7);
    expect(s).toMatchObject({ col: 0, span: 7, head: false, tail: false });
  });

  it('shares the width between events that overlap, directly or through others', () => {
    const day = new Date(2026, 2, 2);
    const at = (h: number, m = 0) => new Date(2026, 2, 2, h, m);
    const placed = placeDay(
      [
        item(at(9), at(10), 'a'),
        item(at(9, 30), at(11), 'b'),
        item(at(10), at(10, 30), 'c'),
        item(at(13), at(14), 'd'),
      ],
      day,
      0,
      1440,
    );
    const by = Object.fromEntries(placed.map((p) => [p.item.key, p]));
    expect(by.a).toMatchObject({ col: 0, cols: 2, top: 540, bottom: 600 });
    expect(by.b).toMatchObject({ col: 1, cols: 2 });
    expect(by.c).toMatchObject({ col: 0, cols: 2 });
    expect(by.d).toMatchObject({ col: 0, cols: 1 });
  });

  it('splits an event over midnight between the two days, and clips it to the hours shown', () => {
    const late = item(new Date(2026, 2, 2, 22), new Date(2026, 2, 3, 2), 'late');
    const first = placeDay([late], new Date(2026, 2, 2), 0, 1440)[0]!;
    expect(first).toMatchObject({ top: 1320, bottom: 1440, head: true, tail: false });
    const second = placeDay([late], new Date(2026, 2, 3), 0, 1440)[0]!;
    expect(second).toMatchObject({ top: 0, bottom: 120, head: false, tail: true });
    expect(placeDay([late], new Date(2026, 2, 3), 480, 1080)).toEqual([]);
  });
});

// ------------------------------------------------------------------ views

describe('month view', () => {
  it('is an ARIA grid of day cells, with the week starting as the locale says', () => {
    make();
    expect(fromModule).toBe(createCalendar);
    const grid = $('.gn-ec-month')!;
    expect(grid.getAttribute('role')).toBe('grid');
    expect($$('.gn-ec-dow-cell').map((c) => c.textContent)).toEqual([
      'Sun',
      'Mon',
      'Tue',
      'Wed',
      'Thu',
      'Fri',
      'Sat',
    ]);
    expect($$('[role="row"]').length).toBe(6); // the weekdays and five weeks
    expect($$('[role="gridcell"]').length).toBe(35);
    expect($('.gn-ec-title')!.textContent).toBe('March 2026');
    expect(cell('2026-03-02').tabIndex).toBe(0);
    expect(cell('2026-03-03').tabIndex).toBe(-1);
    expect(cell('2026-03-02').getAttribute('aria-label')).toBe('Monday, March 2, 2026, 2 events');
    expect(cell('2026-04-01').classList.contains('gn-ec-other')).toBe(true);
    cal.setOptions({ firstDay: 1 });
    expect($$('.gn-ec-dow-cell')[0]!.textContent).toBe('Mon');
    cal.setOptions({ locale: 'de-DE', firstDay: undefined });
    expect($$('.gn-ec-dow-cell')[0]!.textContent).toMatch(/^Mo/);
  });

  it('draws a multi-day event once per week, across its days', () => {
    make();
    const fair = eventsOf('2');
    expect(fair).toHaveLength(1);
    expect(fair[0]!.closest('.gn-ec-day')!.getAttribute('data-day')).toBe('2026-03-04');
    expect(fair[0]!.style.width).toContain('300%');
    expect(fair[0]!.style.getPropertyValue('--gn-ec-event')).toBe('#0a7');
    expect(fair[0]!.getAttribute('aria-label')).toMatch(
      /^Trade fair, Wednesday, March 4\s–\sFriday, March 6, 2026, All day$/,
    );
    // across a week's end: a piece in each week
    cal.addEvent({ id: 9, title: 'Long', start: '2026-03-06', end: '2026-03-09' });
    const long = eventsOf('9');
    expect(long).toHaveLength(2);
    expect(long[0]!.classList.contains('gn-ec-cont-after')).toBe(true);
    expect(long[1]!.classList.contains('gn-ec-cont-before')).toBe(true);
  });

  it('shows timed events with their time, and names them with date and time', () => {
    make();
    const planning = eventsOf('1')[0]!;
    expect(planning.classList.contains('gn-ec-event-timed')).toBe(true);
    expect(planning.querySelector('.gn-ec-event-time')!.textContent).toBe('9:00 AM');
    expect(planning.getAttribute('aria-label')).toMatch(
      /^9:00\sAM Planning, Monday, March 2, 2026, 9:00\s?–\s?10:30\sAM$/,
    );
    expect(planning.tabIndex).toBe(-1);
  });

  it('lists the events a cell cannot show under "+N more", in a popover', () => {
    const many: Meeting[] = Array.from({ length: 5 }, (_, i) => ({
      id: 100 + i,
      title: `Call ${i}`,
      start: `2026-03-12T0${i + 1}:00`,
    }));
    make({ events: many, dayMaxEvents: 2 });
    const day = cell('2026-03-12');
    expect(day.querySelectorAll('.gn-ec-event')).toHaveLength(2);
    const more = day.querySelector<HTMLButtonElement>('.gn-ec-more')!;
    expect(more.textContent).toBe('+3 more');
    expect(more.getAttribute('aria-label')).toBe(
      '+3 more, Show all events on Thursday, March 12, 2026',
    );
    more.click();
    const pop = $('.gn-ec-popover')!;
    expect(pop.getAttribute('role')).toBe('dialog');
    expect(pop.querySelector('.gn-ec-pop-title')!.textContent).toBe('Thursday, March 12, 2026');
    expect(pop.querySelectorAll('.gn-ec-event')).toHaveLength(5);
    expect(document.activeElement).toBe(pop.querySelector('.gn-ec-event'));
    key(document.activeElement!, 'Escape');
    expect($('.gn-ec-popover')).toBeNull();
    expect(document.activeElement).toBe(cell('2026-03-12'));
  });
});

describe('header', () => {
  it('moves through months, goes to today and switches views', () => {
    const ranges: string[] = [];
    make({ onRangeChange: (r) => ranges.push(`${r.view} ${r.title}`) });
    expect(ranges).toEqual(['month March 2026']);
    $('.gn-ec-next')!.click();
    expect($('.gn-ec-title')!.textContent).toBe('April 2026');
    $('.gn-ec-prev')!.click();
    $('.gn-ec-prev')!.click();
    expect(cal.range.title).toBe('February 2026');
    const views = $$('.gn-ec-view');
    expect(views.map((v) => v.textContent)).toEqual(['Month', 'Week', 'Day', 'Agenda']);
    expect(views[0]!.getAttribute('aria-pressed')).toBe('true');
    views[1]!.click();
    expect(cal.view).toBe('week');
    expect($$('.gn-ec-view')[1]!.getAttribute('aria-pressed')).toBe('true');
    // the focus stays on the button pressed, though the header is drawn again
    $$('.gn-ec-view')[2]!.focus();
    $$('.gn-ec-view')[2]!.click();
    expect(document.activeElement).toBe($$('.gn-ec-view')[2]);
    $('.gn-ec-today')!.click();
    const today = new Date();
    expect(cal.date.toDateString()).toBe(
      new Date(today.getFullYear(), today.getMonth(), today.getDate()).toDateString(),
    );
    expect(ranges[1]).toBe('month April 2026');
    expect($('.gn-ec-prev')!.getAttribute('aria-label')).toBe('Previous');
  });

  it('can be hidden, offer fewer views, and take texts of another language', () => {
    make({ header: false });
    expect($('.gn-ec-header')!.hidden).toBe(true);
    cal.setOptions({
      header: true,
      views: ['week', 'agenda'],
      localeText: viText,
      locale: 'vi-VN',
    });
    expect($$('.gn-ec-view').map((v) => v.textContent)).toEqual(['Tuần', 'Lịch trình']);
    expect($('.gn-ec-today')!.textContent).toBe('Hôm nay');
    cal.setOptions({ views: [] });
    expect($('.gn-ec-views')).toBeNull();
  });
});

describe('week and day views', () => {
  it('lays out the all-day row and the time grid, overlapping events side by side', () => {
    make({ view: 'week', firstDay: 1 });
    expect($$('.gn-ec-colhead')).toHaveLength(7);
    expect($('.gn-ec-colhead')!.getAttribute('aria-label')).toBe('2 Mon, Monday, March 2, 2026');
    const fair = eventsOf('2')[0]!;
    expect(fair.closest('.gn-ec-allday-days')).not.toBeNull();
    expect(fair.style.width).toMatch(/42\.857/); // three of seven days
    const planning = eventsOf('1')[0]!;
    const review = eventsOf('3')[0]!;
    expect(planning.closest('.gn-ec-col')!.getAttribute('data-day')).toBe('2026-03-02');
    // 9:00 at 24 pixels a half hour
    expect(planning.style.top).toBe('432px');
    expect(planning.style.width).toBe('calc(50% - 2px)');
    expect(review.style.insetInlineStart).toBe('50%');
    expect(planning.querySelector('.gn-ec-event-time')!.textContent).toMatch(
      /9:00\s?–\s?10:30\sAM/,
    );
    // working hours: 9 to 17 on weekdays, the rest shaded; the weekend all shaded
    const monday = $('.gn-ec-col[data-day="2026-03-02"]')!;
    expect(monday.querySelectorAll('.gn-ec-off')).toHaveLength(2);
    const sunday = $('.gn-ec-col[data-day="2026-03-08"]')!;
    expect(sunday.querySelectorAll('.gn-ec-off')).toHaveLength(1);
    cal.setOptions({ businessHours: false });
    expect($$('.gn-ec-off')).toHaveLength(0);
  });

  it('shows the hours asked for, with slots of the size asked for', () => {
    make({ view: 'day', dayStartHour: 8, dayEndHour: 18, slotMinutes: 15, slotHeight: 10 });
    expect($('.gn-ec-tg-body')!.style.height).toBe(`${40 * 10}px`);
    // 9:00 is four slots after 8:00
    expect(eventsOf('1')[0]!.style.top).toBe('40px');
    expect($$('.gn-ec-time')).toHaveLength(10);
    expect($('.gn-ec-colhead')!.hasAttribute('disabled')).toBe(true);
  });

  it("draws the current time in today's column, and goes to a day from its head", () => {
    make({ view: 'week', date: new Date() });
    const now = $('.gn-ec-now')!;
    expect(now).not.toBeNull();
    expect(now.closest('.gn-ec-col')!.classList.contains('gn-ec-today')).toBe(true);
    expect(now.getAttribute('aria-label')).toMatch(/^Current time, /);
    cal.setOptions({ nowIndicator: false });
    expect($('.gn-ec-now')).toBeNull();
    const head = $$('.gn-ec-colhead')[2]!;
    const day = head.dataset.goto!;
    head.click();
    expect(cal.view).toBe('day');
    expect(cal.range.start.getDate()).toBe(Number(day.slice(8)));
  });

  it('scrolls to the start hour', () => {
    make({ view: 'week', scrollToHour: 7 });
    expect($('.gn-ec-scroll')!.scrollTop).toBe(14 * 24);
  });
});

describe('agenda view', () => {
  it('lists the days with events, as headings and lists of buttons', () => {
    make({ view: 'agenda', date: '2026-03-02', agendaDays: 5 });
    const days = $$('.gn-ec-agenda-day');
    expect(days.map((d) => d.dataset.day)).toEqual([
      '2026-03-02',
      '2026-03-04',
      '2026-03-05',
      '2026-03-06',
    ]);
    expect(days[0]!.querySelector('h3')!.textContent).toBe('Monday, March 2, 2026');
    const first = days[0]!.querySelectorAll('li .gn-ec-event');
    expect(first).toHaveLength(2);
    expect(first[0]!.querySelector('.gn-ec-event-time')!.textContent).toMatch(/9:00/);
    expect(days[1]!.querySelector('.gn-ec-event-time')!.textContent).toBe('All day');
    expect(cal.range.title).toMatch(/Mar 2.+6, 2026/);
    cal.next();
    expect(cal.range.start).toEqual(new Date(2026, 2, 7));
    cal.setDate('2027-01-01');
    expect($('.gn-ec-empty')!.textContent).toBe('No events');
  });
});

// ------------------------------------------------------------------ keyboard

describe('keyboard', () => {
  it('moves the day focus with arrows, Home / End and the month with PageUp / PageDown', () => {
    make();
    const start = cell('2026-03-02');
    start.focus();
    key(start, 'ArrowRight');
    expect(document.activeElement).toBe(cell('2026-03-03'));
    key(document.activeElement!, 'ArrowDown');
    expect(document.activeElement).toBe(cell('2026-03-10'));
    expect(cell('2026-03-10').tabIndex).toBe(0);
    expect(cell('2026-03-02').tabIndex).toBe(-1);
    key(document.activeElement!, 'End');
    expect(document.activeElement).toBe(cell('2026-03-14'));
    key(document.activeElement!, 'Home');
    expect(document.activeElement).toBe(cell('2026-03-08'));
    key(document.activeElement!, 'PageDown');
    expect(cal.range.title).toBe('April 2026');
    expect(document.activeElement).toBe(cell('2026-04-08'));
    key(document.activeElement!, 'PageUp', { shiftKey: true });
    expect(cal.range.title).toBe('April 2025');
    // into the next month: it is shown
    cal.setDate('2026-03-31');
    cell('2026-03-31').focus();
    key(document.activeElement!, 'ArrowRight');
    expect(cal.range.title).toBe('April 2026');
    expect(document.activeElement).toBe(cell('2026-04-01'));
  });

  it('swaps left and right on a right-to-left page', () => {
    make({ rtl: true });
    expect(cal.element.dir).toBe('rtl');
    expect(cal.element.classList.contains('gn-ec-rtl')).toBe(true);
    cell('2026-03-02').focus();
    key(document.activeElement!, 'ArrowLeft');
    expect(document.activeElement).toBe(cell('2026-03-03'));
  });

  it("opens the day's events with Enter, and an event's popover from there", () => {
    const clicks: string[] = [];
    make({ onEventClick: (e) => clicks.push(e.title) });
    cell('2026-03-02').focus();
    key(document.activeElement!, 'Enter');
    const list = $$('.gn-ec-popover .gn-ec-event');
    expect(list.map((b) => b.querySelector('.gn-ec-event-title')!.textContent)).toEqual([
      'Planning',
      'Review',
    ]);
    list[1]!.click();
    expect(clicks).toEqual(['Review']);
    const pop = $('.gn-ec-popover')!;
    expect(pop.querySelector('.gn-ec-pop-title')!.textContent).toBe('Review');
    expect(pop.querySelector('.gn-ec-pop-when')!.textContent).toMatch(/March 2, 2026, 10:00/);
    key(pop, 'Escape');
    expect(document.activeElement).toBe(cell('2026-03-02'));
  });

  it('selects days with Shift+arrows and Space', () => {
    const selected: string[] = [];
    make({ onSelect: (s) => selected.push(`${s.start.getDate()}-${s.end.getDate()} ${s.allDay}`) });
    cell('2026-03-03').focus();
    key(document.activeElement!, 'ArrowRight', { shiftKey: true });
    key(document.activeElement!, 'ArrowRight', { shiftKey: true });
    expect($$('.gn-ec-day[aria-selected="true"]').map((c) => c.dataset.day)).toEqual([
      '2026-03-03',
      '2026-03-04',
      '2026-03-05',
    ]);
    key(document.activeElement!, ' ');
    expect(selected).toEqual(['3-5 true']); // the last day, as CalendarEvent.end reads it
    key(document.activeElement!, 'Escape');
    expect($$('.gn-ec-day[aria-selected="true"]')).toHaveLength(0);
    // a single day
    key(document.activeElement!, ' ');
    expect(selected[1]).toBe('5-5 true');
  });

  it('moves and resizes a focused event with Alt+arrows, and announces it', async () => {
    const changes: CalendarEventChange<Meeting>[] = [];
    make({ view: 'week', firstDay: 1, onEventChange: (c) => void changes.push(c) });
    const planning = eventsOf('1')[0]!;
    planning.focus();
    key(planning, 'ArrowDown', { altKey: true });
    expect(changes[0]).toMatchObject({ kind: 'move', source: 'keyboard' });
    expect(changes[0]!.start).toEqual(new Date(2026, 2, 2, 9, 30));
    expect(changes[0]!.event.room).toBe('A');
    expect(cal.getEvent(1)!.end).toEqual(new Date(2026, 2, 2, 11, 0));
    // the focus follows the event
    expect((document.activeElement as HTMLElement).dataset.event).toBe('1');
    key(document.activeElement!, 'ArrowRight', { altKey: true });
    expect(cal.getEvent(1)!.start).toEqual(new Date(2026, 2, 3, 9, 30));
    key(document.activeElement!, 'ArrowDown', { altKey: true, shiftKey: true });
    expect(changes[2]).toMatchObject({ kind: 'resize' });
    expect(cal.getEvent(1)!.end).toEqual(new Date(2026, 2, 3, 11, 30));
    await wait();
    expect($('.gn-live')!.textContent).toMatch(/^Planning changed to Tuesday, March 3, 2026, 9:30/);
  });

  it('keeps an event where it was when onEventChange refuses', async () => {
    make({ view: 'week', firstDay: 1, onEventChange: () => false });
    const planning = eventsOf('1')[0]!;
    planning.focus();
    key(planning, 'ArrowDown', { altKey: true });
    expect(cal.getEvent(1)!.start).toBe('2026-03-02T09:00');
    await wait();
    expect($('.gn-live')!.textContent).toBe('Planning was not changed');
  });

  it('moves an all-day event by days, and a week with up and down in the month view', () => {
    make({ view: 'month', onEventChange: () => true });
    cell('2026-03-02').focus();
    key(document.activeElement!, 'Enter');
    // the day's popover has the events as buttons; take the Trade fair from its own day
    key(document.activeElement!, 'Escape');
    cal.setDate('2026-03-04');
    const fair = eventsOf('2')[0]!;
    fair.focus();
    key(fair, 'ArrowDown', { altKey: true });
    expect(cal.getEvent(2)).toMatchObject({ allDay: true });
    expect(cal.getEvent(2)!.start).toEqual(new Date(2026, 2, 11));
    expect(cal.getEvent(2)!.end).toEqual(new Date(2026, 2, 13));
  });
});

// ------------------------------------------------------------------ popover

describe('event popover', () => {
  it('opens on a press and moves the event with its buttons (a single-pointer way)', () => {
    const changes: CalendarEventChange<Meeting>[] = [];
    make({ view: 'week', firstDay: 1, onEventChange: (c) => void changes.push(c) });
    eventsOf('1')[0]!.click();
    const pop = $('.gn-ec-popover')!;
    const buttons = [...pop.querySelectorAll<HTMLButtonElement>('.gn-ec-pop-actions button')];
    expect(buttons.map((b) => b.textContent)).toEqual([
      'Move earlier',
      'Move later',
      'Move to the previous day',
      'Move to the next day',
      'End earlier',
      'End later',
    ]);
    expect(document.activeElement).toBe(buttons[0]);
    buttons[1]!.click();
    expect(changes[0]).toMatchObject({ kind: 'move', source: 'popover' });
    expect(cal.getEvent(1)!.start).toEqual(new Date(2026, 2, 2, 9, 30));
    // the popover stays, with the focus on the same button
    expect(document.activeElement!.textContent).toBe('Move later');
    $('[data-pop="next-day"]')!.click();
    expect(cal.getEvent(1)!.start).toEqual(new Date(2026, 2, 3, 9, 30));
    $('[data-pop="end-later"]')!.click();
    expect(cal.getEvent(1)!.end).toEqual(new Date(2026, 2, 3, 11, 30));
    $('[data-pop="close"]')!.click();
    expect($('.gn-ec-popover')).toBeNull();
  });

  it('stays shut when onEventClick prevents the default, or with eventPopover: false', () => {
    make({ onEventClick: (_e, dom) => dom.preventDefault() });
    eventsOf('1')[0]!.click();
    expect($('.gn-ec-popover')).toBeNull();
    cal.setOptions({ onEventClick: undefined, eventPopover: false });
    eventsOf('1')[0]!.click();
    expect($('.gn-ec-popover')).toBeNull();
  });

  it('has no move buttons for an event that cannot be edited', () => {
    make({ events: [{ ...EVENTS[0]!, editable: false }] });
    eventsOf('1')[0]!.click();
    expect($('.gn-ec-pop-actions')).toBeNull();
    cal.setOptions({ events: [EVENTS[0]!], editable: false });
    eventsOf('1')[0]!.click();
    expect($('.gn-ec-pop-actions')).toBeNull();
  });
});

// ------------------------------------------------------------------ pointer

describe('dragging', () => {
  it('moves an event by days in the month view', () => {
    fakeLayout();
    const changes: CalendarEventChange<Meeting>[] = [];
    make({ onEventChange: (c) => void changes.push(c) });
    // Planning is on Monday March 2: row 0, column 1
    const planning = eventsOf('1')[0]!;
    pointer(planning, 'pointerdown', 150, 140);
    pointer(document, 'pointermove', 350, 220); // Wednesday of the next week
    expect(eventsOf('1')[0]!.classList.contains('gn-ec-dragging')).toBe(true);
    expect(cell('2026-03-11').querySelector('[data-event="1"]')).not.toBeNull();
    pointer(document, 'pointerup', 350, 220);
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ kind: 'move', source: 'pointer' });
    expect(changes[0]!.start).toEqual(new Date(2026, 2, 11, 9, 0));
    expect(changes[0]!.end).toEqual(new Date(2026, 2, 11, 10, 30));
  });

  it('cancels a drag with Escape', async () => {
    fakeLayout();
    const onEventChange = vi.fn();
    make({ onEventChange });
    pointer(eventsOf('1')[0]!, 'pointerdown', 150, 140);
    pointer(document, 'pointermove', 350, 220);
    key(document.body, 'Escape');
    pointer(document, 'pointerup', 350, 220);
    expect(onEventChange).not.toHaveBeenCalled();
    expect(cell('2026-03-02').querySelector('[data-event="1"]')).not.toBeNull();
    await wait();
    expect($('.gn-live')!.textContent).toBe('Move cancelled');
  });

  it('resizes an all-day event by its end', () => {
    fakeLayout();
    make();
    // the fair covers March 4 to 6 (columns 3 to 5 of row 0); its end handle
    const handle = eventsOf('2')[0]!.querySelector('.gn-ec-resize')!;
    pointer(handle, 'pointerdown', 550, 140);
    pointer(document, 'pointermove', 650, 140);
    pointer(document, 'pointerup', 650, 140);
    expect(cal.getEvent(2)!.start).toEqual(new Date(2026, 2, 4));
    expect(cal.getEvent(2)!.end).toEqual(new Date(2026, 2, 7));
  });

  it('moves a timed event by slots and across days in the week view, and resizes it', () => {
    fakeLayout();
    make({ view: 'week', firstDay: 1 });
    // Planning: Monday (column 0) at 9:00, y = 200 + 18 slots * 24
    const y9 = 200 + 18 * 24;
    pointer(eventsOf('1')[0]!, 'pointerdown', 100, y9 + 5);
    pointer(document, 'pointermove', 300, y9 + 5 + 48); // Wednesday, an hour later
    pointer(document, 'pointerup', 300, y9 + 5 + 48);
    expect(cal.getEvent(1)!.start).toEqual(new Date(2026, 2, 4, 10, 0));
    expect(cal.getEvent(1)!.end).toEqual(new Date(2026, 2, 4, 11, 30));
    const handle = eventsOf('1')[0]!.querySelector('.gn-ec-resize')!;
    const y1130 = 200 + 23 * 24;
    pointer(handle, 'pointerdown', 300, y1130 - 2);
    pointer(document, 'pointermove', 300, y1130 + 24 * 2 + 3);
    pointer(document, 'pointerup', 300, y1130 + 24 * 2 + 3);
    // the end follows to the end of the slot under the pointer (12:30 to 13:00)
    expect(cal.getEvent(1)!.end).toEqual(new Date(2026, 2, 4, 13, 0));
  });

  it('does not drag events that cannot be edited', () => {
    fakeLayout();
    const onEventChange = vi.fn();
    make({ editable: false, onEventChange });
    pointer(eventsOf('1')[0]!, 'pointerdown', 150, 140);
    pointer(document, 'pointermove', 350, 220);
    pointer(document, 'pointerup', 350, 220);
    expect(onEventChange).not.toHaveBeenCalled();
    expect($('.gn-ec-resize')).toBeNull();
  });

  it('selects days in the month view and slots in the time grid', () => {
    fakeLayout();
    const selected: Array<{ start: Date; end: Date; allDay: boolean }> = [];
    make({ onSelect: (s) => selected.push(s) });
    pointer(cell('2026-03-17'), 'pointerdown', 250, 300);
    pointer(document, 'pointermove', 450, 300);
    expect($$('.gn-ec-day.gn-ec-selected')).toHaveLength(3);
    pointer(document, 'pointerup', 450, 300);
    expect(selected[0]).toMatchObject({
      start: new Date(2026, 2, 17),
      end: new Date(2026, 2, 19),
      allDay: true,
    });
    // a press without a drag: that day
    pointer(cell('2026-03-25'), 'pointerdown', 350, 340);
    pointer(document, 'pointerup', 350, 340);
    expect(selected[1]).toMatchObject({ start: new Date(2026, 2, 25), end: new Date(2026, 2, 25) });
    cal.setView('day');
    const col = $('.gn-ec-col')!;
    pointer(col, 'pointerdown', 100, 200 + 28 * 24 + 1); // 14:00
    pointer(document, 'pointermove', 100, 200 + 30 * 24 + 1); // 15:00
    expect($('.gn-ec-selection')).not.toBeNull();
    pointer(document, 'pointerup', 100, 200 + 30 * 24 + 1);
    expect(selected[2]).toMatchObject({
      start: new Date(2026, 2, 2, 14, 0),
      end: new Date(2026, 2, 2, 15, 30),
      allDay: false,
      view: 'day',
    });
    cal.setOptions({ selectable: false });
    pointer($('.gn-ec-col')!, 'pointerdown', 100, 300);
    pointer(document, 'pointerup', 100, 300);
    expect(selected).toHaveLength(3);
  });
});

// ------------------------------------------------------------------ data

describe('events and loading', () => {
  it('adds, updates, removes and replaces events', () => {
    make();
    cal.addEvent({ id: 'n', title: 'New', start: '2026-03-20' });
    expect(eventsOf('n')).toHaveLength(1);
    expect(cal.updateEvent('n', { title: 'Renamed' })!.title).toBe('Renamed');
    expect(eventsOf('n')[0]!.textContent).toContain('Renamed');
    expect(cal.updateEvent('none', { title: 'x' })).toBeUndefined();
    expect(cal.removeEvent('n')).toBe(true);
    expect(cal.removeEvent('n')).toBe(false);
    expect(eventsOf('n')).toHaveLength(0);
    cal.setEvents([{ id: 7, title: 'Only', start: '2026-03-05T08:00' }]);
    expect(cal.getEvents().map((e) => e.id)).toEqual([7]);
    expect($$('.gn-ec-event')).toHaveLength(1);
    // an event without a title is named so
    cal.setEvents([{ id: 8, title: '', start: '2026-03-05' }]);
    expect($('.gn-ec-event')!.getAttribute('aria-label')).toMatch(/^Untitled event, /);
  });

  it('fetches the events of the days on screen, dropping answers a newer fetch overtook', async () => {
    const asked: string[] = [];
    const answers: Array<(events: Meeting[]) => void> = [];
    make({
      events: undefined,
      loadEvents: ({ start, end }) => {
        asked.push(`${start.toDateString()} - ${end.toDateString()}`);
        return new Promise<Meeting[]>((resolve) => answers.push(resolve));
      },
    });
    expect(asked).toEqual(['Sun Mar 01 2026 - Sun Apr 05 2026']);
    expect($('.gn-ec-status')!.textContent).toBe('Loading events…');
    expect($('.gn-ec-body')!.getAttribute('aria-busy')).toBe('true');
    cal.next();
    expect(asked).toHaveLength(2);
    answers[1]!([{ id: 1, title: 'April thing', start: '2026-04-10' }]);
    await wait(0);
    answers[0]!([{ id: 2, title: 'Stale', start: '2026-03-10' }]);
    await wait(0);
    expect(cal.getEvents().map((e) => e.title)).toEqual(['April thing']);
    expect($('.gn-ec-status')!.hidden).toBe(true);
    expect($('.gn-ec-body')!.hasAttribute('aria-busy')).toBe(false);
    // the same days again: no fetch, unless asked for
    cal.setView('month');
    expect(asked).toHaveLength(2);
    const again = cal.refetch();
    expect(asked).toHaveLength(3);
    answers[2]!([]);
    await again;
    expect(cal.getEvents()).toEqual([]);
  });

  it('tells about a failed fetch and keeps the events it had', async () => {
    const onLoadError = vi.fn();
    let fail = false;
    make({
      events: undefined,
      onLoadError,
      loadEvents: () => (fail ? Promise.reject(new Error('down')) : [EVENTS[0]!]),
    });
    await wait(0);
    expect(cal.getEvents()).toHaveLength(1);
    fail = true;
    await cal.refetch();
    expect(onLoadError).toHaveBeenCalledWith(expect.any(Error));
    expect($('.gn-ec-status')!.textContent).toBe('Events could not be loaded');
    expect(cal.getEvents()).toHaveLength(1);
  });

  it('follows the theme, the height and gives the element back on destroy', () => {
    make({ theme: 'gn-theme-dark' });
    expect(cal.element.classList.contains('gn-root')).toBe(true);
    expect(cal.element.classList.contains('gn-theme-dark')).toBe(true);
    expect(host.style.height).toBe('600px');
    cal.setOptions({ theme: 'gn-theme-paper', height: 400 });
    expect(cal.element.classList.contains('gn-theme-dark')).toBe(false);
    expect(cal.element.classList.contains('gn-theme-paper')).toBe(true);
    expect(host.style.height).toBe('400px');
    expect(cal.element.getAttribute('aria-label')).toBe('Calendar');
    cal.destroy();
    expect(host.children).toHaveLength(0);
    expect(host.style.height).toBe('');
    cal.destroy();
  });

  it('adds classes of the app to events', () => {
    make({ eventClass: (e) => (e.room ? `room-${e.room}` : undefined) });
    expect(eventsOf('1')[0]!.classList.contains('room-A')).toBe(true);
    expect(eventsOf('3')[0]!.className).not.toContain('room-');
  });
});

// ------------------------------------------------------------------ review fixes

describe('edge cases', () => {
  const TZ = process.env.TZ;
  afterEach(() => {
    process.env.TZ = TZ ?? '';
    if (TZ === undefined) Reflect.deleteProperty(process.env, 'TZ');
  });

  it('hands onSelect an all-day end that addEvent reads as the same days', () => {
    fakeLayout();
    make({
      events: [],
      onSelect: ({ start, end, allDay }) =>
        cal.addEvent({ id: 'new', title: 'New', start, end, allDay }),
    });
    pointer(cell('2026-03-17'), 'pointerdown', 250, 300);
    pointer(document, 'pointermove', 450, 300);
    pointer(document, 'pointerup', 450, 300);
    // March 17 to 19 selected: the new event covers those three days, not a fourth
    expect(
      cell('2026-03-17').querySelector<HTMLElement>('[data-event="new"]')!.style.width,
    ).toContain('300%');
    expect(cal.getEvent('new')!.end).toEqual(new Date(2026, 2, 19));
  });

  it('puts slots at their wall-clock time on a day summer time starts', () => {
    process.env.TZ = 'Europe/Berlin';
    fakeLayout();
    const selected: Array<{ start: Date; end: Date }> = [];
    const changes: CalendarEventChange<Meeting>[] = [];
    make({
      view: 'day',
      date: '2026-03-29',
      events: [
        {
          id: 9,
          title: 'Brunch',
          start: new Date(2026, 2, 29, 10),
          end: new Date(2026, 2, 29, 11),
        },
      ],
      onSelect: (s) => selected.push(s),
      onEventChange: (c) => void changes.push(c),
    });
    const col = $('.gn-ec-col')!;
    pointer(col, 'pointerdown', 100, 200 + 28 * 24 + 1); // 14:00
    pointer(document, 'pointermove', 100, 200 + 30 * 24 + 1); // 15:00
    pointer(document, 'pointerup', 100, 200 + 30 * 24 + 1);
    expect(selected[0]!.start).toEqual(new Date(2026, 2, 29, 14, 0));
    expect(selected[0]!.end).toEqual(new Date(2026, 2, 29, 15, 30));
    // dragging Brunch from 10:00 to 12:00
    pointer(eventsOf('9')[0]!, 'pointerdown', 100, 200 + 20 * 24 + 5);
    pointer(document, 'pointermove', 100, 200 + 24 * 24 + 5);
    pointer(document, 'pointerup', 100, 200 + 24 * 24 + 5);
    expect(changes[0]!.start).toEqual(new Date(2026, 2, 29, 12, 0));
  });

  it('falls back to the month view for a view name it does not know', () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    expect(() => {
      cal = createCalendar<Meeting>(host, {
        locale: 'en-US',
        date: '2026-03-02',
        view: 'list' as never,
        views: ['month', 'timeline' as never, 'week'],
      });
    }).not.toThrow();
    expect(cal.view).toBe('month');
    expect($('.gn-ec-month')).not.toBeNull();
    expect($$('.gn-ec-view')).toHaveLength(2);
    cal.setOptions({ view: 'bogus' as never });
    expect(cal.view).toBe('month');
  });

  it('opens the popover of an event whose id holds quotes and line breaks', () => {
    make({ view: 'week', events: [{ id: 'a"b\nc\\d', title: 'Odd', start: '2026-03-03T09:00' }] });
    const ev = $('.gn-ec-event')!;
    expect(() => ev.click()).not.toThrow();
    expect($('.gn-ec-pop-title')!.textContent).toBe('Odd');
    expect(() => key(document.activeElement!, 'Escape')).not.toThrow();
  });
});
