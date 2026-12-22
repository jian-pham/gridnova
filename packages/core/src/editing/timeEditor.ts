import type { CellEditor, EditorFactory, EditorParams, RowData } from '../types';
import { dayPeriods, uses12Hours } from '../ui/Calendar';
import { PopupList } from '../ui/Select';
import { formatTimeText } from './dateEditors';
import { minutesToDate, timeOfValue } from '../utils/timeOfDay';

/** Options of the time editor (`editor: 'time'`, the column's `timeInput`). */
export interface TimeEditorOptions {
  /** Minutes between the times the list offers. Default 30. Any minute can still be typed. */
  step?: number;
  /** The earliest time that can be picked or typed, as `'HH:mm'`. */
  min?: string;
  /** The latest time that can be picked or typed, as `'HH:mm'`. */
  max?: string;
  /** Hours 1–12 with AM / PM. Default: as the locale writes them. */
  hour12?: boolean;
  /** Overrides the grid's `locale` (the AM / PM words). */
  locale?: string;
}

const MARKS = /[\u200e\u200f\u061c]/g;
const pad = (n: number) => String(n).padStart(2, '0');

/**
 * Reads a typed time of day as minutes since midnight: `14:30`, `1430`, `9`, `2:30 PM`,
 * `2pm` (the locale's AM / PM words, or am / pm). Seconds are dropped. Null when it names
 * no time.
 */
export function parseTimeText(text: string, locale?: string): number | null {
  const s = text.replace(MARKS, '').trim();
  if (!s) return null;
  const t = /^(\d{1,2})(?:[:.h]?(\d{2}))?(?::\d{2})?\s*([^\d\s]*)$/i.exec(s);
  if (!t) return null;
  let h = +t[1];
  const m = t[2] === undefined ? 0 : +t[2];
  const word = t[3].toLowerCase().replace(/\./g, '');
  if (word) {
    const [am, pm] = dayPeriods(locale).map((w) => w.toLowerCase().replace(/\./g, ''));
    const isPm = word === pm || word === 'pm' || word === 'p';
    const isAm = word === am || word === 'am' || word === 'a';
    if ((!isPm && !isAm) || h < 1 || h > 12) return null;
    h = (h % 12) + (isPm ? 12 : 0);
  }
  if (h > 23 || m > 59) return null;
  return h * 60 + m;
}

/** `minutes` back in the type the cell had: the day of a Date, timestamp or ISO text is kept. */
function withTime(old: unknown, minutes: number): Date | number | string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (old instanceof Date && !isNaN(old.getTime()))
    return new Date(old.getFullYear(), old.getMonth(), old.getDate(), h, m);
  if (typeof old === 'number' && Number.isFinite(old)) {
    const d = new Date(old);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m).getTime();
  }
  const text = typeof old === 'string' ? old.trim() : '';
  const seconds = /\d:\d{2}:\d{2}/.test(text) ? ':00' : '';
  const day = /^(\d{4}-\d{2}-\d{2})[T\s]/.exec(text);
  return `${day ? `${day[1]}T` : ''}${pad(h)}:${pad(m)}${seconds}`;
}

function buildTimeEditor<T>(p: EditorParams<T>, opts: TimeEditorOptions): CellEditor {
  const locale = opts.locale ?? p.api.getOptions().locale;
  const hour12 = opts.hour12 ?? uses12Hours(locale);
  const step = Math.max(1, Math.min(720, Math.round(opts.step ?? 30)));
  const min = (opts.min ? parseTimeText(opts.min) : null) ?? 0;
  const max = (opts.max ? parseTimeText(opts.max) : null) ?? 24 * 60 - 1;
  const fmt = (minutes: number | null) =>
    minutes === null ? '' : formatTimeText(minutesToDate(minutes), hour12, locale);
  const inBounds = (minutes: number) => minutes >= min && minutes <= max;

  const start = timeOfValue(p.value);
  const startText = fmt(start);
  const slots: number[] = [];
  for (let t = min; t <= max; t += step) slots.push(t);

  const wrap = document.createElement('div');
  wrap.className = 'gn-editor gn-editor-time';
  const box = document.createElement('input');
  box.className = 'gn-editor-time-input';
  box.setAttribute('role', 'combobox');
  box.setAttribute('aria-autocomplete', 'none');
  box.setAttribute('aria-label', p.column.header || p.column.colId);
  box.autocomplete = 'off';
  box.inputMode = 'numeric';
  box.value = p.initialKey ?? startText;
  wrap.appendChild(box);

  const list = new PopupList(
    p.api.elements?.root ?? document.body,
    box,
    (i) => {
      box.value = fmt(slots[i]);
      markValid(true);
      list.hide();
      p.commit();
    },
    'gn-time-list',
  );
  list.render(
    slots.map((t) => ({ label: fmt(t), current: t === start })),
    -1,
    'gn-time-option',
  );

  /** The listed time at or after `minutes` (the last one past the end). */
  const nearest = (minutes: number) => {
    const i = slots.findIndex((t) => t >= minutes);
    return i < 0 ? slots.length - 1 : i;
  };

  /** What the box holds: null (empty), undefined (no valid time), else minutes. */
  const read = (): number | null | undefined => {
    const s = box.value.trim();
    if (!s) return null;
    const t = parseTimeText(s, locale);
    return t !== null && inBounds(t) ? t : undefined;
  };

  function markValid(ok: boolean) {
    wrap.classList.toggle('gn-time-invalid', !ok);
    if (ok) box.removeAttribute('aria-invalid');
    else box.setAttribute('aria-invalid', 'true');
  }

  const open = () => {
    if (list.open) return;
    const t = read();
    list.setActive(t == null ? nearest(start ?? 9 * 60) : nearest(t));
    list.show(wrap);
  };

  box.addEventListener('input', () => {
    const t = read();
    markValid(t !== undefined);
    // the list follows what is typed; the box keeps the typed text
    if (typeof t === 'number') list.setActive(nearest(t));
  });
  box.addEventListener('focus', open);
  box.addEventListener('mousedown', open);
  // full-row editing keeps the editor while the user is in other cells
  box.addEventListener('blur', () => list.hide());

  box.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    const k = e.key;
    if (!list.open) {
      if (k === 'ArrowDown' || k === 'ArrowUp' || k === 'F4') {
        e.preventDefault();
        e.stopPropagation();
        open();
      }
      return; // Enter, Tab and Escape: the grid's
    }
    const move = (to: number) => {
      e.preventDefault();
      e.stopPropagation();
      list.setActive(to);
      box.value = fmt(slots[list.active]);
      markValid(true);
    };
    const page = Math.max(1, Math.round(60 / step));
    if (k === 'ArrowDown') move(list.active + 1);
    else if (k === 'ArrowUp') move(Math.max(0, list.active - 1));
    else if (k === 'PageDown') move(list.active + page);
    else if (k === 'PageUp') move(Math.max(0, list.active - page));
    else if (k === 'Escape') {
      // the first closes the list; the next one reaches the grid and cancels
      e.preventDefault();
      e.stopPropagation();
      list.hide();
    }
  });

  return {
    el: wrap,
    focus() {
      box.focus();
      if (p.initialKey === undefined) box.select();
      else {
        const len = box.value.length;
        box.setSelectionRange(len, len);
      }
      open();
    },
    getValue() {
      if (box.value.trim() === startText) return p.value;
      const t = read();
      // text that names no time (or one out of bounds) keeps the old value
      if (t === undefined) return p.value;
      if (t === null) return p.column.def.required ? p.value : null;
      return withTime(p.value, t);
    },
    destroy: () => list.destroy(),
  };
}

/**
 * A time of day in a text box over a list of times (every `step` minutes, between `min` and
 * `max`). Typed times are read in 24-hour form or with AM / PM; Up / Down and PageUp /
 * PageDown move in the list, a click picks and saves, Enter saves what the box holds, Escape
 * closes the list, then cancels. The value keeps its type: `'HH:mm'` text stays text, a Date
 * or a timestamp keeps its day and gets the new time, ISO date-time text keeps its date.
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
  el.className = 'gn-editor gn-editor-input';
  const start = timeOfValue(p.value);
  el.value = start === null ? '' : `${pad(Math.floor(start / 60))}:${pad(start % 60)}`;
  const o = p.column.def.timeInput;
  if (o?.min) el.min = o.min;
  if (o?.max) el.max = o.max;
  if (o?.step) el.step = String(o.step * 60);
  return {
    el,
    focus: () => el.focus(),
    getValue: () => {
      const t = timeOfValue(el.value);
      if (t === null) return el.value ? p.value : null;
      return t === start ? p.value : withTime(p.value, t);
    },
  };
};
