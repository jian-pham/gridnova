import type { CellEditor, EditorFactory, EditorParams, RowData } from '../types';
import { Calendar, dayPeriods, startOfDay, uses12Hours } from '../ui/Calendar';
import { toDate, toDateInputValue } from '../utils/value';

// ------------------------------------------------------------------ text of dates

const formats = new Map<string, Intl.DateTimeFormat>();

/** The locale's short numeric date (`01/15/2024`, `15/01/2024`) in Latin digits, so it can be typed. */
function numericFormat(locale?: string): Intl.DateTimeFormat {
  const key = locale ?? '';
  let f = formats.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat(locale, {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      numberingSystem: 'latn',
    });
    formats.set(key, f);
  }
  return f;
}

/** The order the locale writes day, month and year in (`['month', 'day', 'year']` for en-US). */
export function dateOrder(locale?: string): Array<'day' | 'month' | 'year'> {
  return numericFormat(locale)
    .formatToParts(new Date(2024, 0, 15))
    .map((p) => p.type)
    .filter((t): t is 'day' | 'month' | 'year' => t === 'day' || t === 'month' || t === 'year');
}

// direction marks some locales put around dates
const MARKS = /[\u200e\u200f\u061c]/g;

/** `d` as the date editor writes it: the locale's short numeric date. */
export function formatDateText(d: Date | null, locale?: string): string {
  return d ? numericFormat(locale).format(d).replace(MARKS, '') : '';
}

/** `hours:minutes`, with the locale's AM / PM when `hour12`. */
export function formatTimeText(d: Date, hour12: boolean, locale?: string): string {
  const mm = String(d.getMinutes()).padStart(2, '0');
  if (!hour12) return `${String(d.getHours()).padStart(2, '0')}:${mm}`;
  const [am, pm] = dayPeriods(locale);
  return `${d.getHours() % 12 || 12}:${mm} ${d.getHours() < 12 ? am : pm}`;
}

/** Builds a local date, or null when the parts name no real day (31 Feb). */
function makeDate(y: number, m: number, d: number, h = 0, min = 0): Date | null {
  if (y < 100) y += 2000;
  const out = new Date(y, m - 1, d, h, min);
  if (out.getFullYear() !== y || out.getMonth() !== m - 1 || out.getDate() !== d) return null;
  return out;
}

/**
 * Reads a typed date: ISO `2024-01-15`, or three numbers in the locale's order (15/1/2024 in
 * vi-VN, 1/15/24 in en-US) with any separators. Null when it names no day.
 */
export function parseDateText(text: string, locale?: string): Date | null {
  const s = text.replace(MARKS, '').trim();
  if (!s) return null;
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (iso) return makeDate(+iso[1], +iso[2], +iso[3]);
  const nums = s.match(/\d+/g);
  if (!nums || nums.length !== 3 || /[^\d\s./\-,]/.test(s)) return null;
  const parts: Record<string, number> = {};
  dateOrder(locale).forEach((t, i) => (parts[t] = +nums[i]));
  return makeDate(parts.year, parts.month, parts.day);
}

/**
 * Reads a typed date and time: ISO `2024-01-15T14:30`, or a date as `parseDateText` reads it
 * then `14:30` or `2:30 PM` (the locale's AM / PM words, or am / pm). A date alone is midnight.
 */
export function parseDateTimeText(text: string, locale?: string): Date | null {
  const s = text.replace(MARKS, '').trim();
  if (!s) return null;
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})[T\s](\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/.exec(s);
  if (iso)
    return checkTime(+iso[4], +iso[5])
      ? makeDate(+iso[1], +iso[2], +iso[3], +iso[4], +iso[5])
      : null;
  const t = /(\d{1,2}):(\d{2})(?::\d{2})?\s*([^\d\s]*)\s*$/.exec(s);
  if (!t) return parseDateText(s, locale);
  const day = parseDateText(s.slice(0, t.index).replace(/[\s,T]+$/, ''), locale);
  if (!day) return null;
  let h = +t[1];
  const m = +t[2];
  const word = t[3].toLowerCase().replace(/\./g, '');
  if (word) {
    const [am, pm] = dayPeriods(locale).map((w) => w.toLowerCase().replace(/\./g, ''));
    const isPm = word === pm || word === 'pm' || word === 'p';
    const isAm = word === am || word === 'am' || word === 'a';
    if ((!isPm && !isAm) || h < 1 || h > 12) return null;
    h = (h % 12) + (isPm ? 12 : 0);
  }
  if (!checkTime(h, m)) return null;
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m);
}

const checkTime = (h: number, m: number) => h >= 0 && h <= 23 && m >= 0 && m <= 59;

/** What separates the two ends of a range in the text box. */
const RANGE_SEP = ' – ';

/** Splits a typed range at its dash (an en dash, an em dash, `~`, or a hyphen between spaces). */
function splitRange(text: string): string[] {
  return text.split(/\s+[-–—~]\s+|\s*[–—~]\s*/).map((x) => x.trim());
}

// ------------------------------------------------------------------ values

/** The type the data holds dates in: kept on the way back. */
type Kind = 'date' | 'string' | 'number';

function kindOf(v: unknown, fallback: Kind): Kind {
  if (v instanceof Date) return 'date';
  if (typeof v === 'number') return 'number';
  if (typeof v === 'string' && v) return 'string';
  return fallback;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** `d` in the data's type: a Date, a timestamp, or ISO text (`YYYY-MM-DD`, `T` and time with `time`). */
function toKind(d: Date, kind: Kind, time: boolean, seconds = false): Date | number | string {
  if (kind === 'date') return d;
  if (kind === 'number') return d.getTime();
  const day = toDateInputValue(d);
  if (!time) return day;
  return `${day}T${pad(d.getHours())}:${pad(d.getMinutes())}${seconds ? ':00' : ''}`;
}

// ------------------------------------------------------------------ the editors

/** Options of the date editors (`dateEditor()`, `dateTimeEditor()`, `dateRangeEditor()`). */
export interface DateEditorOptions {
  /** The first day that can be picked or typed. A Date or ISO text. */
  min?: Date | string | null;
  /** The last day that can be picked or typed. */
  max?: Date | string | null;
  /** Overrides the grid's `locale` (the calendar's names and first weekday, the text's order). */
  locale?: string;
  /** Date-time: hours 1–12 with AM / PM. Default: as the locale writes them. */
  hour12?: boolean;
  /**
   * What an empty cell gets once a date is picked (a filled cell keeps the type it has: a
   * Date stays a Date, ISO text stays text, a timestamp stays a number).
   * @defaultValue 'string'
   */
  valueType?: 'date' | 'string';
}

type Mode = 'date' | 'datetime' | 'range';

function buildEditor<T>(p: EditorParams<T>, mode: Mode, opts: DateEditorOptions): CellEditor {
  const grid = p.api.getOptions();
  const locale = opts.locale ?? grid.locale;
  const hour12 = opts.hour12 ?? uses12Hours(locale);
  const time = mode === 'datetime';
  const min = toDate(opts.min);
  const max = toDate(opts.max);
  const fallback: Kind = opts.valueType === 'date' ? 'date' : 'string';

  const fmt = (d: Date | null) =>
    !d
      ? ''
      : time
        ? `${formatDateText(d, locale)} ${formatTimeText(d, hour12, locale)}`
        : formatDateText(d, locale);
  const parse = (s: string) => (time ? parseDateTimeText(s, locale) : parseDateText(s, locale));
  const inBounds = (d: Date) => {
    const day = startOfDay(d);
    return !(min && day < startOfDay(min)) && !(max && day > startOfDay(max));
  };

  /** The range in the cell (an array of two), or the date. */
  const ends: Array<Date | null> =
    mode === 'range'
      ? Array.isArray(p.value)
        ? [toDate(p.value[0]), toDate(p.value[1])]
        : [null, null]
      : [toDate(p.value)];
  const startKind =
    mode === 'range'
      ? kindOf(Array.isArray(p.value) ? (p.value[0] ?? p.value[1]) : null, fallback)
      : kindOf(p.value, fallback);
  // ISO text with seconds keeps them (as :00)
  const seconds = typeof p.value === 'string' && /T\d{1,2}:\d{2}:\d{2}/.test(p.value);
  const rangeText = (a: Date | null, b: Date | null) =>
    a || b ? `${fmt(a)}${RANGE_SEP}${fmt(b)}`.trim() : '';
  const startText = mode === 'range' ? rangeText(ends[0], ends[1]) : fmt(ends[0]);

  const wrap = document.createElement('div');
  wrap.className = `gn-editor gn-editor-date${mode === 'date' ? '' : ` gn-editor-${mode === 'range' ? 'daterange' : 'datetime'}`}`;
  const box = document.createElement('input');
  box.className = 'gn-editor-date-input';
  box.setAttribute('role', 'combobox');
  box.setAttribute('aria-haspopup', 'dialog');
  box.setAttribute('aria-expanded', 'false');
  box.setAttribute('aria-label', p.column.header || p.column.colId);
  box.autocomplete = 'off';
  box.value = p.initialKey ?? startText;
  wrap.appendChild(box);

  /** The text was typed since the calendar last wrote it: Left / Right move the caret. */
  let typing = p.initialKey !== undefined;
  let destroyed = false;
  /**
   * Date-time: a day or a time was chosen in the calendar since the text box was last
   * written. The calendar is a draft: the text box (and so the cell) takes it only on OK or
   * Enter; a press outside, Escape or Cancel leave the cell as it was.
   */
  let drafted = false;
  /** The calendar's day at its time: what OK or Enter puts in the text box. */
  const draft = () => cal.withTime(cal.active);
  /** Date-time: the draft into the text box, then saved. */
  const apply = () => {
    if (drafted) {
      box.value = fmt(draft());
      drafted = false;
      typing = false;
      markValid();
    }
    cal.hide();
    box.focus();
    p.commit();
  };
  /** Date-time: the calendar back to what the text box holds, the draft dropped. */
  const discard = () => {
    if (!drafted) return;
    drafted = false;
    const v = read();
    if (v === undefined || Array.isArray(v)) return;
    cal.setValue(v);
    if (!v) cal.setTime(0, 0);
  };

  const cal = new Calendar({
    container: p.api.elements?.root ?? document.body,
    api: p.api,
    locale,
    rtl: grid.rtl,
    mode: mode === 'range' ? 'range' : 'single',
    time,
    hour12,
    min,
    max,
    noClear: !!p.column.def.required,
    onSelect: (d) => {
      // date-time: the day goes in the draft, the time is next; OK or Enter saves them
      if (time && d) {
        drafted = true;
        typing = false;
        return;
      }
      box.value = fmt(d);
      typing = false;
      markValid();
      cal.hide();
      p.commit();
    },
    onRangeSelect: (a, b, done) => {
      box.value = rangeText(a, b);
      typing = false;
      markValid();
      if (!done) return;
      cal.hide();
      p.commit();
    },
    onActiveChange: (d) => {
      if (mode === 'range') return; // the calendar previews the range
      typing = false;
      // date-time: a draft until OK or Enter
      if (time) {
        drafted = true;
        return;
      }
      box.value = fmt(d);
      markValid();
    },
    onTimeChange: () => {
      drafted = true;
      typing = false;
    },
    // Enter in the time row
    onEnter: () => apply(),
    // date-time: a picked day stays open for the time; OK (or Enter) saves, Cancel drops it
    onOk: time ? () => apply() : undefined,
    onCancel: time
      ? () => {
          cal.hide();
          box.focus();
          p.cancel();
        }
      : undefined,
    onClose: () => {
      // closed without OK (Escape, a press outside): the draft is dropped
      if (time) discard();
      // Escape in the time row: back to the text box, still editing
      if (!destroyed && cal.el.contains(document.activeElement)) box.focus();
    },
  });
  if (mode === 'range') cal.setRange(ends[0], ends[1]);
  else cal.setValue(ends[0]);
  if (time && !ends[0]) cal.setTime(0, 0);

  // the grid saves when the focus leaves the editor; the calendar's time columns count as in it
  const ownContains = wrap.contains.bind(wrap);
  wrap.contains = (node: Node | null) => ownContains(node) || (!!node && cal.el.contains(node));

  const open = () => {
    if (!cal.open) cal.show(wrap, box);
  };

  function markValid(ok = true) {
    wrap.classList.toggle('gn-date-invalid', !ok);
    if (ok) box.removeAttribute('aria-invalid');
    else box.setAttribute('aria-invalid', 'true');
  }

  /** What the box holds: null (empty), undefined (no valid date), else the date or range. */
  const read = (): Date | [Date, Date] | null | undefined => {
    const s = box.value.trim();
    if (!s) return null;
    if (mode !== 'range') {
      const d = parse(s);
      return d && inBounds(d) ? d : undefined;
    }
    const [a, b, extra] = splitRange(s);
    if (extra !== undefined) return undefined;
    const from = parse(a);
    // one date: a range of one day
    const to = b ? parse(b) : from;
    if (!from || !to || !inBounds(from) || !inBounds(to)) return undefined;
    return from <= to ? [from, to] : [to, from];
  };

  box.addEventListener('input', () => {
    typing = true;
    drafted = false; // what is typed wins over the calendar
    const v = read();
    markValid(v !== undefined);
    if (!v) return;
    // the calendar follows what is typed
    if (Array.isArray(v)) cal.setRange(v[0], v[1]);
    else cal.setValue(v);
  });
  box.addEventListener('focus', open);
  box.addEventListener('mousedown', () => open());
  wrap.addEventListener('focusout', (e) => {
    const to = e.relatedTarget as Node | null;
    if (to && (wrap.contains(to) || cal.el.contains(to))) return;
    cal.hide();
  });

  box.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    const k = e.key;
    if (!cal.open) {
      if (k === 'ArrowDown' || k === 'ArrowUp' || k === 'F4') {
        e.preventDefault();
        e.stopPropagation();
        open();
      }
      return; // Enter, Tab and Escape: the grid's
    }
    if (k === 'Escape') {
      // the first closes the calendar; the next one reaches the grid and cancels
      cal.handleKey(e);
      return;
    }
    if (k === 'Enter') {
      // the months view picks a month; a range picks an end; a date-time's draft is saved;
      // else the grid saves the text
      if (cal.choosingMonth || (mode === 'range' && !typing)) cal.handleKey(e);
      else if (time && drafted) {
        // the draft into the text box; the grid then saves it and moves on as Enter does
        box.value = fmt(draft());
        drafted = false;
        markValid();
      }
      return;
    }
    if (k === 'Tab') return;
    if (k === 'ArrowUp' || k === 'ArrowDown' || k === 'PageUp' || k === 'PageDown') {
      typing = false;
      cal.handleKey(e);
    } else if (k === 'ArrowLeft' || k === 'ArrowRight' || k === 'Home' || k === 'End') {
      // after typing these move the caret in the text
      if (!typing || cal.choosingMonth) cal.handleKey(e);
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
      const v = read();
      // text that names no date (or one out of bounds) keeps the old value
      if (v === undefined) return p.value;
      if (v === null) return null;
      if (Array.isArray(v)) return [toKind(v[0], startKind, false), toKind(v[1], startKind, false)];
      return toKind(time ? v : startOfDay(v), startKind, time, seconds);
    },
    destroy() {
      destroyed = true;
      cal.destroy();
    },
  };
}

/**
 * A date in a text box over the grid's calendar: the box shows the locale's short date and
 * takes typed dates (in the locale's order, or ISO); the calendar opens with the editor.
 * Up / Down and PageUp / PageDown move in the calendar (Left / Right / Home / End too, until
 * something is typed); a picked day saves; Enter saves what the box holds and Escape closes
 * the calendar, then cancels. The data keeps its type: a Date stays a Date, `YYYY-MM-DD`
 * text stays text.
 */
export function dateEditor<T extends RowData = RowData>(
  options: DateEditorOptions = {},
): EditorFactory<T> {
  return (p) => buildEditor(p, 'date', options);
}

/**
 * A date and time: the calendar with an hours : minutes row (AM / PM where the locale uses
 * it, or with `hour12`). A picked day stays open for the time; Enter saves. The value is a
 * Date or ISO text `YYYY-MM-DDTHH:mm`, as the data has it.
 */
export function dateTimeEditor<T extends RowData = RowData>(
  options: DateEditorOptions = {},
): EditorFactory<T> {
  return (p) => buildEditor(p, 'datetime', options);
}

/**
 * A range of days, `[from, to]` (Dates or ISO text, as the data has them; null when empty),
 * shown as "from – to". The first pick starts the range, the second ends it and saves; the
 * calendar previews the range under the pointer or the keyboard.
 */
export function dateRangeEditor<T extends RowData = RowData>(
  options: DateEditorOptions = {},
): EditorFactory<T> {
  return (p) => buildEditor(p, 'range', options);
}
