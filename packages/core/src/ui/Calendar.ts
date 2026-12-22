import { textOf, type TextSource } from './texts';
import { TimeWheel } from './TimeWheel';
import { placePopup } from './elements';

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
  /** The locale for month and day names and the first day of the week. Default: the grid's. */
  locale?: string;
  /** Right to left: the arrows are mirrored. Default: the grid's `rtl`. */
  rtl?: boolean;
  /**
   * `range`: the first pick starts a range, the second ends it.
   * @defaultValue 'single'
   */
  mode?: 'single' | 'range';
  /** A row of hours and minutes under the days (date-time). */
  time?: boolean;
  /** Hours 1–12 with AM / PM; default: as the locale writes them. */
  hour12?: boolean;
  /** Days before `min` or after `max` cannot be picked. */
  min?: Date | null;
  /** The last day that can be picked. */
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

/** What the calendar shows: a month's days, a year's months, a decade's years, a century's
 * decades. The title goes up a level; a pick goes down one. */
type View = 'days' | 'months' | 'years' | 'decades';

/** The view the title opens from each one. */
const UP: Record<View, View> = {
  days: 'months',
  months: 'years',
  years: 'decades',
  decades: 'decades',
};

/** Months a step moves in each view: Left / Right, Up / Down, PageUp / PageDown and the arrows. */
const STEPS: Record<Exclude<View, 'days'>, { side: number; row: number; page: number }> = {
  months: { side: 1, row: 3, page: 12 },
  years: { side: 12, row: 36, page: 120 },
  decades: { side: 120, row: 360, page: 1200 },
};

/** The first year of the decade (or century, `size` 100) of `year`. */
const startOf = (year: number, size: number) => Math.floor(year / size) * size;

/** One cell of the months, years or decades grid. */
interface PeriodCell {
  label: string;
  /** `data-month`, `data-year` or `data-decade`. */
  data: [string, number];
  selected: boolean;
  active: boolean;
  /** Before or after the decade (century) shown: muted. */
  outside?: boolean;
  /** Wholly outside min / max. */
  disabled: boolean;
  pick: () => void;
}

/**
 * The grid's own calendar: a month of days in the locale (its first day of the week and its
 * names), on a layer of the grid root like the drop-downs, so the theme applies and the cell
 * does not clip it. The title goes up to the months of a year, then the years of a decade,
 * then the decades of a century; a pick there comes back down. Single days, ranges
 * (a hover previews the range) and an optional hours : minutes row.
 *
 * Its keys work two ways: the owner keeps the focus (an editor's text box) and passes keys to
 * `handleKey`, pointing `aria-activedescendant` at `activeId`; or `focus()` puts the focus in
 * the day grid itself. A press on the calendar does not take the focus from its owner.
 */
export class Calendar {
  /** The popup element; it is in the container only while it shows. */
  readonly el: HTMLDivElement;
  /** The popup element's id (`gn-cal-N`), unique on the page. */
  readonly id: string;
  private readonly title: HTMLButtonElement;
  private readonly body: HTMLDivElement;
  private readonly prev: HTMLButtonElement;
  private readonly next: HTMLButtonElement;
  private timeField?: TimeWheel;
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

  /** The locale in use: the option's, else the grid's. */
  readonly locale: string | undefined;
  /** True when laid out right to left: the option's, else the grid's `rtl`. */
  readonly rtl: boolean;
  /** True when the time row shows hours 1–12 with AM / PM. */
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
    this.title = this.button('gn-cal-title', '', () => this.setView(UP[this.view]));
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

    if (o.time) {
      // date-time: the days on the start side, the time beside them, the buttons under both
      el.classList.add('gn-calendar-time');
      const days = document.createElement('div');
      days.className = 'gn-cal-main';
      days.append(head, this.body);
      const panes = document.createElement('div');
      panes.className = 'gn-cal-panes';
      panes.append(days, this.timeRow());
      el.appendChild(panes);
    } else el.append(head, this.body);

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

    // the owner keeps the focus; only the time columns take it
    el.addEventListener('mousedown', (e) => {
      e.stopPropagation(); // not a press on the grid
      if (!(e.target as Element).closest?.('.gn-time-list')) e.preventDefault();
    });
    // keys pressed in the calendar itself (focus() or the time row) stay out of the grid
    el.addEventListener('keydown', (e) => {
      if (e.isComposing) return;
      if (this.timeField?.el.contains(e.target as Node)) this.timeKey(e);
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

  /** A months, years or decades view is showing: the arrows and Enter are the calendar's,
   * and Escape goes back a level first. */
  get choosingMonth(): boolean {
    return this.view !== 'days';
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

  /** The time row's hours and minutes. */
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

  /** True when `d` is before `min` or after `max`, so it cannot be picked. */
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
    // the picked hour and minute come to the middle of their columns once they show
    this.timeField?.center();
  }

  private place(): void {
    const anchor = this.anchor;
    if (!anchor) return;
    const r = anchor.getBoundingClientRect();
    const s = this.el.style;
    const w = this.el.offsetWidth;
    const vw = window.innerWidth;
    // the start edges line up: the left one, the right one in RTL; kept on the screen
    let left = this.rtl ? r.right - w : r.left;
    left = Math.max(4, Math.min(left, vw - w - 4));
    s.bottom = '';
    // under or over the anchor, kept on the screen (placePopup, which uses placeFixed)
    placePopup(this.el, r, left);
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

  /** Closes the popup and goes back to the days view; `onClose` is called if it was open. */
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

  /** Closes the popup and stops listening to the page. */
  destroy(): void {
    this.hide();
  }

  // -------------------------------------------------------------- keys

  /**
   * A key for the calendar: true when it used it (default prevented, not passed on).
   * Days: arrows (mirrored in RTL), PageUp / PageDown a month (with Shift a year), Home / End
   * the week's first / last day, Enter or Space picks. Months, years and decades: arrows,
   * PageUp / PageDown a year (a decade, a century), Enter goes down a level. Escape goes back
   * up to the days, a level at a time, else closes.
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
      if (this.view !== 'days') this.setView(this.down());
      else if (this.open) this.hide();
      else return false;
      return done();
    }
    const d = this.activeDay;
    if (this.view !== 'days') {
      const st = STEPS[this.view];
      const moves: Record<string, number> = {
        ArrowUp: -st.row,
        ArrowDown: st.row,
        PageUp: -st.page,
        PageDown: st.page,
      };
      if (k === 'ArrowLeft' || k === 'ArrowRight') this.setActive(addMonths(d, side(k) * st.side));
      else if (k in moves) this.setActive(addMonths(d, moves[k]));
      else if (k === 'Enter' || k === ' ') this.setView(this.down());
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
    if (this.timeField) this.readTime();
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

  /** The view a pick (or Escape) goes down to. */
  private down(): View {
    return this.view === 'decades' ? 'years' : this.view === 'years' ? 'months' : 'days';
  }

  /** A month back or on; a year, a decade or a century in the other views. */
  private page(dir: number): void {
    const months = this.view === 'days' ? 1 : STEPS[this.view].page;
    this.setActive(addMonths(this.activeDay, dir * months));
  }

  /** A year as a number in the locale's digits, without grouping (2024, not 2,024). */
  private yearText(year: number): string {
    return new Intl.NumberFormat(this.locale, { useGrouping: false }).format(year);
  }

  /** `from – to` of years. */
  private yearsText(from: number, to: number): string {
    return `${this.yearText(from)} – ${this.yearText(to)}`;
  }

  private cellId(d: Date): string {
    return `${this.id}-${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
  }

  private render(): void {
    const loc = this.locale;
    const d = this.activeDay;
    const view = this.view;
    const year = d.getFullYear();
    const decade = startOf(year, 10);
    const century = startOf(year, 100);
    this.title.textContent =
      view === 'days'
        ? new Intl.DateTimeFormat(loc, { month: 'long', year: 'numeric' }).format(d)
        : view === 'months'
          ? new Intl.DateTimeFormat(loc, { year: 'numeric' }).format(d)
          : view === 'years'
            ? this.yearsText(decade, decade + 9)
            : this.yearsText(century, century + 99);
    this.title.setAttribute(
      'aria-label',
      `${this.title.textContent}, ${this.t('calendarChooseMonth', 'Choose month and year')}`,
    );
    this.title.setAttribute('aria-expanded', String(view !== 'days'));
    // the top level has nothing above it
    this.title.classList.toggle('gn-cal-title-top', view === 'decades');
    const labels: Record<View, [string, string, string, string]> = {
      days: ['calendarPrevMonth', 'Previous month', 'calendarNextMonth', 'Next month'],
      months: ['calendarPrevYear', 'Previous year', 'calendarNextYear', 'Next year'],
      years: ['calendarPrevDecade', 'Previous decade', 'calendarNextDecade', 'Next decade'],
      decades: ['calendarPrevCentury', 'Previous century', 'calendarNextCentury', 'Next century'],
    };
    const [pk, pf, nk, nf] = labels[view];
    this.prev.setAttribute('aria-label', this.t(pk, pf));
    this.next.setAttribute('aria-label', this.t(nk, nf));
    this.el.classList.toggle('gn-calendar-months', view !== 'days');
    this.el.classList.toggle('gn-calendar-years', view === 'years');
    this.el.classList.toggle('gn-calendar-decades', view === 'decades');
    this.body.replaceChildren(
      view === 'days'
        ? this.dayGrid()
        : view === 'months'
          ? this.monthGrid()
          : view === 'years'
            ? this.yearGrid()
            : this.decadeGrid(),
    );
    if (this.owner && this.open) {
      if (view !== 'days') this.owner.removeAttribute('aria-activedescendant');
      else this.owner.setAttribute('aria-activedescendant', this.activeId);
      // a view of another height (months, five or six weeks) stays on the screen
      this.place();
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

  /** A grid of 12 cells, 3 a row: the months, years or decades view. */
  private periodGrid(className: string, cellClass: string, cells: PeriodCell[]): HTMLElement {
    const grid = document.createElement('div');
    grid.className = className;
    grid.setAttribute('role', 'grid');
    grid.setAttribute('aria-labelledby', this.title.id);
    for (let r = 0; r < cells.length / 3; r++) {
      const row = document.createElement('div');
      row.className = 'gn-cal-row';
      row.setAttribute('role', 'row');
      for (const c of cells.slice(r * 3, r * 3 + 3)) {
        const cell = document.createElement('div');
        cell.className = cellClass;
        cell.setAttribute('role', 'gridcell');
        cell.textContent = c.label;
        cell.dataset[c.data[0]] = String(c.data[1]);
        cell.setAttribute('aria-selected', String(c.selected));
        if (c.selected) cell.classList.add('gn-cal-selected');
        if (c.active) cell.classList.add('gn-cal-active');
        if (c.outside) cell.classList.add('gn-cal-outside');
        if (c.disabled) {
          cell.classList.add('gn-cal-disabled');
          cell.setAttribute('aria-disabled', 'true');
        } else cell.addEventListener('click', c.pick);
        row.appendChild(cell);
      }
      grid.appendChild(row);
    }
    return grid;
  }

  /** The day picked (the range's start): what the months, years and decades mark. */
  private get picked(): Date | null {
    return this.o.mode === 'range' ? this.from : this.value;
  }

  /** True when no day from `first` to `last` can be picked. */
  private allDisabled(first: Date, last: Date): boolean {
    const { min, max } = this.o;
    return (!!max && first > startOfDay(max)) || (!!min && last < startOfDay(min));
  }

  /** Moves to `year` (the active month and day kept where they can be) and goes down a level. */
  private goToYear(year: number, view: View): void {
    this.activeDay = this.clamp(
      addMonths(this.activeDay, (year - this.activeDay.getFullYear()) * 12),
    );
    this.setView(view);
  }

  private monthGrid(): HTMLElement {
    const name = new Intl.DateTimeFormat(this.locale, { month: 'short' });
    const year = this.activeDay.getFullYear();
    const picked = this.picked;
    const cells: PeriodCell[] = [];
    for (let m = 0; m < 12; m++)
      cells.push({
        label: name.format(new Date(year, m, 1)),
        data: ['month', m],
        selected: !!picked && picked.getFullYear() === year && picked.getMonth() === m,
        active: m === this.activeDay.getMonth(),
        disabled: this.allDisabled(new Date(year, m, 1), new Date(year, m + 1, 0)),
        pick: () => {
          this.activeDay = this.clamp(addMonths(this.activeDay, m - this.activeDay.getMonth()));
          this.setView('days');
        },
      });
    return this.periodGrid('gn-cal-months', 'gn-cal-month', cells);
  }

  /** The decade's ten years, with the year before and after it, muted. */
  private yearGrid(): HTMLElement {
    const year = this.activeDay.getFullYear();
    const first = startOf(year, 10) - 1;
    const picked = this.picked;
    const cells: PeriodCell[] = [];
    for (let y = first; y < first + 12; y++)
      cells.push({
        label: this.yearText(y),
        data: ['year', y],
        selected: !!picked && picked.getFullYear() === y,
        active: y === year,
        outside: y === first || y === first + 11,
        disabled: this.allDisabled(new Date(y, 0, 1), new Date(y, 11, 31)),
        pick: () => this.goToYear(y, 'months'),
      });
    return this.periodGrid('gn-cal-months gn-cal-years', 'gn-cal-month gn-cal-year', cells);
  }

  /** The century's ten decades, with the decade before and after it, muted. */
  private decadeGrid(): HTMLElement {
    const year = this.activeDay.getFullYear();
    const first = startOf(year, 100) - 10;
    const picked = this.picked;
    const cells: PeriodCell[] = [];
    for (let y = first; y < first + 120; y += 10)
      cells.push({
        label: this.yearsText(y, y + 9),
        data: ['decade', y],
        selected: !!picked && startOf(picked.getFullYear(), 10) === y,
        active: startOf(year, 10) === y,
        outside: y === first || y === first + 110,
        disabled: this.allDisabled(new Date(y, 0, 1), new Date(y + 9, 11, 31)),
        // the decade's years, the active year moved into it
        pick: () => this.goToYear(y + (year % 10), 'years'),
      });
    return this.periodGrid('gn-cal-months gn-cal-decades', 'gn-cal-month gn-cal-decade', cells);
  }

  // -------------------------------------------------------------- time row

  private timeRow(): HTMLElement {
    const row = document.createElement('div');
    row.className = 'gn-cal-time';
    const field = (this.timeField = new TimeWheel({
      api: this.o.api,
      hour12: this.hour12,
      periods: dayPeriods(this.locale),
      seconds: false,
      onChange: () => this.readTime(false),
    }));
    // the names the calendar's own styles and tests know its columns by
    const [hours, minutes, period] = field.focusables;
    hours.classList.add('gn-cal-hours');
    minutes.classList.add('gn-cal-minutes');
    period?.classList.add('gn-cal-period');
    row.appendChild(field.el);
    this.drawTime();
    return row;
  }

  private drawTime(): void {
    if (this.timeField) this.timeField.value = this.hours * 3600 + this.minutes * 60;
  }

  /**
   * Reads the time row: a time it names is the calendar's (and the owner is told); columns
   * that name none are put back to the last one when `restore` (OK, Enter, Escape).
   */
  private readTime(restore = true): void {
    const secs = this.timeField!.value;
    if (typeof secs === 'number') {
      this.hours = Math.floor(secs / 3600);
      this.minutes = Math.floor(secs / 60) % 60;
      this.o.onTimeChange?.(this.hours, this.minutes);
    } else if (restore) this.drawTime();
  }

  /** Keys the time row leaves: Enter applies (and tells the owner), Escape closes. */
  private timeKey(e: KeyboardEvent): void {
    if (e.key === 'Tab') return; // round the row as the browser does
    e.stopPropagation();
    if (e.key === 'Enter') {
      e.preventDefault();
      this.readTime();
      this.o.onEnter?.();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      this.drawTime();
      this.hide();
    }
  }
}
