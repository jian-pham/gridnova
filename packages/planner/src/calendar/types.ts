// The public types of the event calendar (gridnova-planner/calendar, `createCalendar`).
import type { LocaleText } from 'gridnova/internal';

/** The views of an event calendar. */
export type CalendarView = 'month' | 'week' | 'day' | 'agenda';

/** A date as the calendar reads it: a `Date`, a timestamp, or text (`'2026-03-02T09:30'`). */
export type CalendarDateInput = Date | string | number;

/**
 * An event of the calendar. Fields of your own ride along: they are kept on the object the
 * calendar hands back (`onEventClick`, `onEventChange`, `getEvents`).
 */
export interface CalendarEvent {
  /** Names the event in `updateEvent`, `removeEvent` and `getEvent`. Unique in the calendar. */
  id: string | number;
  /** The text on the event and the start of its name for screen readers. */
  title: string;
  /** When it starts. Text without a time (`'2026-03-02'`) is that day at local midnight. */
  start: CalendarDateInput;
  /**
   * When it ends. For an all-day event the last day it covers (`start: '2026-03-02', end:
   * '2026-03-04'` takes three days); for a timed event the moment it ends. Default one day for
   * an all-day event, `defaultDuration` minutes for a timed one.
   */
  end?: CalendarDateInput;
  /**
   * Shown in the day cells and the all-day row, without a time. Default true when `start` (and
   * `end`, when given) fall on midnight.
   */
  allDay?: boolean;
  /** Any CSS color for the event's edge and tint. Default the theme's accent. */
  color?: string;
  /** False: this event cannot be dragged or resized, whatever the calendar's `editable` says. */
  editable?: boolean;
}

/** A span of time: from `start` up to (not including) `end`. */
export interface CalendarRange {
  /** The first moment of the span. */
  start: Date;
  /** The moment after the span (exclusive). */
  end: Date;
}

/** What the calendar shows now: its view, the days on screen and the title in its header. */
export interface CalendarRangeInfo extends CalendarRange {
  /** The view drawn. */
  view: CalendarView;
  /** The title the header shows (`March 2026`). */
  title: string;
}

/** A range the user selected on empty days or time slots, to create an event there. */
export interface CalendarSelection extends CalendarRange {
  /**
   * The end, as `CalendarEvent.end` reads it: the last selected day when `allDay`, the moment
   * after the last slot otherwise. An event added with this `start`, `end` and `allDay` covers
   * exactly what was selected.
   */
  end: Date;
  /** True when whole days were selected (the month view, the all-day row). */
  allDay: boolean;
  /** The view it was selected in. */
  view: CalendarView;
}

/** A move or a resize the user asks for. Return false from `onEventChange` to refuse it. */
export interface CalendarEventChange<E extends CalendarEvent = CalendarEvent> {
  /** `'move'`: start and end shift together; `'resize'`: only the end changes. */
  kind: 'move' | 'resize';
  /** The event as it will be: a copy of the old one with the new `start`, `end` and `allDay`. */
  event: E;
  /** The event as it was. */
  oldEvent: E;
  /** The new start. */
  start: Date;
  /**
   * The new end, as `CalendarEvent.end` reads it: the last day for an all-day event, the
   * moment it ends for a timed one.
   */
  end: Date;
  /** How the user did it: a pointer drag, the keyboard (Alt+arrows), or the event's popover. */
  source: 'pointer' | 'keyboard' | 'popover';
}

/** Options of `createCalendar`. Every one can change later with `setOptions`. */
export interface EventCalendarOptions<E extends CalendarEvent = CalendarEvent> {
  /** The events, when you have them all. `setEvents` replaces them later. */
  events?: E[];
  /**
   * Fetches the events of the days on screen, each time those days change (`next`, `setView`,
   * …); `refetch` asks again. Its events replace those of the last range. A fetch that a newer
   * one overtakes is dropped.
   */
  loadEvents?: (range: CalendarRange) => Promise<E[]> | E[];
  /**
   * The view shown first.
   * @defaultValue 'month'
   */
  view?: CalendarView;
  /** The day shown first. Default today. */
  date?: CalendarDateInput;
  /**
   * The views offered by the header's buttons, in that order. An empty list hides the buttons.
   * @defaultValue ['month', 'week', 'day', 'agenda']
   */
  views?: CalendarView[];
  /**
   * The header: previous / today / next, the title and the view buttons. False hides it (drive
   * the calendar with `next`, `prev`, `today` and `setView`).
   * @defaultValue true
   */
  header?: boolean;
  /** The first day of the week, as `Date.getDay()` counts (0: Sunday). Default the locale's. */
  firstDay?: number;
  /**
   * Always six weeks in the month view, so its height does not change from month to month.
   * @defaultValue false
   */
  fixedWeeks?: boolean;
  /**
   * Events a day cell of the month view shows before a "+N more" button lists the rest.
   * @defaultValue 3
   */
  dayMaxEvents?: number;
  /**
   * Minutes per slot of the week and day views: the step of a drag and of a selection.
   * @defaultValue 30
   */
  slotMinutes?: number;
  /**
   * Height of a slot in pixels.
   * @defaultValue 24
   */
  slotHeight?: number;
  /**
   * The first hour the week and day views show.
   * @defaultValue 0
   */
  dayStartHour?: number;
  /**
   * The hour the week and day views end at (24: midnight).
   * @defaultValue 24
   */
  dayEndHour?: number;
  /**
   * The hour the week and day views scroll to when drawn.
   * @defaultValue 8
   */
  scrollToHour?: number;
  /**
   * Working hours, unshaded in the week and day views; the rest is shaded. `days` as
   * `Date.getDay()` counts. False: no shading.
   * @defaultValue { start: 9, end: 17, days: [1, 2, 3, 4, 5] }
   */
  businessHours?: { start: number; end: number; days?: number[] } | false;
  /**
   * A line at the current time in the week and day views, moved every minute.
   * @defaultValue true
   */
  nowIndicator?: boolean;
  /**
   * Days the agenda view lists from its date.
   * @defaultValue 7
   */
  agendaDays?: number;
  /**
   * Length in minutes of a timed event without an `end`.
   * @defaultValue 60
   */
  defaultDuration?: number;
  /**
   * Events can be dragged, resized and moved with Alt+arrows or their popover.
   * @defaultValue true
   */
  editable?: boolean;
  /**
   * Empty days and time slots can be selected (drag, or Shift+arrows and Space on days) to
   * create an event (`onSelect`).
   * @defaultValue true
   */
  selectable?: boolean;
  /**
   * A press on an event opens a popover with its time and buttons that move it, unless
   * `onEventClick` calls `preventDefault()` on the event it gets.
   * @defaultValue true
   */
  eventPopover?: boolean;
  /** Formats dates and times, and picks the first day of the week. Default the browser's. */
  locale?: string;
  /** Texts, as the grid's `localeText` (any of the locale packs). */
  localeText?: Partial<LocaleText>;
  /** Classes for the colors, as the grid's `theme` (`gn-theme-dark`, a preset, …). */
  theme?: string;
  /** Lays the calendar out right to left. Default the page's direction. */
  rtl?: boolean;
  /** The calendar's height when the element has none of its own. Default 600px. */
  height?: number | string;
  /** Extra classes for an event's element (to style events by their own fields). */
  eventClass?: (event: E) => string | undefined;
  /** A press on an event, or Enter / Space on it. `preventDefault()` keeps the popover shut. */
  onEventClick?: (event: E, domEvent: Event) => void;
  /**
   * The user moved or resized an event. Return false to refuse: it goes back where it was.
   * The calendar keeps the change in its own events otherwise.
   */
  onEventChange?: (change: CalendarEventChange<E>) => boolean | void;
  /** The user selected empty days or time slots. */
  onSelect?: (selection: CalendarSelection) => void;
  /** The view or the days on screen changed (also once when the calendar is created). */
  onRangeChange?: (info: CalendarRangeInfo) => void;
  /** `loadEvents` failed; the calendar shows a short message and keeps the events it had. */
  onLoadError?: (error: unknown) => void;
}

/** An event calendar, from `createCalendar`. */
export interface EventCalendarHandle<E extends CalendarEvent = CalendarEvent> {
  /** The calendar's root element, inside the element it was created in. */
  readonly element: HTMLElement;
  /** The view shown. */
  readonly view: CalendarView;
  /** The date the view is built around (the day it was set to, at local midnight). */
  readonly date: Date;
  /** The view, the days on screen and the title. */
  readonly range: CalendarRangeInfo;
  /** Replaces every event. */
  setEvents(events: E[]): void;
  /** The events as they are now, changes included. */
  getEvents(): E[];
  /** The event with this id, or undefined. */
  getEvent(id: string | number): E | undefined;
  /** Adds an event (or replaces the one with its id). */
  addEvent(event: E): void;
  /** Changes some fields of an event; returns the event as it is now, or undefined. */
  updateEvent(id: string | number, patch: Partial<E>): E | undefined;
  /** Takes an event away; returns false when there was none with that id. */
  removeEvent(id: string | number): boolean;
  /** Shows the days around `date` in the current view. */
  setDate(date: CalendarDateInput): void;
  /** The next month, week, day or agenda span. */
  next(): void;
  /** The previous month, week, day or agenda span. */
  prev(): void;
  /** Goes to today. */
  today(): void;
  /** Switches the view, keeping the date. */
  setView(view: CalendarView): void;
  /** Changes options; the rest stay. */
  setOptions(options: Partial<EventCalendarOptions<E>>): void;
  /** Asks `loadEvents` again for the days on screen. */
  refetch(): Promise<void>;
  /** Takes the calendar out of the element and stops its timers. */
  destroy(): void;
}
