import { textOf, type TextSource } from './texts';
import { placeFixed } from './elements';

let calendarSeq = 0;

// ------------------------------------------------------------------ date helpers

/** The day of `d` at local midnight. */
export function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

export function addDays(d: Date, n: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}

/** `n` months on, on the same day or the month's last when it is shorter (31 Jan + 1: 29 Feb). */
export function addMonths(d: Date, n: number): Date {
  const first = new Date(d.getFullYear(), d.getMonth() + n, 1);
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  return new Date(first.getFullYear(), first.getMonth(), Math.min(d.getDate(), last));
}

export function sameDay(a: Date | null | undefined, b: Date | null | undefined): boolean {
  return (
    !!a &&
    !!b &&
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

/**
 * The first day of the week in `locale` as `Date.getDay()` counts (0: Sunday): from
 * `Intl.Locale` week info where the engine has it, else Monday, Sunday for the US.
 */
/** `Intl.Locale` week info, as far as it is read here. */
interface WeekInfo {
  firstDay?: unknown;
}

export function firstDayOfWeek(locale?: string): number {
  try {
    const loc = new Intl.Locale(locale ?? new Intl.DateTimeFormat().resolvedOptions().locale);
    // week info is newer than the lib typings: `getWeekInfo()`, earlier a `weekInfo` getter
    const week = loc as Intl.Locale & { getWeekInfo?(): WeekInfo; weekInfo?: WeekInfo };
    const info = week.getWeekInfo?.() ?? week.weekInfo;
    if (info && typeof info.firstDay === 'number') return info.firstDay % 7;
    return loc.region === 'US' || (!loc.region && loc.language === 'en') ? 0 : 1;
  } catch {
    return 1;
  }
}

/** True when `locale` writes hours 1–12 with AM / PM. */
export function uses12Hours(locale?: string): boolean {
  const cycle = new Intl.DateTimeFormat(locale, { hour: 'numeric' }).resolvedOptions().hourCycle;
  return cycle === 'h11' || cycle === 'h12';
}

/** The locale's AM and PM words. */
export function dayPeriods(locale?: string): [string, string] {
  const f = new Intl.DateTimeFormat(locale, { hour: 'numeric', hour12: true });
  const word = (h: number) =>
    f.formatToParts(new Date(2000, 0, 1, h)).find((p) => p.type === 'dayPeriod')?.value ?? '';
  return [word(9) || 'AM', word(21) || 'PM'];
}

// ------------------------------------------------------------------ the calendar

/** How a `Calendar` is set up. */
export interface CalendarOptions {
  /** Where the popup goes while it shows: the grid root (theme, no clipping) or the page. */
  container: HTMLElement;
  /** For the texts (`localeText`) and, when not given here, `locale` and `rtl`. */
  api?: TextSource;
  locale?: string;
  rtl?: boolean;
  /** `range`: the first pick starts a range, the second ends it. Default `single`. */
  mode?: 'single' | 'range';
  /** A row of hours and minutes under the days (date-time). */
  time?: boolean;
  /** Hours 1–12 with AM / PM; default: as the locale writes them. */
  hour12?: boolean;
  /** Days before `min` or after `max` cannot be picked. */
  min?: Date | null;
  max?: Date | null;
  /** Hides the Clear button (a required value). */
  noClear?: boolean;
  /** A day picked (Today included); null: Clear. Single mode. */
  onSelect?: (date: Date | null) => void;
  /** The range so far: `done` once both ends are picked (or on Clear, with both null). */
  onRangeSelect?: (from: Date | null, to: Date | null, done: boolean) => void;
  /** The keyboard moved the active day. */
  onActiveChange?: (date: Date) => void;
  /** Hours or minutes changed in the time row. */
  onTimeChange?: (hours: number, minutes: number) => void;
  /** Enter in the time row. */
  onEnter?: () => void;
  /**
   * Shows an OK button at the end (a date-time, which a pick does not close). With a time row
   * the Today button reads Now: today at the current time, then OK.
   */
  onOk?: () => void;
  /** Shows a Cancel button before OK. */
  onCancel?: () => void;
  /** The popup closed (Escape, a press outside, a scroll). */
  onClose?: () => void;
}

type View = 'days' | 'months';

/**
 * The grid's own calendar: a month of days in the locale (its first day of the week and its
 * names), on a layer of the grid root like the drop-downs, so the theme applies and the cell
 * does not clip it. A title button switches to the months of a year. Single days, ranges
 * (a hover previews the range) and an optional hours : minutes row.
 *
 * Its keys work two ways: the owner keeps the focus (an editor's text box) and passes keys to
 * `handleKey`, pointing `aria-activedescendant` at `activeId`; or `focus()` puts the focus in
 * the day grid itself. A press on the calendar does not take the focus from its owner.
 */
export class Calendar {
  readonly el: HTMLDivElement;
  readonly id: string;
  private readonly title: HTMLButtonElement;
  private readonly body: HTMLDivElement;
  private readonly prev: HTMLButtonElement;
  private readonly next: HTMLButtonElement;
  private hoursBox?: HTMLInputElement;
  private minutesBox?: HTMLInputElement;
  private periodBtn?: HTMLButtonElement;
  private owner?: HTMLElement;
  private anchor?: HTMLElement;

  private view: View = 'days';
  /** The day the keyboard is on; its month is the one shown. */
  private activeDay: Date;
  private value: Date | null = null;
  private from: Date | null = null;
  private to: Date | null = null;
  /** The day under the pointer, for the range preview. */
  private hover: Date | null = null;
  private hours = 0;
  private minutes = 0;

  readonly locale: string | undefined;
  readonly rtl: boolean;
  readonly hour12: boolean;
  private readonly firstDay: number;

  constructor(private readonly o: CalendarOptions) {
    const grid = o.api?.getOptions();
    this.locale = o.locale ?? grid?.locale;
    this.rtl = o.rtl ?? !!grid?.rtl;
    this.hour12 = o.hour12 ?? uses12Hours(this.locale);
    this.firstDay = firstDayOfWeek(this.locale);
    this.activeDay = this.clamp(startOfDay(new Date()));
    this.id = `gn-cal-${++calendarSeq}`;

    const el = (this.el = document.createElement('div'));
    el.className = `gn-calendar${o.mode === 'range' ? ' gn-calendar-range' : ''}`;
    el.id = this.id;
    el.hidden = true;
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', this.t('calendarDialog', 'Choose date'));
    if (this.rtl) el.dir = 'rtl';

    const head = document.createElement('div');
    head.className = 'gn-cal-head';
    this.prev = this.button('gn-cal-nav gn-cal-prev', '', () => this.page(-1));
    this.title = this.button('gn-cal-title', '', () =>
      this.setView(this.view === 'days' ? 'months' : 'days'),
    );
    this.title.id = `${this.id}-title`;
    this.title.setAttribute('aria-live', 'polite');
    this.next = this.button('gn-cal-nav gn-cal-next', '', () => this.page(1));
    head.append(this.prev, this.title, this.next);

    this.body = document.createElement('div');
    this.body.className = 'gn-cal-body';
    this.body.tabIndex = -1;
    this.body.addEventListener('mouseleave', () => {
      if (this.hover) {
        this.hover = null;
        this.render();
      }
    });

    el.append(head, this.body);
    if (o.time) el.appendChild(this.timeRow());

    const foot = document.createElement('div');
    foot.className = 'gn-cal-foot';
    // Today (Now with a time) and Clear at the start; Cancel and OK at the end, as the
    // grid's other popups lay them out
    foot.appendChild(
      o.time
        ? this.button('gn-cal-today gn-cal-now', this.t('calendarNow', 'Now'), () => this.now())
        : this.button('gn-cal-today', this.t('calendarToday', 'Today'), () => this.today()),
    );
    if (!o.noClear)
      foot.appendChild(
        this.button('gn-cal-clear', this.t('calendarClear', 'Clear'), () => this.clear()),
      );
    if (o.onCancel)
      foot.appendChild(
        this.button('gn-cal-cancel', this.t('calendarCancel', 'Cancel'), o.onCancel),
      );
    if (o.onOk)
      foot.appendChild(this.button('gn-cal-ok', this.t('calendarOk', 'OK'), () => this.ok()));
    el.appendChild(foot);

    // the owner keeps the focus; only the time boxes take it
    el.addEventListener('mousedown', (e) => {
      e.stopPropagation(); // not a press on the grid
      if (!(e.target instanceof HTMLInputElement)) e.preventDefault();
    });
    // keys pressed in the calendar itself (focus() or the time row) stay out of the grid
    el.addEventListener('keydown', (e) => {
      if (e.isComposing) return;
      const inTime = e.target instanceof HTMLInputElement || e.target === this.periodBtn;
      if (inTime) this.timeKey(e);
      else if (!this.handleKey(e) && e.key !== 'Tab') e.stopPropagation();
    });
    this.render();
  }

  private t(key: string, fallback: string): string {
    return textOf(this.o.api, key, fallback);
  }

  private button(className: string, text: string, onClick: () => void): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = className;
    b.tabIndex = -1;
    b.textContent = text;
    b.addEventListener('click', onClick);
    return b;
  }

  // -------------------------------------------------------------- state

  /** Shown: in the container (it is put there only while it shows). */
  get open(): boolean {
    return this.el.isConnected && !this.el.hidden;
  }

  /** The day the keyboard is on. */
  get active(): Date {
    return this.activeDay;
  }

  /** The id of the active day's cell, for the owner's `aria-activedescendant`. */
  get activeId(): string {
    return this.cellId(this.activeDay);
  }

  /** The months view is showing (Escape goes back to the days first). */
  get choosingMonth(): boolean {
    return this.view === 'months';
  }

  /** The picked day (single mode); shows its month. */
  setValue(d: Date | null): void {
    this.value = d ? startOfDay(d) : null;
    if (d && this.o.time) {
      this.hours = d.getHours();
      this.minutes = d.getMinutes();
      this.drawTime();
    }
    if (this.value) this.activeDay = this.clamp(this.value);
    this.render();
  }

  /** The picked range (range mode); shows the month of its start. */
  setRange(from: Date | null, to: Date | null): void {
    this.from = from ? startOfDay(from) : null;
    this.to = to ? startOfDay(to) : null;
    if (this.from && this.to && this.to < this.from) [this.from, this.to] = [this.to, this.from];
    if (this.from) this.activeDay = this.clamp(this.from);
    this.render();
  }

  /** The time row's hours and minutes. */
  setTime(hours: number, minutes: number): void {
    this.hours = hours;
    this.minutes = minutes;
    this.drawTime();
  }

  get time(): { hours: number; minutes: number } {
    return { hours: this.hours, minutes: this.minutes };
  }

  /** Moves the keyboard to `d` (kept within min / max) and shows its month. */
  setActive(d: Date, tell = false): void {
    this.activeDay = this.clamp(startOfDay(d));
    if (this.o.mode === 'range' && this.from && !this.to) this.hover = this.activeDay;
    this.render();
    if (tell) this.o.onActiveChange?.(this.activeDay);
  }

  isDisabled(d: Date): boolean {
    const { min, max } = this.o;
    return (!!min && d < startOfDay(min)) || (!!max && d > startOfDay(max));
  }

  private clamp(d: Date): Date {
    const { min, max } = this.o;
    if (min && d < startOfDay(min)) return startOfDay(min);
    if (max && d > startOfDay(max)) return startOfDay(max);
    return d;
  }

  // -------------------------------------------------------------- showing

  /**
   * Shows the calendar under `anchor` (over it when there is no room below), lined up with
   * its start edge. `owner`: the element that keeps the focus (gets `aria-expanded`).
   */
  show(anchor: HTMLElement, owner: HTMLElement = anchor): void {
    this.anchor = anchor;
    this.owner = owner;
    owner.setAttribute('aria-controls', this.id);
    owner.setAttribute('aria-expanded', 'true');
    this.el.hidden = false;
    if (!this.el.isConnected) {
      this.o.container.appendChild(this.el);
      document.addEventListener('mousedown', this.away, true);
      document.addEventListener('scroll', this.scrolled, true);
      window.addEventListener('resize', this.closeNow);
    }
    if (this.view === 'days') owner.setAttribute('aria-activedescendant', this.activeId);
    this.place();
  }

  private place(): void {
    const anchor = this.anchor;
    if (!anchor) return;
    const r = anchor.getBoundingClientRect();
    const s = this.el.style;
    const w = this.el.offsetWidth;
    const h = this.el.offsetHeight || 320;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    // the start edges line up: the left one, the right one in RTL; kept on the screen
    let left = this.rtl ? r.right - w : r.left;
    left = Math.max(4, Math.min(left, vw - w - 4));
    const below = vh - r.bottom;
    s.bottom = '';
    // fixed boxes inside a transformed page are placed from it, not the screen: placeFixed
    placeFixed(this.el, left, below < h + 4 && r.top > below ? r.top - 2 - h : r.bottom + 2);
  }

  private readonly away = (e: Event): void => {
    const target = e.target as Node | null;
    if (target && (this.el.contains(target) || this.anchor?.contains(target))) return;
    this.hide();
  };

  /** A scroll that moves the anchor (the grid, the page) closes it; one inside the box does not. */
  private readonly scrolled = (e: Event): void => {
    const t = e.target;
    const a = this.anchor;
    if (t === document || (t instanceof Node && a && t.contains(a) && !a.contains(t))) this.hide();
  };

  private readonly closeNow = (): void => this.hide();

  hide(): void {
    const was = this.open;
    document.removeEventListener('mousedown', this.away, true);
    document.removeEventListener('scroll', this.scrolled, true);
    window.removeEventListener('resize', this.closeNow);
    this.el.hidden = true;
    this.el.remove();
    this.owner?.setAttribute('aria-expanded', 'false');
    this.owner?.removeAttribute('aria-activedescendant');
    this.hover = null;
    if (this.view !== 'days') this.setView('days');
    if (was) this.o.onClose?.();
  }

  /** Puts the focus in the day grid (a calendar that owns the keyboard). */
  focus(): void {
    this.body.tabIndex = 0;
    this.body.focus();
  }

  destroy(): void {
    this.hide();
  }

  // -------------------------------------------------------------- keys

  /**
   * A key for the calendar: true when it used it (default prevented, not passed on).
   * Days: arrows (mirrored in RTL), PageUp / PageDown a month (with Shift a year), Home / End
   * the week's first / last day, Enter or Space picks. Months: arrows, PageUp / PageDown a
   * year, Enter. Escape goes back from the months, else closes.
   */
  handleKey(e: KeyboardEvent): boolean {
    if (e.ctrlKey || e.metaKey || e.altKey) return false;
    const done = () => {
      e.preventDefault();
      e.stopPropagation();
      return true;
    };
    const side = (k: string) => {
      const step = k === 'ArrowRight' ? 1 : -1;
      return this.rtl ? -step : step;
    };
    const k = e.key;
    if (k === 'Escape') {
      if (this.view === 'months') this.setView('days');
      else if (this.open) this.hide();
      else return false;
      return done();
    }
    const d = this.activeDay;
    if (this.view === 'months') {
      const moves: Record<string, number> = {
        ArrowUp: -3,
        ArrowDown: 3,
        PageUp: -12,
        PageDown: 12,
      };
      if (k === 'ArrowLeft' || k === 'ArrowRight') this.setActive(addMonths(d, side(k)));
      else if (k in moves) this.setActive(addMonths(d, moves[k]));
      else if (k === 'Enter' || k === ' ') this.setView('days');
      else return false;
      return done();
    }
    if (k === 'ArrowLeft' || k === 'ArrowRight') this.setActive(addDays(d, side(k)), true);
    else if (k === 'ArrowUp' || k === 'ArrowDown')
      this.setActive(addDays(d, k === 'ArrowUp' ? -7 : 7), true);
    else if (k === 'PageUp' || k === 'PageDown')
      this.setActive(addMonths(d, (k === 'PageUp' ? -1 : 1) * (e.shiftKey ? 12 : 1)), true);
    else if (k === 'Home') this.setActive(addDays(d, -this.column(d)), true);
    else if (k === 'End') this.setActive(addDays(d, 6 - this.column(d)), true);
    else if (k === 'Enter' || k === ' ') this.pick(d);
    else return false;
    return done();
  }

  /** The column of `d` in a week that starts on the locale's first day. */
  private column(d: Date): number {
    return (d.getDay() - this.firstDay + 7) % 7;
  }

  // -------------------------------------------------------------- picking

  /** Picks `d` as a click does: the value, or an end of the range. */
  pick(d: Date): void {
    const day = startOfDay(d);
    if (this.isDisabled(day)) return;
    this.activeDay = day;
    if (this.o.mode === 'range') {
      if (!this.from || this.to) {
        this.from = day;
        this.to = null;
        this.hover = day;
        this.render();
        this.o.onRangeSelect?.(day, null, false);
        return;
      }
      // the second pick ends it, whichever side of the first it is
      if (day < this.from) [this.from, this.to] = [day, this.from];
      else this.to = day;
      this.hover = null;
      this.render();
      this.o.onRangeSelect?.(this.from, this.to, true);
      return;
    }
    this.value = day;
    this.render();
    this.o.onSelect?.(this.withTime(day));
  }

  /** `d` at the time row's time (date-time), else as it is. */
  withTime(d: Date): Date {
    if (!this.o.time) return d;
    return new Date(d.getFullYear(), d.getMonth(), d.getDate(), this.hours, this.minutes);
  }

  /**
   * Today picks today as a click on its day does: the value, or an end of a range (the first
   * press starts the range, the next ends it). A day out of `min` / `max` is only shown.
   */
  private today(): void {
    const now = startOfDay(new Date());
    this.setView('days');
    if (this.isDisabled(now)) this.setActive(now, true);
    else this.pick(now);
  }

  /** Now (a date-time): today at the current time, then saved as OK does. */
  private now(): void {
    const at = new Date();
    if (this.isDisabled(startOfDay(at))) return this.today();
    this.setTime(at.getHours(), at.getMinutes());
    this.setView('days');
    this.pick(at);
    this.o.onOk?.();
  }

  /** OK: a time still being typed in the time row counts. */
  private ok(): void {
    if (this.hoursBox) this.readTime();
    this.o.onOk?.();
  }

  private clear(): void {
    if (this.o.mode === 'range') {
      this.from = this.to = this.hover = null;
      this.render();
      this.o.onRangeSelect?.(null, null, true);
    } else {
      this.value = null;
      this.render();
      this.o.onSelect?.(null);
    }
  }

  // -------------------------------------------------------------- drawing

  private setView(view: View): void {
    this.view = view;
    this.render();
  }

  /** A month back or on (a year in the months view). */
  private page(dir: number): void {
    this.setActive(addMonths(this.activeDay, this.view === 'months' ? dir * 12 : dir));
  }

  private cellId(d: Date): string {
    return `${this.id}-${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
  }

  private render(): void {
    const loc = this.locale;
    const d = this.activeDay;
    const months = this.view === 'months';
    this.title.textContent = months
      ? new Intl.DateTimeFormat(loc, { year: 'numeric' }).format(d)
      : new Intl.DateTimeFormat(loc, { month: 'long', year: 'numeric' }).format(d);
    this.title.setAttribute(
      'aria-label',
      `${this.title.textContent}, ${this.t('calendarChooseMonth', 'Choose month and year')}`,
    );
    this.title.setAttribute('aria-expanded', String(months));
    this.prev.setAttribute(
      'aria-label',
      months
        ? this.t('calendarPrevYear', 'Previous year')
        : this.t('calendarPrevMonth', 'Previous month'),
    );
    this.next.setAttribute(
      'aria-label',
      months ? this.t('calendarNextYear', 'Next year') : this.t('calendarNextMonth', 'Next month'),
    );
    this.el.classList.toggle('gn-calendar-months', months);
    this.body.replaceChildren(months ? this.monthGrid() : this.dayGrid());
    if (this.owner && this.open) {
      if (months) this.owner.removeAttribute('aria-activedescendant');
      else this.owner.setAttribute('aria-activedescendant', this.activeId);
    }
  }

  private dayGrid(): HTMLElement {
    const loc = this.locale;
    const grid = document.createElement('div');
    grid.className = 'gn-cal-grid';
    grid.setAttribute('role', 'grid');
    grid.setAttribute('aria-labelledby', this.title.id);

    const short = new Intl.DateTimeFormat(loc, { weekday: 'short' });
    const long = new Intl.DateTimeFormat(loc, { weekday: 'long' });
    const head = document.createElement('div');
    head.className = 'gn-cal-row gn-cal-weekdays';
    head.setAttribute('role', 'row');
    for (let i = 0; i < 7; i++) {
      // 7 Jan 2024 was a Sunday
      const day = new Date(2024, 0, 7 + ((this.firstDay + i) % 7));
      const th = document.createElement('div');
      th.className = 'gn-cal-weekday';
      th.setAttribute('role', 'columnheader');
      th.setAttribute('aria-label', long.format(day));
      th.textContent = short.format(day);
      head.appendChild(th);
    }
    grid.appendChild(head);

    const first = new Date(this.activeDay.getFullYear(), this.activeDay.getMonth(), 1);
    const start = addDays(first, -this.column(first));
    const today = startOfDay(new Date());
    const label = new Intl.DateTimeFormat(loc, { dateStyle: 'full' });
    const num = new Intl.DateTimeFormat(loc, { day: 'numeric' });
    // the other end of a range being chosen: the hovered (or keyboard) day
    let lo = this.from;
    let hi = this.to ?? (this.from && this.hover ? this.hover : null);
    if (lo && hi && hi < lo) [lo, hi] = [hi, lo];

    for (let w = 0; w < 6; w++) {
      const row = document.createElement('div');
      row.className = 'gn-cal-row';
      row.setAttribute('role', 'row');
      for (let i = 0; i < 7; i++) {
        const day = addDays(start, w * 7 + i);
        const cell = document.createElement('div');
        cell.className = 'gn-cal-day';
        cell.id = this.cellId(day);
        cell.setAttribute('role', 'gridcell');
        cell.setAttribute('aria-label', label.format(day));
        cell.textContent = num.format(day);
        cell.dataset.date = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
        const selected =
          this.o.mode === 'range'
            ? sameDay(day, this.from) || sameDay(day, this.to)
            : sameDay(day, this.value);
        cell.setAttribute('aria-selected', String(selected));
        if (selected) cell.classList.add('gn-cal-selected');
        if (day.getMonth() !== first.getMonth()) cell.classList.add('gn-cal-outside');
        if (sameDay(day, today)) {
          cell.classList.add('gn-cal-today');
          cell.setAttribute('aria-current', 'date');
        }
        if (sameDay(day, this.activeDay)) cell.classList.add('gn-cal-active');
        if (lo && hi && day >= lo && day <= hi) {
          cell.classList.add('gn-cal-in-range');
          if (sameDay(day, lo)) cell.classList.add('gn-cal-range-start');
          if (sameDay(day, hi)) cell.classList.add('gn-cal-range-end');
          if (!this.to) cell.classList.add('gn-cal-preview');
        }
        if (this.isDisabled(day)) {
          cell.classList.add('gn-cal-disabled');
          cell.setAttribute('aria-disabled', 'true');
        } else {
          cell.addEventListener('click', () => this.pick(day));
          if (this.o.mode === 'range')
            cell.addEventListener('mouseenter', () => {
              if (!this.from || this.to || sameDay(this.hover, day)) return;
              this.hover = day;
              this.render();
            });
        }
        row.appendChild(cell);
      }
      grid.appendChild(row);
    }
    return grid;
  }

  private monthGrid(): HTMLElement {
    const grid = document.createElement('div');
    grid.className = 'gn-cal-months';
    grid.setAttribute('role', 'grid');
    grid.setAttribute('aria-labelledby', this.title.id);
    const name = new Intl.DateTimeFormat(this.locale, { month: 'short' });
    const year = this.activeDay.getFullYear();
    const picked = this.o.mode === 'range' ? this.from : this.value;
    for (let r = 0; r < 4; r++) {
      const row = document.createElement('div');
      row.className = 'gn-cal-row';
      row.setAttribute('role', 'row');
      for (let c = 0; c < 3; c++) {
        const m = r * 3 + c;
        const cell = document.createElement('div');
        cell.className = 'gn-cal-month';
        cell.setAttribute('role', 'gridcell');
        cell.textContent = name.format(new Date(year, m, 1));
        cell.dataset.month = String(m);
        const on = !!picked && picked.getFullYear() === year && picked.getMonth() === m;
        cell.setAttribute('aria-selected', String(on));
        if (on) cell.classList.add('gn-cal-selected');
        if (m === this.activeDay.getMonth()) cell.classList.add('gn-cal-active');
        // a month wholly outside min / max
        const firstDay = new Date(year, m, 1);
        const lastDay = new Date(year, m + 1, 0);
        if (this.isDisabled(firstDay) && this.isDisabled(lastDay)) {
          cell.classList.add('gn-cal-disabled');
          cell.setAttribute('aria-disabled', 'true');
        } else
          cell.addEventListener('click', () => {
            this.activeDay = this.clamp(addMonths(this.activeDay, m - this.activeDay.getMonth()));
            this.setView('days');
          });
        row.appendChild(cell);
      }
      grid.appendChild(row);
    }
    return grid;
  }

  // -------------------------------------------------------------- time row

  private timeRow(): HTMLElement {
    const row = document.createElement('div');
    row.className = 'gn-cal-time';
    const box = (cls: string, label: string) => {
      const b = document.createElement('input');
      b.className = `gn-cal-time-input ${cls}`;
      b.inputMode = 'numeric';
      b.maxLength = 2;
      b.setAttribute('aria-label', label);
      b.addEventListener('change', () => this.readTime());
      b.addEventListener('focus', () => b.select());
      return b;
    };
    this.hoursBox = box('gn-cal-hours', this.t('calendarHours', 'Hours'));
    this.minutesBox = box('gn-cal-minutes', this.t('calendarMinutes', 'Minutes'));
    const sep = document.createElement('span');
    sep.className = 'gn-cal-time-sep';
    sep.textContent = ':';
    // hours : minutes reads left to right in every script
    row.dir = 'ltr';
    row.append(this.hoursBox, sep, this.minutesBox);
    if (this.hour12) {
      this.periodBtn = this.button('gn-cal-period', '', () => {
        this.hours = (this.hours + 12) % 24;
        this.drawTime();
        this.o.onTimeChange?.(this.hours, this.minutes);
      });
      this.periodBtn.tabIndex = 0;
      row.appendChild(this.periodBtn);
    }
    this.drawTime();
    return row;
  }

  private drawTime(): void {
    if (!this.hoursBox || !this.minutesBox) return;
    const h = this.hour12 ? this.hours % 12 || 12 : this.hours;
    this.hoursBox.value = String(h).padStart(2, '0');
    this.minutesBox.value = String(this.minutes).padStart(2, '0');
    if (this.periodBtn)
      this.periodBtn.textContent = dayPeriods(this.locale)[this.hours < 12 ? 0 : 1];
  }

  /** Reads what was typed in the time boxes (out of range: back to what it was). */
  private readTime(): void {
    const h = Number(this.hoursBox!.value);
    const m = Number(this.minutesBox!.value);
    const pm = this.hours >= 12;
    const okH = Number.isInteger(h) && (this.hour12 ? h >= 1 && h <= 12 : h >= 0 && h <= 23);
    if (okH) this.hours = this.hour12 ? (h % 12) + (pm ? 12 : 0) : h;
    if (Number.isInteger(m) && m >= 0 && m <= 59) this.minutes = m;
    this.drawTime();
    this.o.onTimeChange?.(this.hours, this.minutes);
  }

  /** Keys in the time row: Up / Down step, Enter applies (and tells the owner), Escape closes. */
  private timeKey(e: KeyboardEvent): void {
    const t = e.target as HTMLElement;
    if (e.key === 'Tab') return; // round the row as the browser does
    e.stopPropagation();
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const step = e.key === 'ArrowUp' ? 1 : -1;
      if (t === this.minutesBox) this.minutes = (this.minutes + step + 60) % 60;
      else this.hours = (this.hours + (t === this.periodBtn ? 12 : step) + 24) % 24;
      this.drawTime();
      this.o.onTimeChange?.(this.hours, this.minutes);
      (t as HTMLInputElement).select?.();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (t !== this.periodBtn) this.readTime();
      this.o.onEnter?.();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      if (t !== this.periodBtn) this.drawTime();
      this.hide();
    }
  }
}
