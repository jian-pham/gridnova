import { textOf, type TextSource } from './texts';

/** Options of a `TimeField`. */
export interface TimeFieldOptions {
  /** Where the boxes' names come from (`localeText`). */
  api?: TextSource;
  /** Hours 1–12 and an AM / PM button. */
  hour12: boolean;
  /** The AM and PM words. */
  periods: [string, string];
  /** A seconds box after the minutes. */
  seconds: boolean;
  /** Minutes Up / Down add in the minutes box. Default 1. */
  step?: number;
  /** After each change made in the boxes (typed, stepped, pasted, AM / PM). */
  onChange?: () => void;
  /** Reads a pasted time as seconds since midnight; null when it names none. */
  parse?: (text: string) => number | null;
  /** An up and a down arrow button over and under each box. */
  spinners?: boolean;
}

/** One box: hours, minutes or seconds. */
interface Part {
  el: HTMLInputElement;
  min: number;
  max: number;
}

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * A time of day in boxes, `hh : mm` or `hh : mm : ss`, with an AM / PM button in 12-hour
 * form: what the `time` editor and the calendar's time row are made of. Digits fill a box and
 * move on to the next; Up / Down step a box, wrapping; Left / Right, `:` and Space move
 * between boxes; Backspace empties one; `a` / `p` set AM / PM; a pasted time fills them all.
 * Enter, Tab and Escape are left to what holds it.
 */
export class TimeField {
  readonly el: HTMLDivElement;
  readonly hours: HTMLInputElement;
  readonly minutes: HTMLInputElement;
  readonly seconds?: HTMLInputElement;
  readonly period?: HTMLButtonElement;
  /** The boxes and the AM / PM button, in order. */
  readonly focusables: HTMLElement[];
  private readonly parts: Part[];
  private pm = false;
  /** The focused box was just entered: a digit starts it over. */
  private fresh = true;

  constructor(private readonly o: TimeFieldOptions) {
    const t = (key: string, fallback: string) => textOf(o.api, key, fallback);
    this.el = document.createElement('div');
    this.el.className = 'gn-time-field';
    // hours : minutes reads left to right in every script
    this.el.dir = 'ltr';

    const part = (cls: string, label: string, min: number, max: number): Part => {
      const el = document.createElement('input');
      el.className = `gn-time-part ${cls}`;
      el.inputMode = 'numeric';
      el.autocomplete = 'off';
      el.maxLength = 2;
      el.placeholder = '--';
      el.setAttribute('role', 'spinbutton');
      el.setAttribute('aria-label', label);
      el.setAttribute('aria-valuemin', String(min));
      el.setAttribute('aria-valuemax', String(max));
      return { el, min, max };
    };
    const hours = o.hour12
      ? part('gn-time-hours', t('calendarHours', 'Hours'), 1, 12)
      : part('gn-time-hours', t('calendarHours', 'Hours'), 0, 23);
    const minutes = part('gn-time-minutes', t('calendarMinutes', 'Minutes'), 0, 59);
    this.parts = [hours, minutes];
    this.hours = hours.el;
    this.minutes = minutes.el;
    if (o.spinners) this.el.classList.add('gn-time-spinners');
    this.el.append(this.column(hours.el, 0), this.sep(), this.column(minutes.el, 1));
    if (o.seconds) {
      const seconds = part('gn-time-seconds', t('calendarSeconds', 'Seconds'), 0, 59);
      this.parts.push(seconds);
      this.seconds = seconds.el;
      this.el.append(this.sep(), this.column(seconds.el, 2));
    }
    if (o.hour12) {
      const b = (this.period = document.createElement('button'));
      b.type = 'button';
      b.className = 'gn-time-period';
      b.setAttribute('aria-label', o.periods.join(' / '));
      b.addEventListener('mousedown', (e) => e.preventDefault());
      b.addEventListener('click', () => {
        this.setPm(!this.pm, true);
        b.focus();
      });
      b.addEventListener('keydown', (e) => this.periodKey(e));
      this.el.appendChild(this.column(b, -1));
      this.setPm(false);
    }
    this.focusables = [...this.parts.map((x) => x.el), ...(this.period ? [this.period] : [])];
    this.parts.forEach((x, i) => this.wire(x, i));
  }

  /** `box` alone, or (with `spinners`) between an up and a down button; `i` -1: AM / PM. */
  private column(box: HTMLElement, i: number): HTMLElement {
    if (!this.o.spinners) return box;
    const col = document.createElement('div');
    col.className = 'gn-time-col';
    const arrow = (up: boolean) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.tabIndex = -1;
      b.className = `gn-time-spin gn-time-${up ? 'up' : 'down'}`;
      b.setAttribute('aria-hidden', 'true');
      // the focus stays where it is: the box being stepped, or the text box that owns the popup
      b.addEventListener('mousedown', (e) => e.preventDefault());
      b.addEventListener('click', () => {
        if (i < 0) this.setPm(!this.pm, true);
        else {
          const by = i === 1 ? this.minuteStep : 1;
          this.spin(i, up ? by : -by, false);
        }
      });
      return b;
    };
    col.append(arrow(true), box, arrow(false));
    return col;
  }

  private get minuteStep(): number {
    return Math.max(1, Math.round(this.o.step ?? 1));
  }

  private sep(): HTMLSpanElement {
    const s = document.createElement('span');
    s.className = 'gn-time-sep';
    s.textContent = ':';
    s.setAttribute('aria-hidden', 'true');
    return s;
  }

  /** The time in the boxes as seconds since midnight: null when all are empty, undefined
   * when they name no time (no hours, or a number out of range). Empty minutes count as 0. */
  get value(): number | null | undefined {
    const nums = this.parts.map((x) => this.numOf(x));
    if (nums.every((n) => n === null)) return null;
    if (nums.some((n) => n === undefined) || nums[0] === null) return undefined;
    const [h, m, s] = nums as Array<number | null>;
    const hours = this.o.hour12 ? (h! % 12) + (this.pm ? 12 : 0) : h!;
    return hours * 3600 + (m ?? 0) * 60 + (s ?? 0);
  }

  /** Fills the boxes with `seconds` since midnight; null empties them. */
  set value(secs: number | null) {
    if (secs === null) {
      this.parts.forEach((x) => this.draw(x, null));
      return;
    }
    const h = Math.floor(secs / 3600);
    this.draw(this.parts[0], this.o.hour12 ? h % 12 || 12 : h);
    this.draw(this.parts[1], Math.floor(secs / 60) % 60);
    if (this.parts[2]) this.draw(this.parts[2], secs % 60);
    this.setPm(h >= 12);
  }

  /** Puts the focus in box `i` (0: hours), its digits selected. */
  focus(i = 0): void {
    const el = this.focusables[Math.max(0, Math.min(this.focusables.length - 1, i))];
    el.focus();
    if (el instanceof HTMLInputElement) el.select();
  }

  /** A digit or `a` / `p` that started an edit: a new time from the hours. */
  start(key: string): void {
    if (/^\d$/.test(key)) {
      this.value = null;
      this.fresh = true;
      this.typeDigit(0, +key);
    } else if (this.o.hour12 && /^[ap]$/i.test(key)) this.setPm(key.toLowerCase() === 'p', true);
  }

  /** The number in a box: null when empty, undefined when it is no number in range. */
  private numOf(x: Part): number | null | undefined {
    const s = x.el.value.trim();
    if (!s) return null;
    if (!/^\d{1,2}$/.test(s)) return undefined;
    const n = +s;
    // 0 in the 12-hour box reads as 12
    if (this.o.hour12 && x === this.parts[0] && n === 0) return 12;
    return n >= x.min && n <= x.max ? n : undefined;
  }

  private draw(x: Part, n: number | null): void {
    x.el.value = n === null ? '' : pad(n);
    if (n === null) x.el.removeAttribute('aria-valuenow');
    else x.el.setAttribute('aria-valuenow', String(n));
  }

  private setPm(on: boolean, tell = false): void {
    this.pm = on;
    if (this.period) this.period.textContent = this.o.periods[on ? 1 : 0];
    if (tell) this.o.onChange?.();
  }

  private changed(): void {
    this.o.onChange?.();
  }

  /** A digit typed in box `i`: a fresh box starts over, a second digit completes it. */
  private typeDigit(i: number, d: number): void {
    const x = this.parts[i];
    const n = this.numOf(x);
    if (!this.fresh && typeof n === 'number' && n * 10 + d <= x.max) {
      this.draw(x, n * 10 + d);
      this.changed();
      this.focus(i + 1);
      return;
    }
    this.draw(x, d);
    this.changed();
    this.fresh = false;
    // no second digit can follow (7 in the minutes, 3 in the hours): on to the next box
    if (d * 10 > x.max) this.focus(i + 1);
  }

  private spin(i: number, by: number, select = true): void {
    const x = this.parts[i];
    const span = x.max - x.min + 1;
    const n = this.numOf(x);
    const from = typeof n === 'number' ? n : by > 0 ? x.min - by : x.max - by;
    this.draw(x, ((((from + by - x.min) % span) + span) % span) + x.min);
    this.changed();
    if (select) x.el.select();
  }

  private wire(x: Part, i: number): void {
    const el = x.el;
    el.addEventListener('focus', () => {
      this.fresh = true;
      el.select();
    });
    el.addEventListener('mouseup', (e) => e.preventDefault());
    // what gets past keydown (IME, autofill, a value set by code) is read as it is
    el.addEventListener('input', () => this.changed());
    el.addEventListener('change', () => this.changed());
    el.addEventListener('paste', (e) => {
      const secs = this.o.parse?.(e.clipboardData?.getData('text') ?? '');
      if (secs == null) return;
      e.preventDefault();
      this.value = secs;
      this.changed();
    });
    el.addEventListener('keydown', (e) => {
      if (e.isComposing || e.ctrlKey || e.metaKey) return;
      const k = e.key;
      const own = () => {
        e.preventDefault();
        e.stopPropagation();
      };
      if (/^\d$/.test(k)) {
        own();
        this.typeDigit(i, +k);
      } else if (k === 'ArrowUp' || k === 'ArrowDown') {
        own();
        const by = i === 1 ? this.minuteStep : 1;
        this.spin(i, k === 'ArrowUp' ? by : -by);
        this.fresh = true;
      } else if (k === 'ArrowRight' || k === ':' || k === '.' || k === ' ') {
        own();
        this.focus(i + 1);
      } else if (k === 'ArrowLeft') {
        own();
        this.focus(i - 1);
      } else if (k === 'Home' || k === 'End') {
        own();
        this.focus(k === 'Home' ? 0 : this.focusables.length - 1);
      } else if (k === 'Backspace' || k === 'Delete') {
        own();
        const empty = !el.value;
        this.draw(x, null);
        this.changed();
        this.fresh = true;
        if (empty && k === 'Backspace') this.focus(i - 1);
      } else if (this.o.hour12 && /^[ap]$/i.test(k)) {
        own();
        this.setPm(k.toLowerCase() === 'p', true);
      } else if (k.length === 1 && !e.altKey) {
        e.preventDefault(); // only digits in a box
      }
    });
  }

  private periodKey(e: KeyboardEvent): void {
    const k = e.key;
    const own = () => {
      e.preventDefault();
      e.stopPropagation();
    };
    if (k === 'ArrowUp' || k === 'ArrowDown' || k === ' ') {
      own();
      this.setPm(!this.pm, true);
    } else if (/^[ap]$/i.test(k)) {
      own();
      this.setPm(k.toLowerCase() === 'p', true);
    } else if (k === 'ArrowLeft' || k === 'Home') {
      own();
      this.focus(k === 'Home' ? 0 : this.parts.length - 1);
    } else if (k === 'ArrowRight' || k === 'End') own();
  }
}
