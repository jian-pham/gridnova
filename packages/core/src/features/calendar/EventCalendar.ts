/**
 * An event calendar without a grid (`createCalendar`): month, week, day and agenda views of
 * events, with a header to move through them, dragging to move and resize events, selecting
 * empty days or slots to create one, and the keyboard and screen-reader support of the grid.
 *
 * The whole view is drawn again on each change (a month has at most 42 cells, a week 7
 * columns): focus, scroll and an open popover are put back after each draw by their keys
 * (`data-focus`).
 */
import { DEFAULT_LOCALE_TEXT, fillText, type LocaleText } from '../../core/locale';
import { firstDayOfWeek } from '../../ui/Calendar';
import { toDate } from '../../utils/value';
import {
  atMinute,
  byStart,
  dayKey,
  dayStart,
  daysBetween,
  formatSpan,
  fromDayKey,
  inAllDayRow,
  minuteOfDay,
  overlaps,
  plusDays,
  plusMinutes,
  publicEnd,
  readEvent,
  sameDate,
  stepDate,
  viewRange,
  viewTitle,
  type Item,
} from './dates';
import { placeDay, rowSegments, segmentsOn } from './layout';
import type {
  CalendarEvent,
  CalendarEventChange,
  CalendarRangeInfo,
  CalendarView,
  EventCalendarHandle,
  EventCalendarOptions,
} from './types';

const ALL_VIEWS: CalendarView[] = ['month', 'week', 'day', 'agenda'];
const VIEW_TEXT: Record<CalendarView, keyof LocaleText> = {
  month: 'eventCalMonth',
  week: 'eventCalWeek',
  day: 'eventCalDay',
  agenda: 'eventCalAgenda',
};
/** Pixels a pointer moves before a press becomes a drag. */
const DRAG_THRESHOLD = 4;
/** Height of a lane of bars in the month view and the all-day row (`--gn-ec-lane`). */
const LANE = 22;
/** The all-day row's lanes: its events are Tab stops, 24px tall (WCAG 2.5.8). */
const ALLDAY_LANE = 26;

let calendarSeq = 0;

/** What a drag does, and where it is. */
interface Drag<E extends CalendarEvent> {
  kind: 'move' | 'resize' | 'select';
  /** By whole days (month view, all-day row) or by slots (time grid). */
  unit: 'day' | 'slot';
  item?: Item<E>;
  /** Where the press was: a day, or the start of a slot. */
  origin: Date;
  /** Where the pointer is now. */
  at: Date;
  x: number;
  y: number;
  /** Past the threshold: a drag, not a press. */
  active: boolean;
  /** The dates the drag would give, drawn while it runs. */
  preview: { start: Date; end: Date } | null;
}

/** An open popover: a day's events, or one event's details and actions. */
type Popover =
  | { kind: 'day'; day: Date; opener: string | null }
  | { kind: 'event'; key: string; opener: string | null };

/** A value inside a CSS attribute selector's quotes (control characters as hex escapes). */
const quoted = (v: string) =>
  v
    .replace(/["\\]/g, '\\$&')
    // eslint-disable-next-line no-control-regex
    .replace(/[\0-\x1f\x7f]/g, (c) => `\\${c.charCodeAt(0).toString(16)} `);

const el = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  parent?: HTMLElement,
): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (parent) parent.appendChild(node);
  return node;
};

/**
 * Draws an event calendar into `container`: month, week, day and agenda views of `events` (or
 * of what `loadEvents` fetches for the days on screen), with the grid's themes and texts.
 *
 * ```ts
 * const calendar = createCalendar(el, {
 *   view: 'week',
 *   events: [
 *     { id: 1, title: 'Planning', start: '2026-03-02T09:00', end: '2026-03-02T10:30' },
 *     { id: 2, title: 'Trade fair', start: '2026-03-04', end: '2026-03-06', color: '#0a7' },
 *   ],
 *   onEventChange: ({ event }) => save(event),
 *   onSelect: ({ start, end }) => calendar.addEvent({ id: nextId(), title: 'New', start, end }),
 * });
 * ```
 */
export function createCalendar<E extends CalendarEvent = CalendarEvent>(
  container: HTMLElement,
  options: EventCalendarOptions<E> = {},
): EventCalendarHandle<E> {
  let opts: EventCalendarOptions<E> = { ...options };
  /** `v` when the calendar knows that view, else `fallback` (plain JS can pass any name). */
  const known = (v: unknown, fallback: CalendarView): CalendarView =>
    ALL_VIEWS.includes(v as CalendarView) ? (v as CalendarView) : fallback;
  let view: CalendarView = known(opts.view, 'month');
  let date = dayStart(toDate(opts.date) ?? new Date());
  let store: E[] = [...(opts.events ?? [])];
  let items: Item<E>[] = [];
  /** The day the month grid's focus is on (its roving tab stop). */
  let focusDay = date;
  /** Days picked with Shift+arrows or a drag, highlighted until the next press. */
  let selection: { anchor: Date; focus: Date; allDay: boolean } | null = null;
  let drag: Drag<E> | null = null;
  let popover: Popover | null = null;
  let suppressClick = false;
  let loading = false;
  let loadFailed = false;
  let loadToken = 0;
  let lastRange = '';
  let resetScroll = true;
  /** Waits for the first layout after a scroll to the start: see `keepStart`. */
  let sizeWatch: ResizeObserver | null = null;
  let destroyed = false;
  const id = `gn-ec-${++calendarSeq}`;

  // ---------------------------------------------------------------- settings

  const text = (key: keyof LocaleText, vars?: Record<string, string | number>) =>
    fillText(opts.localeText?.[key] ?? DEFAULT_LOCALE_TEXT[key], vars);
  const firstDay = () => (((opts.firstDay ?? firstDayOfWeek(opts.locale)) % 7) + 7) % 7;
  const slot = () => Math.max(5, opts.slotMinutes ?? 30);
  const slotHeight = () => Math.max(8, opts.slotHeight ?? 24);
  const dayFrom = () => Math.max(0, Math.min(23, opts.dayStartHour ?? 0)) * 60;
  const dayTo = () => Math.max(dayFrom() + 60, Math.min(24, opts.dayEndHour ?? 24) * 60);
  const maxLanes = () => Math.max(1, opts.dayMaxEvents ?? 3);
  const editableItem = (item: Item<E>) => opts.editable !== false && item.ev.editable !== false;
  const range = () =>
    viewRange(view, date, {
      firstDay: firstDay(),
      fixedWeeks: !!opts.fixedWeeks,
      agendaDays: opts.agendaDays ?? 7,
    });
  const rangeInfo = (): CalendarRangeInfo => {
    const r = range();
    return { view, ...r, title: viewTitle(view, date, r, opts.locale) };
  };
  const views = () => (opts.views ?? ALL_VIEWS).filter((v) => ALL_VIEWS.includes(v));

  // ---------------------------------------------------------------- formats

  let fmtCache: { locale: string | undefined; f: ReturnType<typeof formats> } | null = null;
  function formats(locale: string | undefined) {
    const D = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale, o);
    return {
      fullDate: D({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
      shortDate: D({ day: 'numeric', month: 'short', year: 'numeric' }),
      time: D({ hour: 'numeric', minute: '2-digit' }),
      hour: D({ hour: 'numeric' }),
      dateTime: D({
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      }),
      weekdayShort: D({ weekday: 'short' }),
      weekdayLong: D({ weekday: 'long' }),
      dayNum: D({ day: 'numeric' }),
      monthDay: D({ day: 'numeric', month: 'short' }),
      colHead: D({ weekday: 'short', day: 'numeric' }),
    };
  }
  const fmt = () => {
    if (!fmtCache || fmtCache.locale !== opts.locale)
      fmtCache = { locale: opts.locale, f: formats(opts.locale) };
    return fmtCache.f;
  };

  /** When an event takes place, for people: its day(s), and its times unless all day. */
  function whenText(start: Date, end: Date, allDay: boolean): string {
    const f = fmt();
    if (allDay) {
      const last = plusDays(end, -1);
      const days = sameDate(start, last)
        ? f.fullDate.format(start)
        : formatSpan(f.fullDate, start, last);
      return `${days}, ${text('eventCalAllDay')}`;
    }
    const lastMoment = new Date(end.getTime() - 1);
    if (sameDate(start, lastMoment) || end.getTime() === plusDays(dayStart(start), 1).getTime())
      return `${f.fullDate.format(start)}, ${formatSpan(f.time, start, end)}`;
    return formatSpan(f.dateTime, start, end);
  }
  const titleOf = (ev: CalendarEvent) =>
    ev.title == null || String(ev.title).trim() === ''
      ? text('eventCalUntitled')
      : String(ev.title);
  const countText = (n: number) =>
    n === 1 ? text('eventCalOneEvent') : text('eventCalEvents', { count: n });

  // ---------------------------------------------------------------- events

  function refreshItems(): void {
    const d = opts.defaultDuration ?? 60;
    items = [];
    for (const ev of store) {
      const item = readEvent(ev, d);
      if (item) items.push(item);
    }
    items.sort(byStart);
  }
  refreshItems();

  /** The events as drawn: the dragged one at its preview dates. */
  function drawnItems(): Item<E>[] {
    const p = drag?.preview;
    if (!drag?.item || !p || drag.kind === 'select') return items;
    const key = drag.item.key;
    return items.map((i) => (i.key === key ? { ...i, start: p.start, end: p.end } : i));
  }

  const itemByKey = (key: string) => items.find((i) => i.key === key);

  // ---------------------------------------------------------------- DOM

  const root = el('div', 'gn-root gn-event-calendar');
  root.setAttribute('role', 'region');
  const live = el('div', 'gn-live');
  live.setAttribute('aria-live', 'polite');
  live.setAttribute('aria-atomic', 'true');
  let themeClasses: string[] = [];
  const header = el('div', 'gn-ec-header');
  const status = el('div', 'gn-ec-status');
  status.setAttribute('role', 'status');
  const body = el('div', 'gn-ec-body');
  root.append(header, status, body, live);
  container.appendChild(root);

  const ownHeight = container.style.height;
  let setHeight = false;
  function fit(): void {
    const h = opts.height;
    if (h !== undefined) {
      container.style.height = typeof h === 'number' ? `${h}px` : h;
      setHeight = true;
    } else {
      if (setHeight) container.style.height = ownHeight;
      setHeight = false;
      if (!container.clientHeight && !container.style.height) {
        container.style.height = '600px';
        setHeight = true;
      }
    }
  }

  function applyLook(): void {
    for (const c of themeClasses) root.classList.remove(c);
    themeClasses = (opts.theme ?? '').split(/\s+/).filter(Boolean);
    for (const c of themeClasses) root.classList.add(c);
    if (opts.rtl === true) root.dir = 'rtl';
    else if (opts.rtl === false) root.dir = 'ltr';
    else root.removeAttribute('dir');
    root.classList.toggle('gn-ec-rtl', rtl());
    root.style.setProperty('--gn-ec-slot', `${slotHeight()}px`);
    root.setAttribute('aria-label', text('eventCalCalendar'));
  }

  const rtl = () => (root.closest('[dir]')?.getAttribute('dir') ?? '').toLowerCase() === 'rtl';

  let announceTimer = 0;
  function announce(message: string): void {
    clearTimeout(announceTimer);
    announceTimer = window.setTimeout(() => {
      live.textContent = live.textContent === message ? `${message}\u00a0` : message;
    }, 50);
  }

  // ---------------------------------------------------------------- header

  function drawHeader(info: CalendarRangeInfo): void {
    header.textContent = '';
    header.hidden = opts.header === false;
    if (opts.header === false) return;
    const nav = el('div', 'gn-ec-nav', header);
    const button = (parent: HTMLElement, cls: string, action: string, label: string) => {
      const b = el('button', `gn-ec-btn ${cls}`, parent);
      b.type = 'button';
      b.dataset.action = action;
      b.dataset.focus = `action:${action}`;
      b.textContent = label;
      return b;
    };
    const prev = button(nav, 'gn-ec-prev', 'prev', '');
    prev.setAttribute('aria-label', text('eventCalPrev'));
    prev.title = text('eventCalPrev');
    button(nav, 'gn-ec-today', 'today', text('eventCalToday'));
    const next = button(nav, 'gn-ec-next', 'next', '');
    next.setAttribute('aria-label', text('eventCalNext'));
    next.title = text('eventCalNext');
    const title = el('h2', 'gn-ec-title', header);
    title.id = `${id}-title`;
    title.textContent = info.title;
    const list = views();
    if (list.length) {
      const group = el('div', 'gn-ec-views', header);
      group.setAttribute('role', 'group');
      group.setAttribute('aria-label', text('eventCalViews'));
      for (const v of list) {
        const b = button(group, 'gn-ec-view', `view:${v}`, text(VIEW_TEXT[v]));
        b.setAttribute('aria-pressed', String(v === view));
      }
    }
  }

  function drawStatus(): void {
    status.textContent = loading
      ? text('eventCalLoading')
      : loadFailed
        ? text('eventCalLoadFailed')
        : '';
    status.hidden = !loading && !loadFailed;
    status.classList.toggle('gn-ec-status-error', loadFailed && !loading);
    if (loading) body.setAttribute('aria-busy', 'true');
    else body.removeAttribute('aria-busy');
  }

  // ---------------------------------------------------------------- an event's element

  function eventEl(
    item: Item<E>,
    start: Date,
    end: Date,
    where: 'month' | 'allday' | 'time' | 'agenda' | 'list',
    resize: boolean,
  ): HTMLButtonElement {
    const b = el('button', 'gn-ec-event');
    b.type = 'button';
    b.dataset.event = item.key;
    b.dataset.focus = `ev:${item.key}`;
    const timed = !item.allDay && where !== 'time';
    b.classList.add(`gn-ec-in-${where}`);
    if (item.allDay || where === 'allday') b.classList.add('gn-ec-event-allday');
    else if (where === 'month') b.classList.add('gn-ec-event-timed');
    if (item.ev.color) b.style.setProperty('--gn-ec-event', item.ev.color);
    const extra = opts.eventClass?.(item.ev);
    if (extra) for (const c of extra.split(/\s+/).filter(Boolean)) b.classList.add(c);
    if (drag?.active && drag.item?.key === item.key) b.classList.add('gn-ec-dragging');
    if (where === 'month' || where === 'allday') b.tabIndex = where === 'month' ? -1 : 0;
    const f = fmt();
    if (timed && where === 'month') {
      el('span', 'gn-ec-dot', b);
      el('span', 'gn-ec-event-time', b).textContent = f.time.format(item.start);
    }
    if (where === 'agenda') {
      el('span', 'gn-ec-event-time', b).textContent = item.allDay
        ? text('eventCalAllDay')
        : formatSpan(f.time, item.start, item.end);
      el('span', 'gn-ec-dot', b);
    }
    el('span', 'gn-ec-event-title', b).textContent = titleOf(item.ev);
    if (where === 'time') {
      el('span', 'gn-ec-event-time', b).textContent = formatSpan(f.time, item.start, item.end);
    }
    if (resize && editableItem(item)) {
      const h = el('span', 'gn-ec-resize', b);
      h.setAttribute('aria-hidden', 'true');
    }
    // the name starts with the text on screen, so speech input finds the event by it: a space
    // between the parts, which only the layout sets apart
    const shown = [...b.querySelectorAll('.gn-ec-event-time, .gn-ec-event-title')];
    shown[1]?.before(' ');
    b.setAttribute(
      'aria-label',
      `${shown.map((s) => s.textContent).join(' ')}, ${whenText(start, end, item.allDay)}`,
    );
    return b;
  }

  // ---------------------------------------------------------------- month view

  function drawMonth(r: { start: Date; end: Date }): void {
    const f = fmt();
    const grid = el('div', 'gn-ec-month', body);
    grid.setAttribute('role', 'grid');
    grid.setAttribute('aria-labelledby', `${id}-title`);
    grid.setAttribute('aria-readonly', 'true');
    if (opts.selectable !== false) grid.setAttribute('aria-multiselectable', 'true');
    const dow = el('div', 'gn-ec-dow', grid);
    dow.setAttribute('role', 'row');
    for (let i = 0; i < 7; i++) {
      const d = plusDays(r.start, i);
      const h = el('div', 'gn-ec-dow-cell', dow);
      h.setAttribute('role', 'columnheader');
      h.setAttribute('aria-label', f.weekdayLong.format(d));
      h.textContent = f.weekdayShort.format(d);
    }
    const weeks = el('div', 'gn-ec-weeks', grid);
    const all = drawnItems();
    const today = dayStart(new Date());
    const max = maxLanes();
    const sel = selectedDays();
    const weekCount = Math.round(daysBetween(r.start, r.end) / 7);
    weeks.style.gridTemplateRows = `repeat(${weekCount}, minmax(0, 1fr))`;
    if (!(focusDay >= r.start && focusDay < r.end)) focusDay = date;
    for (let w = 0; w < weekCount; w++) {
      const ws = plusDays(r.start, w * 7);
      const row = el('div', 'gn-ec-week', weeks);
      row.setAttribute('role', 'row');
      const segs = rowSegments(
        all.filter((i) => overlaps(i, ws, plusDays(ws, 7))),
        ws,
        7,
      );
      const used = Math.min(
        max,
        segs.reduce((m, s) => Math.max(m, s.lane + 1), 0),
      );
      row.style.minHeight = `calc(var(--gn-ec-head) + ${(used + 1) * LANE}px)`;
      for (let c = 0; c < 7; c++) {
        const day = plusDays(ws, c);
        const cell = el('div', 'gn-ec-day', row);
        cell.setAttribute('role', 'gridcell');
        cell.dataset.day = dayKey(day);
        cell.dataset.focus = `day:${dayKey(day)}`;
        cell.tabIndex = sameDate(day, focusDay) ? 0 : -1;
        if (day.getMonth() !== date.getMonth()) cell.classList.add('gn-ec-other');
        if (sameDate(day, today)) {
          cell.classList.add('gn-ec-today');
          cell.setAttribute('aria-current', 'date');
        }
        const on = segmentsOn(segs, c);
        if (sel) {
          const picked = day >= sel.start && day < sel.end;
          cell.setAttribute('aria-selected', String(picked));
          if (picked) cell.classList.add('gn-ec-selected');
        }
        cell.setAttribute(
          'aria-label',
          on.length ? `${f.fullDate.format(day)}, ${countText(on.length)}` : f.fullDate.format(day),
        );
        const num = el('span', 'gn-ec-daynum', cell);
        num.setAttribute('aria-hidden', 'true');
        num.textContent = day.getDate() === 1 ? f.monthDay.format(day) : f.dayNum.format(day);
        for (const s of on) {
          if (s.col !== c || s.lane >= max) continue;
          const ev = eventEl(s.item, s.item.start, s.item.end, 'month', s.tail && s.item.allDay);
          ev.style.top = `calc(var(--gn-ec-head) + ${s.lane * LANE}px)`;
          ev.style.width = `calc(${s.span * 100}% + ${s.span - 1}px - 4px)`;
          if (!s.head) ev.classList.add('gn-ec-cont-before');
          if (!s.tail) ev.classList.add('gn-ec-cont-after');
          cell.appendChild(ev);
        }
        const hidden = on.filter((s) => s.lane >= max).length;
        if (hidden) {
          const more = el('button', 'gn-ec-more', cell);
          more.type = 'button';
          more.tabIndex = -1;
          more.dataset.more = dayKey(day);
          more.dataset.focus = `more:${dayKey(day)}`;
          more.style.top = `calc(var(--gn-ec-head) + ${max * LANE}px)`;
          more.textContent = text('eventCalMore', { count: hidden });
          more.setAttribute(
            'aria-label',
            `${more.textContent}, ${text('eventCalShowDay', { date: f.fullDate.format(day) })}`,
          );
        }
      }
    }
  }

  /** The days the selection covers, `end` exclusive. */
  function selectedDays(): { start: Date; end: Date } | null {
    if (!selection) return null;
    const a = dayStart(selection.anchor);
    const b = dayStart(selection.focus);
    return a <= b ? { start: a, end: plusDays(b, 1) } : { start: b, end: plusDays(a, 1) };
  }

  // ---------------------------------------------------------------- week and day views

  function drawTime(r: { start: Date; end: Date }): void {
    const f = fmt();
    const days = daysBetween(r.start, r.end);
    const tg = el('div', 'gn-ec-timegrid', body);
    tg.style.setProperty('--gn-ec-days', String(days));
    const head = el('div', 'gn-ec-tg-head', tg);
    el('div', 'gn-ec-gutter', head);
    const today = dayStart(new Date());
    for (let i = 0; i < days; i++) {
      const d = plusDays(r.start, i);
      const b = el('button', 'gn-ec-colhead', head);
      b.type = 'button';
      b.dataset.goto = dayKey(d);
      b.dataset.focus = `col:${dayKey(d)}`;
      b.textContent = f.colHead.format(d);
      b.setAttribute('aria-label', `${b.textContent}, ${f.fullDate.format(d)}`);
      if (sameDate(d, today)) {
        b.classList.add('gn-ec-today');
        b.setAttribute('aria-current', 'date');
      }
      if (view === 'day') b.disabled = true;
    }

    const all = drawnItems();
    // the all-day row
    const allDay = el('div', 'gn-ec-allday', tg);
    const label = el('div', 'gn-ec-gutter gn-ec-allday-label', allDay);
    label.textContent = text('eventCalAllDay');
    const area = el('div', 'gn-ec-allday-days', allDay);
    area.setAttribute('role', 'group');
    area.setAttribute('aria-label', text('eventCalAllDay'));
    const segs = rowSegments(
      all.filter((i) => inAllDayRow(i) && overlaps(i, r.start, r.end)),
      r.start,
      days,
    );
    const lanes = segs.reduce((m, s) => Math.max(m, s.lane + 1), 0);
    area.style.minHeight = `${Math.max(1, lanes) * ALLDAY_LANE + 4}px`;
    const sel = selection?.allDay ? selectedDays() : null;
    for (let i = 0; i < days; i++) {
      const d = plusDays(r.start, i);
      const cell = el('div', 'gn-ec-allday-cell', area);
      cell.dataset.day = dayKey(d);
      if (sel && d >= sel.start && d < sel.end) cell.classList.add('gn-ec-selected');
    }
    for (const s of segs) {
      const ev = eventEl(s.item, s.item.start, s.item.end, 'allday', s.tail && s.item.allDay);
      ev.style.insetInlineStart = `calc(${(s.col / days) * 100}% + 2px)`;
      ev.style.width = `calc(${(s.span / days) * 100}% - 4px)`;
      ev.style.top = `${s.lane * ALLDAY_LANE + 2}px`;
      if (!s.head) ev.classList.add('gn-ec-cont-before');
      if (!s.tail) ev.classList.add('gn-ec-cont-after');
      area.appendChild(ev);
    }

    // the time grid
    const scroll = el('div', 'gn-ec-scroll', tg);
    scroll.dataset.scroll = 'time';
    const from = dayFrom();
    const to = dayTo();
    const slots = Math.ceil((to - from) / slot());
    const px = slotHeight() / slot();
    const grid = el('div', 'gn-ec-tg-body', scroll);
    grid.style.height = `${slots * slotHeight()}px`;
    const times = el('div', 'gn-ec-gutter gn-ec-times', grid);
    times.setAttribute('aria-hidden', 'true');
    for (let m = Math.ceil(from / 60) * 60; m < to; m += 60) {
      const t = el('div', 'gn-ec-time', times);
      t.style.top = `${(m - from) * px}px`;
      t.textContent = m === from ? '' : f.hour.format(new Date(2000, 0, 1, m / 60));
    }
    const hours =
      opts.businessHours === false ? null : (opts.businessHours ?? { start: 9, end: 17 });
    const workDays = (opts.businessHours || undefined)?.days ?? [1, 2, 3, 4, 5];
    const timed = all.filter((i) => !inAllDayRow(i));
    const now = new Date();
    const selSlots = selection && !selection.allDay ? selection : null;
    for (let i = 0; i < days; i++) {
      const d = plusDays(r.start, i);
      const col = el('div', 'gn-ec-col', grid);
      col.dataset.day = dayKey(d);
      col.setAttribute('role', 'group');
      col.setAttribute('aria-label', f.fullDate.format(d));
      if (sameDate(d, today)) col.classList.add('gn-ec-today');
      if (hours) {
        const open = workDays.includes(d.getDay());
        const shade = (a: number, b: number) => {
          const top = Math.max(a, from);
          const bottom = Math.min(b, to);
          if (bottom <= top) return;
          const o = el('div', 'gn-ec-off', col);
          o.style.top = `${(top - from) * px}px`;
          o.style.height = `${(bottom - top) * px}px`;
        };
        if (open) {
          shade(0, hours.start * 60);
          shade(hours.end * 60, 1440);
        } else shade(0, 1440);
      }
      if (selSlots && sameDate(selSlots.anchor, d)) {
        const a = Math.min(selSlots.anchor.getTime(), selSlots.focus.getTime());
        const b = Math.max(selSlots.anchor.getTime(), selSlots.focus.getTime());
        const top = minuteOfDay(new Date(a)) - from;
        const bottom = minuteOfDay(new Date(b)) - from + slot();
        const s = el('div', 'gn-ec-selection', col);
        s.style.top = `${top * px}px`;
        s.style.height = `${(bottom - top) * px}px`;
      }
      for (const p of placeDay(timed, d, from, to)) {
        const item = p.item;
        const ev = eventEl(item, item.start, item.end, 'time', p.tail);
        ev.style.top = `${p.top * px}px`;
        ev.style.height = `${Math.max(px * slot() * 0.5, (p.bottom - p.top) * px) - 1}px`;
        ev.style.insetInlineStart = `${(p.col / p.cols) * 100}%`;
        ev.style.width = `calc(${100 / p.cols}% - 2px)`;
        if (!p.head) ev.classList.add('gn-ec-cont-before');
        if (!p.tail) ev.classList.add('gn-ec-cont-after');
        if ((p.bottom - p.top) * px < 34) ev.classList.add('gn-ec-event-short');
        col.appendChild(ev);
      }
      if (opts.nowIndicator !== false && sameDate(d, now)) {
        const m = minuteOfDay(now);
        if (m >= from && m < to) {
          const line = el('div', 'gn-ec-now', col);
          line.style.top = `${(m - from) * px}px`;
          line.setAttribute('role', 'img');
          line.setAttribute('aria-label', `${text('eventCalNow')}, ${f.time.format(now)}`);
        }
      }
    }
  }

  // ---------------------------------------------------------------- agenda view

  function drawAgenda(r: { start: Date; end: Date }): void {
    const f = fmt();
    const list = el('div', 'gn-ec-agenda', body);
    list.setAttribute('aria-labelledby', `${id}-title`);
    list.setAttribute('role', 'region');
    const all = drawnItems();
    const today = dayStart(new Date());
    let any = false;
    for (let d = r.start; d < r.end; d = plusDays(d, 1)) {
      const next = plusDays(d, 1);
      const on = all.filter((i) => overlaps(i, d, next));
      if (!on.length) continue;
      any = true;
      const section = el('section', 'gn-ec-agenda-day', list);
      section.dataset.day = dayKey(d);
      const h = el('h3', 'gn-ec-agenda-date', section);
      h.id = `${id}-agenda-${dayKey(d)}`;
      h.textContent = f.fullDate.format(d);
      if (sameDate(d, today)) {
        section.classList.add('gn-ec-today');
        h.setAttribute('aria-current', 'date');
      }
      section.setAttribute('aria-labelledby', h.id);
      const ul = el('ul', 'gn-ec-agenda-list', section);
      for (const item of on) {
        const li = el('li', '', ul);
        li.appendChild(eventEl(item, item.start, item.end, 'agenda', false));
      }
    }
    if (!any) el('p', 'gn-ec-empty', list).textContent = text('eventCalNoEvents');
  }

  // ---------------------------------------------------------------- popover

  function drawPopover(): void {
    root.querySelector(':scope > .gn-ec-popover')?.remove();
    if (!popover) return;
    const f = fmt();
    const pop = el('div', 'gn-ec-popover', root);
    pop.setAttribute('role', 'dialog');
    pop.id = `${id}-popover`;
    const head = el('div', 'gn-ec-pop-head', pop);
    const h = el('h3', 'gn-ec-pop-title', head);
    h.id = `${id}-popover-title`;
    pop.setAttribute('aria-labelledby', h.id);
    const close = el('button', 'gn-ec-btn gn-ec-pop-close', head);
    close.type = 'button';
    close.dataset.pop = 'close';
    close.dataset.focus = 'pop:close';
    close.setAttribute('aria-label', text('eventCalClose'));
    close.title = text('eventCalClose');
    close.textContent = '\u00d7';
    let anchor: Element | null;
    if (popover.kind === 'day') {
      const day = popover.day;
      h.textContent = f.fullDate.format(day);
      const on = drawnItems().filter((i) => overlaps(i, day, plusDays(day, 1)));
      if (!on.length) el('p', 'gn-ec-empty', pop).textContent = text('eventCalNoEvents');
      else {
        const ul = el('ul', 'gn-ec-pop-list', pop);
        for (const item of on) {
          const b = eventEl(item, item.start, item.end, 'list', false);
          b.dataset.focus = `pop-ev:${item.key}`;
          el('li', '', ul).appendChild(b);
        }
      }
      anchor = body.querySelector(`[data-day="${dayKey(day)}"]`);
    } else {
      const item = itemByKey(popover.key);
      if (!item) {
        popover = null;
        pop.remove();
        return;
      }
      h.textContent = titleOf(item.ev);
      if (item.ev.color) pop.style.setProperty('--gn-ec-event', item.ev.color);
      pop.classList.add('gn-ec-pop-event');
      el('p', 'gn-ec-pop-when', pop).textContent = whenText(item.start, item.end, item.allDay);
      if (editableItem(item)) {
        const actions = el('div', 'gn-ec-pop-actions', pop);
        const byDay = unitOf(item) === 'day';
        const action = (name: string, label: keyof LocaleText) => {
          const b = el('button', 'gn-ec-btn', actions);
          b.type = 'button';
          b.dataset.pop = name;
          b.dataset.focus = `pop:${name}`;
          b.textContent = text(label);
        };
        action('earlier', 'eventCalEarlier');
        action('later', 'eventCalLater');
        if (!byDay) {
          action('prev-day', 'eventCalPrevDay');
          action('next-day', 'eventCalNextDay');
        }
        action('end-earlier', 'eventCalEndEarlier');
        action('end-later', 'eventCalEndLater');
      }
      anchor = body.querySelector(`[data-event="${quoted(item.key)}"]`);
    }
    place(pop, anchor);
  }

  /** Puts the popover under its anchor, inside the calendar. */
  function place(pop: HTMLElement, anchor: Element | null): void {
    const box = root.getBoundingClientRect();
    const a = anchor?.getBoundingClientRect();
    const w = pop.offsetWidth || 260;
    const h = pop.offsetHeight || 0;
    let left = a ? a.left - box.left : (box.width - w) / 2;
    let top = a ? a.bottom - box.top + 4 : 48;
    if (rtl() && a) left = a.right - box.left - w;
    left = Math.max(4, Math.min(left, box.width - w - 4));
    if (a && top + h > box.height - 4) top = Math.max(4, a.top - box.top - h - 4);
    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(top)}px`;
  }

  function openPopover(next: Popover): void {
    popover = next;
    draw();
    const pop = root.querySelector<HTMLElement>(':scope > .gn-ec-popover');
    const first =
      pop?.querySelector<HTMLElement>('.gn-ec-pop-list .gn-ec-event, .gn-ec-pop-actions button') ??
      pop?.querySelector<HTMLElement>('.gn-ec-pop-close');
    first?.focus();
  }

  function closePopover(refocus: boolean): void {
    if (!popover) return;
    const opener = popover.opener;
    popover = null;
    root.querySelector(':scope > .gn-ec-popover')?.remove();
    if (refocus && opener) focusKey(opener);
  }

  // ---------------------------------------------------------------- drawing

  function focusKey(key: string): boolean {
    const target = root.querySelector<HTMLElement>(`[data-focus="${quoted(key)}"]`);
    if (!target) return false;
    target.focus({ preventScroll: false });
    return true;
  }

  /** Where `scrollToHour` is in the time grid. */
  const startScroll = () =>
    (Math.max(0, (opts.scrollToHour ?? 8) * 60 - dayFrom()) / slot()) * slotHeight();

  /**
   * The start is lost when the element has no size yet (not in the page, or hidden) or is moved
   * in the page right after it was made, as Storybook does. It is set again at the first layout,
   * which comes before the first paint, unless something else scrolled meanwhile.
   */
  function keepStart(): void {
    if (sizeWatch || typeof ResizeObserver === 'undefined') return;
    sizeWatch = new ResizeObserver(() => {
      const scroll = body.querySelector<HTMLElement>('[data-scroll]');
      // another view was picked meanwhile: its first draw sets the scroll
      if (scroll && !scroll.clientHeight) return;
      sizeWatch?.disconnect();
      sizeWatch = null;
      if (scroll && !scroll.scrollTop) scroll.scrollTop = startScroll();
    });
    sizeWatch.observe(root);
  }

  /** Draws everything again, keeping focus and the time grid's scroll. */
  function draw(): void {
    if (destroyed) return;
    const active = document.activeElement;
    const focused =
      active instanceof HTMLElement && root.contains(active)
        ? (active.dataset.focus ?? null)
        : null;
    const oldScroll = body.querySelector<HTMLElement>('[data-scroll]');
    const scrollTop = oldScroll?.scrollTop ?? 0;
    const info = rangeInfo();
    applyLook();
    drawHeader(info);
    drawStatus();
    body.textContent = '';
    body.dataset.view = view;
    root.dataset.view = view;
    if (view === 'month') drawMonth(info);
    else if (view === 'agenda') drawAgenda(info);
    else drawTime(info);
    const scroll = body.querySelector<HTMLElement>('[data-scroll]');
    if (scroll) {
      scroll.scrollTop = resetScroll ? startScroll() : scrollTop;
      if (resetScroll) keepStart();
    }
    resetScroll = false;
    drawPopover();
    if (focused && !focusKey(focused) && focused.startsWith('day:')) {
      body.querySelector<HTMLElement>('.gn-ec-day[tabindex="0"]')?.focus();
    }
  }

  /** After the view or its days may have changed: tell the app, fetch, draw. */
  function changed(announceTitle: boolean): void {
    const info = rangeInfo();
    const key = `${view}|${info.start.getTime()}|${info.end.getTime()}`;
    const moved = key !== lastRange;
    lastRange = key;
    draw();
    if (!moved) return;
    if (announceTitle) announce(info.title);
    opts.onRangeChange?.(info);
    if (opts.loadEvents) void load();
  }

  async function load(): Promise<void> {
    const fetcher = opts.loadEvents;
    if (!fetcher || destroyed) return;
    const token = ++loadToken;
    const r = range();
    loading = true;
    drawStatus();
    try {
      const result = await fetcher({ start: r.start, end: r.end });
      if (token !== loadToken || destroyed) return;
      store = [...(result ?? [])];
      loadFailed = false;
      refreshItems();
    } catch (e) {
      if (token !== loadToken || destroyed) return;
      loadFailed = true;
      opts.onLoadError?.(e);
    }
    loading = false;
    draw();
  }

  // ---------------------------------------------------------------- changes

  const unitOf = (item: Item<E>): 'day' | 'slot' =>
    item.allDay || view === 'month' || view === 'agenda' || inAllDayRow(item) ? 'day' : 'slot';

  /** Asks the app, then keeps the new dates. False when refused. */
  function change(
    item: Item<E>,
    start: Date,
    end: Date,
    kind: 'move' | 'resize',
    source: CalendarEventChange['source'],
  ): boolean {
    if (start.getTime() === item.start.getTime() && end.getTime() === item.end.getTime())
      return false;
    const old = item.ev;
    const pubEnd = publicEnd(end, item.allDay);
    const event = { ...old, start, end: pubEnd, allDay: item.allDay } as E;
    const ok =
      opts.onEventChange?.({ kind, event, oldEvent: old, start, end: pubEnd, source }) !== false;
    if (!ok) {
      announce(text('eventCalRefused', { title: titleOf(old) }));
      draw();
      return false;
    }
    const at = store.indexOf(old);
    if (at >= 0) store[at] = event;
    else store = store.map((e) => (String(e.id) === item.key ? event : e));
    refreshItems();
    // the event's new days: show them, so the focus can follow it
    const r = range();
    if (!(start < r.end && end > r.start)) {
      date = dayStart(start);
      focusDay = date;
      changed(false);
    } else draw();
    announce(
      text(kind === 'move' ? 'eventCalMoved' : 'eventCalResized', {
        title: titleOf(old),
        when: whenText(start, end, item.allDay),
      }),
    );
    return true;
  }

  /** Moves an event by `days` and `minutes`, or its end only (`resize`). */
  function shift(
    item: Item<E>,
    days: number,
    minutes: number,
    resize: boolean,
    source: CalendarEventChange['source'],
  ): boolean {
    if (resize) {
      let end = plusMinutes(plusDays(item.end, days), minutes);
      const min = item.allDay ? plusDays(item.start, 1) : plusMinutes(item.start, slot());
      if (end < min) end = min;
      return change(item, item.start, end, 'resize', source);
    }
    return change(
      item,
      plusMinutes(plusDays(item.start, days), minutes),
      plusMinutes(plusDays(item.end, days), minutes),
      'move',
      source,
    );
  }

  // ---------------------------------------------------------------- pointer

  /** The day under a point: a month cell or a cell of the all-day row. */
  function dayAt(x: number, y: number, selector: string): Date | null {
    for (const cell of body.querySelectorAll<HTMLElement>(selector)) {
      const r = cell.getBoundingClientRect();
      if (x >= r.left && x < r.right && y >= r.top && y < r.bottom)
        return fromDayKey(cell.dataset.day!);
    }
    return null;
  }

  /** The start of the slot under a point of the time grid (the nearest column across). */
  function slotAt(x: number, y: number): Date | null {
    const cols = [...body.querySelectorAll<HTMLElement>('.gn-ec-col')];
    if (!cols.length) return null;
    let best: HTMLElement | null = null;
    let bestDist = Infinity;
    for (const c of cols) {
      const r = c.getBoundingClientRect();
      const dist = x < r.left ? r.left - x : x >= r.right ? x - r.right + 1 : 0;
      if (dist < bestDist) {
        best = c;
        bestDist = dist;
      }
    }
    const r = best!.getBoundingClientRect();
    const from = dayFrom();
    const n = Math.floor((y - r.top) / slotHeight());
    const last = Math.ceil((dayTo() - from) / slot()) - 1;
    const minute = from + Math.max(0, Math.min(last, n)) * slot();
    return atMinute(fromDayKey(best!.dataset.day!), minute);
  }

  function hit(d: Drag<E>, x: number, y: number): Date | null {
    if (d.unit === 'slot') {
      const at = slotAt(x, y);
      // a selection of slots stays in the day it started in
      if (at && d.kind === 'select' && d.active) return atMinute(d.origin, minuteOfDay(at));
      return at;
    }
    return dayAt(x, y, view === 'month' ? '.gn-ec-day' : '.gn-ec-allday-cell');
  }

  /** The dates a drag gives with the pointer at `at`. */
  function previewOf(d: Drag<E>, at: Date): { start: Date; end: Date } {
    const item = d.item;
    if (d.kind === 'select' || !item) {
      const [a, b] = d.origin <= at ? [d.origin, at] : [at, d.origin];
      return d.unit === 'day'
        ? { start: a, end: plusDays(b, 1) }
        : { start: a, end: plusMinutes(b, slot()) };
    }
    if (d.kind === 'move') {
      if (d.unit === 'day') {
        const n = daysBetween(d.origin, at);
        return { start: plusDays(item.start, n), end: plusDays(item.end, n) };
      }
      const ms = at.getTime() - d.origin.getTime();
      return { start: new Date(item.start.getTime() + ms), end: new Date(item.end.getTime() + ms) };
    }
    // resize
    if (d.unit === 'day') {
      const end = plusDays(dayStart(at), 1);
      return { start: item.start, end: end <= item.start ? plusDays(item.start, 1) : end };
    }
    const end = plusMinutes(at, slot());
    const min = plusMinutes(item.start, slot());
    return { start: item.start, end: end < min ? min : end };
  }

  function onPointerDown(e: PointerEvent): void {
    const target = e.target as Element | null;
    if (!target || (e.button ?? 0) !== 0) return;
    const pop = root.querySelector(':scope > .gn-ec-popover');
    if (pop?.contains(target)) return;
    if (pop) closePopover(false);
    if (!body.contains(target)) return;
    const eventNode = target.closest<HTMLElement>('.gn-ec-event');
    if (target.closest('.gn-ec-more, .gn-ec-colhead')) return;
    let d: Drag<E> | null = null;
    if (eventNode) {
      const item = itemByKey(eventNode.dataset.event!);
      // a press on an event ends a selection of days or slots
      selection = null;
      if (!item || !editableItem(item) || view === 'agenda') return;
      const unit =
        view === 'month' || eventNode.classList.contains('gn-ec-event-allday') ? 'day' : 'slot';
      const resize = !!target.closest('.gn-ec-resize');
      d = {
        kind: resize ? 'resize' : 'move',
        unit,
        item,
        origin: new Date(0),
        at: new Date(0),
        x: e.clientX,
        y: e.clientY,
        active: false,
        preview: null,
      };
    } else if (opts.selectable !== false) {
      const cell = target.closest<HTMLElement>('.gn-ec-day, .gn-ec-allday-cell, .gn-ec-col');
      if (!cell) return;
      d = {
        kind: 'select',
        unit: cell.classList.contains('gn-ec-col') ? 'slot' : 'day',
        origin: new Date(0),
        at: new Date(0),
        x: e.clientX,
        y: e.clientY,
        active: false,
        preview: null,
      };
      if (cell.classList.contains('gn-ec-day')) {
        // the press is prevented below (no text selection), which can keep the focus away
        focusDay = fromDayKey(cell.dataset.day!);
        cell.tabIndex = 0;
        cell.focus({ preventScroll: true });
      }
    }
    if (!d) return;
    const origin = hit(d, e.clientX, e.clientY);
    if (!origin) return;
    d.origin = d.at = origin;
    drag = d;
    if (d.kind === 'select' || d.kind === 'resize') e.preventDefault();
    document.addEventListener('pointermove', onPointerMove);
    document.addEventListener('pointerup', onPointerUp);
    document.addEventListener('pointercancel', onPointerCancel);
    document.addEventListener('keydown', onDragKey, true);
  }

  function onPointerMove(e: PointerEvent): void {
    const d = drag;
    if (!d) return;
    if (!d.active) {
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < DRAG_THRESHOLD) return;
      d.active = true;
      if (d.kind === 'select') selection = null;
    }
    e.preventDefault();
    const at = hit(d, e.clientX, e.clientY);
    if (!at) return;
    const p = previewOf(d, at);
    if (
      d.preview &&
      p.start.getTime() === d.preview.start.getTime() &&
      p.end.getTime() === d.preview.end.getTime()
    )
      return;
    d.at = at;
    d.preview = p;
    if (d.kind === 'select')
      selection = {
        anchor: d.origin,
        focus: at,
        allDay: d.unit === 'day',
      };
    draw();
  }

  function endDrag(): void {
    document.removeEventListener('pointermove', onPointerMove);
    document.removeEventListener('pointerup', onPointerUp);
    document.removeEventListener('pointercancel', onPointerCancel);
    document.removeEventListener('keydown', onDragKey, true);
    drag = null;
  }

  function onPointerUp(e: PointerEvent): void {
    const d = drag;
    if (!d) return;
    endDrag();
    if (d.kind === 'select') {
      const at = d.active ? (hit(d, e.clientX, e.clientY) ?? d.at) : d.origin;
      const p = previewOf(d, at);
      selection = { anchor: d.origin, focus: at, allDay: d.unit === 'day' };
      draw();
      select(p.start, p.end, d.unit === 'day');
      return;
    }
    if (!d.active || !d.item) return;
    suppressClick = true;
    setTimeout(() => (suppressClick = false), 0);
    const p = d.preview;
    if (!p) {
      draw();
      return;
    }
    if (!change(d.item, p.start, p.end, d.kind === 'resize' ? 'resize' : 'move', 'pointer')) draw();
  }

  function onPointerCancel(): void {
    if (!drag) return;
    endDrag();
    draw();
  }

  function onDragKey(e: KeyboardEvent): void {
    if (e.key !== 'Escape' || !drag) return;
    e.preventDefault();
    e.stopPropagation();
    const wasActive = drag.active;
    if (drag.kind === 'select') selection = null;
    endDrag();
    suppressClick = true;
    setTimeout(() => (suppressClick = false), 0);
    draw();
    if (wasActive) announce(text('eventCalCancelled'));
  }

  function select(start: Date, end: Date, allDay: boolean): void {
    if (opts.selectable === false) return;
    announce(text('eventCalSelected', { when: whenText(start, end, allDay) }));
    // the end as CalendarEvent.end reads it (the last day when all day), so an event added
    // from onSelect covers the days that were selected
    opts.onSelect?.({ start, end: publicEnd(end, allDay), allDay, view });
  }

  // ---------------------------------------------------------------- clicks

  function onClick(e: MouseEvent): void {
    const target = e.target as Element | null;
    if (!target) return;
    const action = target.closest<HTMLElement>('[data-action]');
    if (action && header.contains(action)) {
      const a = action.dataset.action!;
      if (a === 'prev') handle.prev();
      else if (a === 'next') handle.next();
      else if (a === 'today') handle.today();
      else if (a.startsWith('view:')) handle.setView(a.slice(5) as CalendarView);
      return;
    }
    const popAction = target.closest<HTMLElement>('[data-pop]');
    if (popAction) {
      popoverAction(popAction.dataset.pop!);
      return;
    }
    const more = target.closest<HTMLElement>('[data-more]');
    if (more) {
      const day = fromDayKey(more.dataset.more!);
      focusDay = day;
      openPopover({ kind: 'day', day, opener: `day:${dayKey(day)}` });
      return;
    }
    const goto = target.closest<HTMLElement>('[data-goto]');
    if (goto) {
      date = fromDayKey(goto.dataset.goto!);
      view = 'day';
      resetScroll = true;
      changed(true);
      return;
    }
    const eventNode = target.closest<HTMLElement>('.gn-ec-event');
    if (eventNode && !suppressClick) {
      const item = itemByKey(eventNode.dataset.event!);
      if (!item) return;
      opts.onEventClick?.(item.ev, e);
      if (e.defaultPrevented || opts.eventPopover === false) return;
      const inPop = !!eventNode.closest('.gn-ec-popover');
      const opener = inPop
        ? (popover?.opener ?? null)
        : view === 'month'
          ? `day:${eventNode.closest<HTMLElement>('.gn-ec-day')?.dataset.day ?? ''}`
          : `ev:${item.key}`;
      openPopover({ kind: 'event', key: item.key, opener });
    }
  }

  function popoverAction(name: string): void {
    if (name === 'close') {
      closePopover(true);
      return;
    }
    if (popover?.kind !== 'event') return;
    const item = itemByKey(popover.key);
    if (!item) return;
    const byDay = unitOf(item) === 'day';
    const step = byDay ? 0 : slot();
    const d = byDay ? 1 : 0;
    const moves: Record<string, [number, number, boolean]> = {
      earlier: [-d, -step, false],
      later: [d, step, false],
      'prev-day': [-1, 0, false],
      'next-day': [1, 0, false],
      'end-earlier': [-d, -step, true],
      'end-later': [d, step, true],
    };
    const m = moves[name];
    if (!m) return;
    shift(item, m[0], m[1], m[2], 'popover');
    focusKey(`pop:${name}`);
  }

  // ---------------------------------------------------------------- keyboard

  function onKeyDown(e: KeyboardEvent): void {
    const target = e.target as HTMLElement;
    if (e.key === 'Escape') {
      if (popover) {
        e.preventDefault();
        closePopover(true);
      } else if (selection) {
        selection = null;
        draw();
      }
      return;
    }
    if (target.classList.contains('gn-ec-day')) {
      onDayKey(e, fromDayKey(target.dataset.day!));
      return;
    }
    const eventNode = target.closest<HTMLElement>('.gn-ec-event');
    if (eventNode && e.altKey && e.key.startsWith('Arrow')) {
      const item = itemByKey(eventNode.dataset.event!);
      if (!item || !editableItem(item)) return;
      e.preventDefault();
      const back = rtl() ? 1 : -1;
      const byDay = unitOf(item) === 'day' || eventNode.classList.contains('gn-ec-in-list');
      let days = 0;
      let minutes = 0;
      if (e.key === 'ArrowLeft') days = back;
      else if (e.key === 'ArrowRight') days = -back;
      else if (byDay) days = (e.key === 'ArrowUp' ? -1 : 1) * (view === 'month' ? 7 : 1);
      else minutes = (e.key === 'ArrowUp' ? -1 : 1) * slot();
      const key = eventNode.dataset.focus!;
      shift(item, days, minutes, e.shiftKey, 'keyboard');
      if (!focusKey(key)) focusKey(`ev:${item.key}`);
    }
  }

  /** The month grid's keys on the day `day`. */
  function onDayKey(e: KeyboardEvent, day: Date): void {
    const back = rtl() ? 1 : -1;
    let to: Date;
    switch (e.key) {
      case 'ArrowLeft':
        to = plusDays(day, back);
        break;
      case 'ArrowRight':
        to = plusDays(day, -back);
        break;
      case 'ArrowUp':
        to = plusDays(day, -7);
        break;
      case 'ArrowDown':
        to = plusDays(day, 7);
        break;
      case 'Home':
        to = plusDays(day, -((day.getDay() - firstDay() + 7) % 7));
        break;
      case 'End':
        to = plusDays(day, 6 - ((day.getDay() - firstDay() + 7) % 7));
        break;
      case 'PageUp':
        to = stepDate('month', day, e.shiftKey ? -12 : -1, 1);
        break;
      case 'PageDown':
        to = stepDate('month', day, e.shiftKey ? 12 : 1, 1);
        break;
      case 'Enter':
        e.preventDefault();
        openPopover({ kind: 'day', day, opener: `day:${dayKey(day)}` });
        return;
      case ' ': {
        e.preventDefault();
        if (opts.selectable === false) return;
        const s = selection ? selectedDays()! : { start: day, end: plusDays(day, 1) };
        if (!selection) selection = { anchor: day, focus: day, allDay: true };
        draw();
        select(s.start, s.end, true);
        return;
      }
      default:
        return;
    }
    e.preventDefault();
    const extend = e.shiftKey && e.key.startsWith('Arrow') && opts.selectable !== false;
    if (extend) selection = { anchor: selection?.anchor ?? day, focus: to, allDay: true };
    else if (selection) selection = null;
    focusDay = to;
    // the focus left the month: show the month it went to
    if (to.getMonth() !== date.getMonth() || to.getFullYear() !== date.getFullYear()) {
      date = to;
      changed(true);
    } else draw();
    focusKey(`day:${dayKey(to)}`);
  }

  // ---------------------------------------------------------------- start

  root.addEventListener('pointerdown', onPointerDown);
  root.addEventListener('click', onClick);
  root.addEventListener('keydown', onKeyDown);
  const nowTimer = window.setInterval(() => {
    if (view !== 'week' && view !== 'day') return;
    if (opts.nowIndicator === false || drag) return;
    draw();
  }, 60_000);

  fit();
  changed(false);

  const handle: EventCalendarHandle<E> = {
    element: root,
    get view() {
      return view;
    },
    get date() {
      return new Date(date);
    },
    get range() {
      return rangeInfo();
    },
    setEvents(events) {
      store = [...(events ?? [])];
      refreshItems();
      draw();
    },
    getEvents: () => [...store],
    getEvent: (eventId) => store.find((e) => String(e.id) === String(eventId)),
    addEvent(event) {
      const at = store.findIndex((e) => String(e.id) === String(event.id));
      if (at >= 0) store[at] = event;
      else store.push(event);
      refreshItems();
      draw();
    },
    updateEvent(eventId, patch) {
      const at = store.findIndex((e) => String(e.id) === String(eventId));
      if (at < 0) return undefined;
      const next = { ...store[at]!, ...patch } as E;
      store[at] = next;
      refreshItems();
      draw();
      return next;
    },
    removeEvent(eventId) {
      const before = store.length;
      store = store.filter((e) => String(e.id) !== String(eventId));
      if (store.length === before) return false;
      if (popover?.kind === 'event' && popover.key === String(eventId)) popover = null;
      refreshItems();
      draw();
      return true;
    },
    setDate(d) {
      const next = toDate(d);
      if (!next) return;
      date = dayStart(next);
      focusDay = date;
      selection = null;
      popover = null;
      changed(true);
    },
    next() {
      date = stepDate(view, date, 1, opts.agendaDays ?? 7);
      focusDay = date;
      popover = null;
      changed(true);
    },
    prev() {
      date = stepDate(view, date, -1, opts.agendaDays ?? 7);
      focusDay = date;
      popover = null;
      changed(true);
    },
    today() {
      handle.setDate(new Date());
    },
    setView(next) {
      if (!ALL_VIEWS.includes(next)) return;
      if (view !== next) resetScroll = true;
      view = next;
      selection = null;
      popover = null;
      changed(true);
    },
    setOptions(patch) {
      opts = { ...opts, ...patch };
      if ('height' in patch) fit();
      if ('events' in patch) store = [...(patch.events ?? [])];
      const nextView = known(patch.view, view);
      if (nextView !== view) {
        view = nextView;
        resetScroll = true;
      }
      if ('date' in patch) {
        const d = toDate(patch.date);
        if (d) date = focusDay = dayStart(d);
      }
      if ('slotMinutes' in patch || 'slotHeight' in patch || 'dayStartHour' in patch)
        resetScroll = true;
      refreshItems();
      if ('loadEvents' in patch) lastRange = '';
      changed(false);
    },
    refetch: () => load(),
    destroy() {
      if (destroyed) return;
      destroyed = true;
      endDrag();
      sizeWatch?.disconnect();
      clearInterval(nowTimer);
      clearTimeout(announceTimer);
      root.removeEventListener('pointerdown', onPointerDown);
      root.removeEventListener('click', onClick);
      root.removeEventListener('keydown', onKeyDown);
      root.remove();
      if (setHeight) container.style.height = ownHeight;
    },
  };
  return handle;
}
