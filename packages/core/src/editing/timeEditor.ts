import type { CellEditor, EditorFactory, EditorParams, RowData } from '../types';
import { dayPeriods, uses12Hours } from '../ui/Calendar';
import { textOf } from '../ui/texts';
import { timeOfValue } from '../utils/timeOfDay';

/** Options of the time editor (`editor: 'time'`, the column's `timeInput`). */
export interface TimeEditorOptions {
  /** Minutes Up / Down add or take in the minutes box. Default 1. */
  step?: number;
  /** The earliest time that can be entered, as `'HH:mm'` or `'HH:mm:ss'`. */
  min?: string;
  /** The latest time that can be entered, as `'HH:mm'` or `'HH:mm:ss'`. */
  max?: string;
  /** Hours 1–12 with an AM / PM box. Default: as the locale writes them. */
  hour12?: boolean;
  /** Overrides the grid's `locale` (the AM / PM words). */
  locale?: string;
}

const MARKS = /[\u200e\u200f\u061c]/g;
const pad = (n: number) => String(n).padStart(2, '0');
const DAY = 24 * 3600;

/**
 * Reads a typed time of day as seconds since midnight: `14:30`, `14:30:15`, `1430`, `9`,
 * `2:30 PM`, `2pm` (the locale's AM / PM words, or am / pm). Null when it names no time.
 */
export function parseTimeText(text: string, locale?: string): number | null {
  const s = text.replace(MARKS, '').trim();
  if (!s) return null;
  const t = /^(\d{1,2})(?:[:.h]?(\d{2}))?(?::(\d{2}))?\s*([^\d\s]*)$/i.exec(s);
  if (!t) return null;
  let h = +t[1];
  const m = t[2] === undefined ? 0 : +t[2];
  const sec = t[3] === undefined ? 0 : +t[3];
  const word = t[4].toLowerCase().replace(/\./g, '');
  if (word) {
    const [am, pm] = dayPeriods(locale).map((w) => w.toLowerCase().replace(/\./g, ''));
    const isPm = word === pm || word === 'pm' || word === 'p';
    const isAm = word === am || word === 'am' || word === 'a';
    if ((!isPm && !isAm) || h < 1 || h > 12) return null;
    h = (h % 12) + (isPm ? 12 : 0);
  }
  if (h > 23 || m > 59 || sec > 59) return null;
  return h * 3600 + m * 60 + sec;
}

/** `seconds` back in the type the cell had: the day of a Date, timestamp or ISO text is kept. */
function withTime(old: unknown, seconds: number): Date | number | string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor(seconds / 60) % 60;
  const s = seconds % 60;
  if (old instanceof Date && !isNaN(old.getTime()))
    return new Date(old.getFullYear(), old.getMonth(), old.getDate(), h, m, s);
  if (typeof old === 'number' && Number.isFinite(old)) {
    const d = new Date(old);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m, s).getTime();
  }
  const day = typeof old === 'string' ? /^(\d{4}-\d{2}-\d{2})[T\s]/.exec(old.trim()) : null;
  return `${day ? `${day[1]}T` : ''}${pad(h)}:${pad(m)}:${pad(s)}`;
}

/** One box of the three: hours, minutes or seconds. */
interface Part {
  el: HTMLInputElement;
  /** The number in it, or null when empty. */
  value: number | null;
  min: number;
  max: number;
  /** The most a first digit can be and still start a two-digit number (2 for 0–23). */
  firstMax: number;
}

function buildTimeEditor<T>(p: EditorParams<T>, opts: TimeEditorOptions): CellEditor {
  const locale = opts.locale ?? p.api.getOptions().locale;
  const hour12 = opts.hour12 ?? uses12Hours(locale);
  const step = Math.max(1, Math.min(59, Math.round(opts.step ?? 1)));
  const min = (opts.min ? parseTimeText(opts.min) : null) ?? 0;
  const max = (opts.max ? parseTimeText(opts.max) : null) ?? DAY - 1;
  const t = (key: string, fallback: string) => textOf(p.api, key, fallback);
  const [amText, pmText] = dayPeriods(locale);
  const start = timeOfValue(p.value);

  const wrap = document.createElement('div');
  wrap.className = 'gn-editor gn-editor-time';
  wrap.setAttribute('role', 'group');
  wrap.setAttribute('aria-label', p.column.header || p.column.colId);
  const field = document.createElement('div');
  field.className = 'gn-time-field';
  wrap.appendChild(field);

  const part = (cls: string, label: string, lo: number, hi: number): Part => {
    const el = document.createElement('input');
    el.className = `gn-time-part ${cls}`;
    el.inputMode = 'numeric';
    el.autocomplete = 'off';
    el.maxLength = 2;
    el.placeholder = '--';
    el.setAttribute('role', 'spinbutton');
    el.setAttribute('aria-label', label);
    el.setAttribute('aria-valuemin', String(lo));
    el.setAttribute('aria-valuemax', String(hi));
    return { el, value: null, min: lo, max: hi, firstMax: Math.floor(hi / 10) };
  };
  const hours = hour12
    ? part('gn-time-hours', t('calendarHours', 'Hours'), 1, 12)
    : part('gn-time-hours', t('calendarHours', 'Hours'), 0, 23);
  const minutes = part('gn-time-minutes', t('calendarMinutes', 'Minutes'), 0, 59);
  const seconds = part('gn-time-seconds', t('calendarSeconds', 'Seconds'), 0, 59);
  const parts = [hours, minutes, seconds];

  let pm = start !== null && start >= 12 * 3600;
  let period: HTMLButtonElement | undefined;
  const sep = () => {
    const s = document.createElement('span');
    s.className = 'gn-time-sep';
    s.textContent = ':';
    s.setAttribute('aria-hidden', 'true');
    return s;
  };
  // hours : minutes : seconds reads left to right in every script
  field.dir = 'ltr';
  field.append(hours.el, sep(), minutes.el, sep(), seconds.el);
  if (hour12) {
    period = document.createElement('button');
    period.type = 'button';
    period.className = 'gn-time-period';
    period.setAttribute('aria-label', `${amText} / ${pmText}`);
    period.addEventListener('mousedown', (e) => e.preventDefault());
    period.addEventListener('click', () => {
      setPm(!pm);
      period!.focus();
    });
    field.appendChild(period);
  }
  const focusables: HTMLElement[] = [...parts.map((x) => x.el), ...(period ? [period] : [])];

  const draw = (x: Part) => {
    x.el.value = x.value === null ? '' : pad(x.value);
    if (x.value === null) x.el.removeAttribute('aria-valuenow');
    else x.el.setAttribute('aria-valuenow', String(x.value));
  };
  function setPm(on: boolean) {
    pm = on;
    if (period) period.textContent = on ? pmText : amText;
    check();
  }

  /** Fills the boxes with `seconds` since midnight (null: empties them). */
  const fill = (secs: number | null) => {
    if (secs === null) parts.forEach((x) => (x.value = null));
    else {
      const h = Math.floor(secs / 3600);
      hours.value = hour12 ? h % 12 || 12 : h;
      minutes.value = Math.floor(secs / 60) % 60;
      seconds.value = secs % 60;
      pm = h >= 12;
    }
    parts.forEach(draw);
    setPm(pm);
  };

  /** What the boxes hold: null (all empty), undefined (no valid time), else seconds. */
  const read = (): number | null | undefined => {
    if (parts.every((x) => x.value === null)) return null;
    if (hours.value === null) return undefined;
    const h = hour12 ? (hours.value % 12) + (pm ? 12 : 0) : hours.value;
    const secs = h * 3600 + (minutes.value ?? 0) * 60 + (seconds.value ?? 0);
    return secs >= min && secs <= max ? secs : undefined;
  };

  function check() {
    const ok = read() !== undefined;
    wrap.classList.toggle('gn-time-invalid', !ok);
    for (const x of parts) {
      if (ok) x.el.removeAttribute('aria-invalid');
      else x.el.setAttribute('aria-invalid', 'true');
    }
  }

  const go = (i: number) => {
    const el = focusables[Math.max(0, Math.min(focusables.length - 1, i))];
    el.focus();
    if (el instanceof HTMLInputElement) el.select();
  };

  /** A digit typed in a box: a fresh box starts over, a second digit completes the number. */
  let fresh = true;
  const typeDigit = (x: Part, i: number, d: number) => {
    if (!fresh && x.value !== null && x.value * 10 + d <= x.max) {
      x.value = x.value * 10 + d;
      draw(x);
      check();
      go(i + 1);
      return;
    }
    x.value = d;
    draw(x);
    check();
    fresh = false;
    // no second digit can follow (7 in the minutes, 3 in the hours): on to the next box
    if (d > x.firstMax) go(i + 1);
  };

  const spin = (x: Part, by: number) => {
    const span = x.max - x.min + 1;
    const from = x.value ?? (by > 0 ? x.min - by : x.max - by);
    x.value = ((((from + by - x.min) % span) + span) % span) + x.min;
    draw(x);
    check();
    x.el.select();
  };

  parts.forEach((x, i) => {
    x.el.addEventListener('focus', () => {
      fresh = true;
      x.el.select();
    });
    x.el.addEventListener('mouseup', (e) => e.preventDefault());
    // the boxes take keys one by one; what gets past keydown (IME, autofill) is read here
    x.el.addEventListener('input', () => {
      const n = parseInt(x.el.value.replace(/\D/g, ''), 10);
      x.value = Number.isNaN(n) ? null : Math.min(x.max, Math.max(x.min, n));
      check();
    });
    x.el.addEventListener('paste', (e) => {
      const secs = parseTimeText(e.clipboardData?.getData('text') ?? '', locale);
      if (secs === null) return;
      e.preventDefault();
      fill(secs);
      check();
    });
    x.el.addEventListener('keydown', (e) => {
      if (e.isComposing || e.ctrlKey || e.metaKey) return;
      const k = e.key;
      const own = () => {
        e.preventDefault();
        e.stopPropagation();
      };
      if (/^\d$/.test(k)) {
        own();
        typeDigit(x, i, +k);
      } else if (k === 'ArrowUp' || k === 'ArrowDown') {
        own();
        const by = x === minutes ? step : 1;
        spin(x, k === 'ArrowUp' ? by : -by);
        fresh = true;
      } else if (k === 'ArrowRight' || k === ':' || k === '.' || k === ' ') {
        own();
        go(i + 1);
      } else if (k === 'ArrowLeft') {
        own();
        go(i - 1);
      } else if (k === 'Home' || k === 'End') {
        own();
        go(k === 'Home' ? 0 : focusables.length - 1);
      } else if (k === 'Backspace' || k === 'Delete') {
        own();
        if (x.value === null && k === 'Backspace') go(i - 1);
        x.value = null;
        draw(x);
        check();
        fresh = true;
      } else if (hour12 && /^[ap]$/i.test(k)) {
        own();
        setPm(k.toLowerCase() === 'p');
      } else if (k.length === 1 && !e.altKey) {
        e.preventDefault(); // only digits in a box
      }
      // Enter, Tab and Escape: the grid's
    });
  });

  period?.addEventListener('keydown', (e) => {
    const k = e.key;
    const own = () => {
      e.preventDefault();
      e.stopPropagation();
    };
    if (k === 'ArrowUp' || k === 'ArrowDown' || k === ' ') {
      own();
      setPm(!pm);
    } else if (/^[ap]$/i.test(k)) {
      own();
      setPm(k.toLowerCase() === 'p');
    } else if (k === 'ArrowLeft' || k === 'Home') {
      own();
      go(k === 'Home' ? 0 : parts.length - 1);
    } else if (k === 'ArrowRight' || k === 'End') own();
  });

  // a press on the editor outside the boxes goes to the hours
  wrap.addEventListener('mousedown', (e) => {
    if (!focusables.includes(e.target as HTMLElement)) {
      e.preventDefault();
      go(0);
    }
  });

  fill(start);

  return {
    el: wrap,
    focus() {
      go(0);
      const k = p.initialKey;
      if (k && /^\d$/.test(k)) {
        // a digit that started the edit is the first of a new time
        parts.forEach((x) => (x.value = null));
        parts.forEach(draw);
        typeDigit(hours, 0, +k);
      } else if (k && hour12 && /^[ap]$/i.test(k)) setPm(k.toLowerCase() === 'p');
    },
    getValue() {
      const secs = read();
      // boxes that name no time (or one out of bounds) keep the old value
      if (secs === undefined) return p.value;
      if (secs === null) return p.column.def.required ? p.value : null;
      if (secs === start) return p.value;
      return withTime(p.value, secs);
    },
  };
}

/**
 * A time of day in three boxes, hours : minutes : seconds (and AM / PM where the locale uses
 * it, or with `hour12`). Digits fill a box and move on to the next; Up / Down step the box
 * (the minutes by `step`); Left / Right, `:` and Space move between boxes; Backspace empties
 * one; a pasted time fills them all. Enter saves, Escape cancels. The value keeps its type:
 * text becomes `'HH:mm:ss'`, a Date or a timestamp keeps its day, ISO date-time text its date.
 */
export function timeEditor<T extends RowData = RowData>(
  options: TimeEditorOptions = {},
): EditorFactory<T> {
  return (p) => buildTimeEditor(p, options);
}

/** The browser's time box, for `nativeControls`. */
export const nativeTimeEditor: EditorFactory = (p) => {
  const el = document.createElement('input');
  el.type = 'time';
  el.step = '1';
  el.className = 'gn-editor gn-editor-input';
  const start = timeOfValue(p.value);
  el.value =
    start === null
      ? ''
      : `${pad(Math.floor(start / 3600))}:${pad(Math.floor(start / 60) % 60)}:${pad(start % 60)}`;
  const o = p.column.def.timeInput;
  if (o?.min) el.min = o.min;
  if (o?.max) el.max = o.max;
  return {
    el,
    focus: () => el.focus(),
    getValue: () => {
      const secs = timeOfValue(el.value);
      if (secs === null) return el.value ? p.value : null;
      return secs === start ? p.value : withTime(p.value, secs);
    },
  };
};
