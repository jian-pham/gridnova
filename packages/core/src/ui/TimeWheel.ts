import { textOf, type TextSource } from './texts';

/** Options of a `TimeWheel`. */
export interface TimeWheelOptions {
  /** Where the columns' names come from (`localeText`). */
  api?: TextSource;
  /** Hours 1–12 and an AM / PM column. */
  hour12: boolean;
  /** The AM and PM words. */
  periods: [string, string];
  /**
   * A seconds column.
   * @defaultValue true
   */
  seconds?: boolean;
  /**
   * Minutes Up / Down and the minutes arrows move.
   * @defaultValue 1
   */
  step?: number;
  /** After each change made in the columns (a click, a key, an arrow). */
  onChange?: () => void;
}

/** One column: hours, minutes, seconds or AM / PM. */
interface Column {
  list: HTMLDivElement;
  items: HTMLDivElement[];
  /** The values of the items, in order. */
  values: number[];
  /** The picked item's index, -1 for none. */
  at: number;
  /** Items Up / Down move. */
  step: number;
}

const pad = (n: number) => String(n).padStart(2, '0');
const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);
let itemSeq = 0;

/** How long typed digits add up to one number (`1` then `4`: 14). */
const TYPEAHEAD_MS = 800;

/**
 * A time of day in scrolling columns, hours | minutes (| seconds) (| AM / PM): the time popup's
 * and the date-time calendar's picker. A click on a value picks it; the picked value of each column sits in the middle,
 * marked. Each column is a listbox the keyboard can enter: Up / Down move (the minutes by
 * `step`), PageUp / PageDown by 5, Home / End to the ends, Left / Right to the next column,
 * digits pick by typing (`4`, `14`), `a` / `p` set AM / PM. An arrow over and under each
 * column steps it too. Enter, Tab and Escape are left to what holds it.
 */
export class TimeWheel {
  readonly el: HTMLDivElement;
  /** The columns' listboxes, in order. */
  readonly focusables: HTMLElement[];
  private readonly cols: Column[];
  private readonly hours: Column;
  private readonly minutes: Column;
  private readonly seconds?: Column;
  private readonly period?: Column;
  private typed = '';
  private typedAt = 0;

  constructor(private readonly o: TimeWheelOptions) {
    const t = (key: string, fallback: string) => textOf(o.api, key, fallback);
    this.el = document.createElement('div');
    this.el.className = 'gn-time-wheel';
    // hours | minutes | seconds reads left to right in every script
    this.el.dir = 'ltr';
    const step = Math.max(1, Math.min(59, Math.round(o.step ?? 1)));
    const hours = o.hour12 ? range(1, 12) : range(0, 23);
    this.hours = this.column('gn-time-hours', t('calendarHours', 'Hours'), hours, pad, 1);
    this.minutes = this.column(
      'gn-time-minutes',
      t('calendarMinutes', 'Minutes'),
      range(0, 59),
      pad,
      step,
    );
    this.cols = [this.hours, this.minutes];
    if (o.seconds !== false) {
      this.seconds = this.column(
        'gn-time-seconds',
        t('calendarSeconds', 'Seconds'),
        range(0, 59),
        pad,
        1,
      );
      this.cols.push(this.seconds);
    }
    if (o.hour12) {
      this.period = this.column(
        'gn-time-period',
        o.periods.join(' / '),
        [0, 1],
        (v) => o.periods[v],
        1,
      );
      this.cols.push(this.period);
    }
    this.focusables = this.cols.map((c) => c.list);
  }

  /** The time picked as seconds since midnight: null when nothing is picked, undefined when
   * no hour is (minutes and seconds not picked count as 0). */
  get value(): number | null | undefined {
    const [h, m, s] = [this.hours, this.minutes, this.seconds].map((c) =>
      !c || c.at < 0 ? null : c.values[c.at],
    );
    if (h === null && m === null && s === null) return null;
    if (h === null) return undefined;
    const pm = this.period ? this.period.at === 1 : false;
    const hours = this.o.hour12 ? (h % 12) + (pm ? 12 : 0) : h;
    return hours * 3600 + (m ?? 0) * 60 + (s ?? 0);
  }

  /** Picks `seconds` since midnight in the columns; null picks nothing. */
  set value(secs: number | null) {
    if (secs === null) {
      this.cols.forEach((c) => this.pick(c, -1, false));
      return;
    }
    const h = Math.floor(secs / 3600);
    const hour = this.o.hour12 ? h % 12 || 12 : h;
    this.pick(this.hours, this.hours.values.indexOf(hour), false);
    this.pick(this.minutes, Math.floor(secs / 60) % 60, false);
    if (this.seconds) this.pick(this.seconds, secs % 60, false);
    if (this.period) this.pick(this.period, h >= 12 ? 1 : 0, false);
  }

  /** Puts the focus in column `i` (0: hours). */
  focus(i = 0): void {
    const c = this.cols[Math.max(0, Math.min(this.cols.length - 1, i))];
    c.list.focus();
    // a column with nothing picked starts on its first value
    if (c.at < 0) this.pick(c, 0, true);
  }

  /** Scrolls the picked values into the middle of their columns: once it shows. */
  center(): void {
    this.cols.forEach((c) => this.scrollTo(c, false));
  }

  private column(
    cls: string,
    label: string,
    values: number[],
    text: (v: number) => string,
    step: number,
  ): Column {
    const wrap = document.createElement('div');
    wrap.className = `gn-time-wcol ${cls}`;
    const list = document.createElement('div');
    list.className = 'gn-time-list';
    list.tabIndex = 0;
    list.setAttribute('role', 'listbox');
    list.setAttribute('aria-label', label);
    const c: Column = { list, items: [], values, at: -1, step };
    c.items = values.map((v, i) => {
      const item = document.createElement('div');
      item.className = 'gn-time-item';
      item.setAttribute('role', 'option');
      item.setAttribute('aria-selected', 'false');
      item.id = `gn-time-item-${++itemSeq}`;
      item.dataset.value = String(v);
      item.textContent = text(v);
      item.addEventListener('click', () => this.pick(c, i, true));
      return item;
    });
    list.append(...c.items);
    list.addEventListener('keydown', (e) => this.key(e, c));
    const arrow = (up: boolean) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.tabIndex = -1;
      b.className = `gn-time-spin gn-time-${up ? 'up' : 'down'}`;
      b.setAttribute('aria-hidden', 'true');
      b.addEventListener('mousedown', (e) => e.preventDefault());
      b.addEventListener('click', () => this.move(c, up ? -c.step : c.step, true));
      return b;
    };
    wrap.append(arrow(true), list, arrow(false));
    this.el.appendChild(wrap);
    return c;
  }

  /** Picks item `i` of `c` (-1: none); `tell`: a change by the user, scrolled smoothly. */
  private pick(c: Column, i: number, tell: boolean): void {
    if (c.at >= 0) {
      c.items[c.at].classList.remove('gn-time-picked');
      c.items[c.at].setAttribute('aria-selected', 'false');
    }
    c.at = i;
    if (i >= 0) {
      c.items[i].classList.add('gn-time-picked');
      c.items[i].setAttribute('aria-selected', 'true');
      c.list.setAttribute('aria-activedescendant', c.items[i].id);
    } else c.list.removeAttribute('aria-activedescendant');
    this.scrollTo(c, tell);
    if (tell) this.o.onChange?.();
  }

  /** `by` items on, wrapping round the column; from the first when nothing is picked. */
  private move(c: Column, by: number, tell: boolean): void {
    const n = c.items.length;
    const from = c.at < 0 ? (by > 0 ? -by : n - by) : c.at;
    // the minutes by `step` land on its multiples
    let to = from + by;
    if (c.step > 1 && c.at >= 0)
      to =
        by > 0 ? Math.floor(from / c.step) * c.step + by : Math.ceil(from / c.step) * c.step + by;
    this.pick(c, ((to % n) + n) % n, tell);
  }

  /** The picked item in the middle of its column. */
  private scrollTo(c: Column, smooth: boolean): void {
    const item = c.items[c.at];
    if (!item) return;
    const top = item.offsetTop - (c.list.clientHeight - item.offsetHeight) / 2;
    if (typeof c.list.scrollTo === 'function')
      c.list.scrollTo({ top, behavior: smooth ? 'smooth' : 'auto' });
    else c.list.scrollTop = top;
  }

  private key(e: KeyboardEvent, c: Column): void {
    if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key;
    const i = this.cols.indexOf(c);
    const own = () => {
      e.preventDefault();
      e.stopPropagation();
    };
    if (k === 'ArrowDown' || k === 'ArrowUp') {
      own();
      this.move(c, k === 'ArrowDown' ? c.step : -c.step, true);
    } else if (k === 'PageDown' || k === 'PageUp') {
      own();
      this.move(c, (k === 'PageDown' ? 5 : -5) * c.step, true);
    } else if (k === 'Home' || k === 'End') {
      own();
      this.pick(c, k === 'Home' ? 0 : c.items.length - 1, true);
    } else if (k === 'ArrowRight' || k === 'ArrowLeft' || k === ':' || k === ' ') {
      own();
      this.focus(i + (k === 'ArrowLeft' ? -1 : 1));
    } else if (/^\d$/.test(k) && c !== this.period) {
      own();
      this.typeDigit(c, i, k);
    } else if (this.period && /^[ap]$/i.test(k)) {
      own();
      this.pick(this.period, k.toLowerCase() === 'p' ? 1 : 0, true);
    }
  }

  /** Digits typed in a column pick the value they name: `1` then `4` is 14; a number no
   * second digit can follow moves on to the next column. */
  private typeDigit(c: Column, i: number, d: string): void {
    const now = Date.now();
    const joined =
      now - this.typedAt < TYPEAHEAD_MS && this.typed.length === 1 ? this.typed + d : d;
    this.typedAt = now;
    const max = c.values[c.values.length - 1];
    let n = Number(joined);
    let at = c.values.indexOf(n);
    let digits = joined.length;
    if (at < 0 && digits === 2) {
      // two digits that name nothing (`9` then `9` in the hours): the last one alone
      n = Number(d);
      at = c.values.indexOf(n);
      digits = 1;
    }
    if (at >= 0) this.pick(c, at, true);
    if (digits === 2 || n * 10 > max) {
      this.typed = '';
      this.focus(i + 1);
    } else this.typed = d;
  }
}
