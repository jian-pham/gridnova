import type { CellEditor, EditorFactory, EditorParams, RowData } from '../types';
import { dayPeriods, uses12Hours } from '../ui/Calendar';
import { TimePopup } from '../ui/TimePopup';
import { timeOfValue } from '../utils/timeOfDay';

/** Options of the time editor (`editor: 'time'`, the column's `timeInput`). */
export interface TimeEditorOptions {
  /**
   * Minutes Up / Down add or take in the minutes box.
   * @defaultValue 1
   */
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

/** `seconds` since midnight as the text box shows it: `14:05:09`, or `2:05:09 PM`. */
export function formatTimeOfDay(seconds: number, hour12: boolean, locale?: string): string {
  const h = Math.floor(seconds / 3600);
  const rest = `${pad(Math.floor(seconds / 60) % 60)}:${pad(seconds % 60)}`;
  if (!hour12) return `${pad(h)}:${rest}`;
  const [am, pm] = dayPeriods(locale);
  return `${h % 12 || 12}:${rest} ${h < 12 ? am : pm}`;
}

function buildTimeEditor<T>(p: EditorParams<T>, opts: TimeEditorOptions): CellEditor {
  const grid = p.api.getOptions();
  const locale = opts.locale ?? grid.locale;
  const hour12 = opts.hour12 ?? uses12Hours(locale);
  const min = (opts.min ? parseTimeText(opts.min) : null) ?? 0;
  const max = (opts.max ? parseTimeText(opts.max) : null) ?? DAY - 1;
  const start = timeOfValue(p.value);
  const fmt = (secs: number | null) => (secs === null ? '' : formatTimeOfDay(secs, hour12, locale));
  const startText = fmt(start);

  const wrap = document.createElement('div');
  wrap.className = 'gn-editor gn-editor-time';
  const box = document.createElement('input');
  box.className = 'gn-editor-time-input';
  box.setAttribute('role', 'combobox');
  box.setAttribute('aria-haspopup', 'dialog');
  box.setAttribute('aria-expanded', 'false');
  box.setAttribute('aria-label', p.column.header || p.column.colId);
  box.autocomplete = 'off';
  box.value = p.initialKey ?? startText;
  wrap.appendChild(box);

  let destroyed = false;
  const inBounds = (secs: number) => secs >= min && secs <= max;
  const markValid = (ok: boolean) => {
    wrap.classList.toggle('gn-time-invalid', !ok);
    if (ok) box.removeAttribute('aria-invalid');
    else box.setAttribute('aria-invalid', 'true');
  };
  /** What the text box holds: null (empty), undefined (no valid time), else seconds. */
  const read = (): number | null | undefined => {
    const text = box.value.trim();
    if (!text) return null;
    const secs = parseTimeText(text, locale);
    return secs !== null && inBounds(secs) ? secs : undefined;
  };

  const popup = new TimePopup({
    container: p.api.elements?.root ?? document.body,
    api: p.api,
    hour12,
    periods: dayPeriods(locale),
    step: opts.step,
    noClear: !!p.column.def.required,
    rtl: grid.rtl,
    // the columns are a draft: the text box (and so the cell) takes it on OK or Enter only
    onChange: (secs) => {
      drafted = true;
      markDraft(secs !== undefined && (secs === null || inBounds(secs)));
    },
    onNow: (secs) => {
      box.value = fmt(secs);
      markValid(inBounds(secs));
      finish();
    },
    onClear: () => {
      box.value = '';
      finish();
    },
    onOk: () => {
      if (applyDraft()) finish();
    },
    onCancel: () => {
      popup.hide();
      refocus();
      p.cancel();
    },
    onClose: () => {
      if (!destroyed) refocus();
    },
  });
  popup.field.value = read() ?? start;

  /** The popup's columns changed since the text box was last written or typed in. */
  let drafted = false;
  function markDraft(ok: boolean) {
    popup.el.classList.toggle('gn-time-invalid', !ok);
  }
  /**
   * The draft into the text box. False when the columns name no time in bounds: the popup
   * stays open, marked, and nothing is saved.
   */
  function applyDraft(): boolean {
    if (!drafted) return true;
    const secs = popup.field.value;
    if (secs === undefined || (secs !== null && !inBounds(secs))) {
      markDraft(false);
      return false;
    }
    box.value = fmt(secs);
    markValid(true);
    drafted = false;
    return true;
  }

  /** The focus back in the text box, the popup left closed. */
  let quiet = false;
  function refocus() {
    quiet = true;
    box.focus();
    quiet = false;
  }

  function finish() {
    popup.hide();
    refocus();
    p.commit();
  }

  // the grid saves when the focus leaves the editor; the popup counts as in it
  const ownContains = wrap.contains.bind(wrap);
  wrap.contains = (node: Node | null) => ownContains(node) || (!!node && popup.el.contains(node));

  /** Opens the popup on what the text box holds: a draft left by Escape or a press outside
   * is dropped. */
  const open = () => {
    if (popup.open || quiet) return;
    const secs = read();
    if (drafted && secs !== undefined) popup.field.value = secs ?? start;
    drafted = false;
    markDraft(true);
    popup.show(wrap, box);
  };

  box.addEventListener('input', () => {
    drafted = false; // what is typed wins over the columns
    markDraft(true);
    const secs = read();
    markValid(secs !== undefined);
    // the popup follows what is typed
    if (secs !== undefined) popup.field.value = secs;
  });
  box.addEventListener('focus', open);
  box.addEventListener('mousedown', open);
  wrap.addEventListener('focusout', (e) => {
    const to = e.relatedTarget as Node | null;
    if (to && (ownContains(to) || popup.el.contains(to))) return;
    popup.hide();
  });

  box.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    const k = e.key;
    if (k === 'ArrowDown' || k === 'ArrowUp' || k === 'F4') {
      // into the popup's hours: the arrows step there
      e.preventDefault();
      e.stopPropagation();
      open();
      popup.field.focus(0);
    } else if (k === 'Enter' && popup.open && drafted) {
      // the draft into the text box, which the grid then saves; a bad draft stays open
      if (!applyDraft()) {
        e.preventDefault();
        e.stopPropagation();
      }
    } else if (k === 'Escape' && popup.open) {
      // the first closes the popup; the next one reaches the grid and cancels
      e.preventDefault();
      e.stopPropagation();
      popup.hide();
    }
    // Enter and Tab: the grid's, which saves what the text box holds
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
      const secs = read();
      // text that names no time (or one out of bounds) keeps the old value
      if (secs === undefined) return p.value;
      if (secs === null) return p.column.def.required ? p.value : null;
      return withTime(p.value, secs);
    },
    destroy() {
      destroyed = true;
      popup.destroy();
    },
  };
}

/**
 * A time of day in a text box over a popup laid out as the calendar is: hours, minutes and
 * seconds in scrolling columns, an arrow over and under each (and AM / PM where the locale
 * uses it, or with `hour12`), then Now, Clear, Cancel and OK. A click on a value picks it.
 * The text box takes typed times (`14:30`, `2:30:15 pm`). The popup is a draft: its time
 * reaches the text box (and the cell) only on OK or Enter; Escape, Cancel or a press outside
 * leave the cell as it was. Up / Down in the text box go into the hours column, where Up /
 * Down move (the minutes by `step`), Left / Right change column, digits pick by typing and
 * Enter saves. Escape closes the popup, then cancels. The value keeps its type: text becomes
 * `'HH:mm:ss'`, a Date or a timestamp keeps its day, ISO date-time text its date.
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
