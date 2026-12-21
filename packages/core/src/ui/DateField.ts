import type { DateControl, DateFactory, DateParams, DateValue } from '../types';
import { formatDateText, parseDateText } from '../editing/dateEditors';
import { Calendar, startOfDay } from './Calendar';

/** What separates the two ends of a range in the box, as the range editor writes it. */
const RANGE_SEP = ' – ';

/** Splits a typed range at its dash (an en dash, an em dash, `~`, or a hyphen between spaces). */
const splitRange = (text: string) => text.split(/\s+[-–—~]\s+|\s*[–—~]\s*/).map((x) => x.trim());

/**
 * The grid's own date box: a text box with a button that opens the grid's calendar, the one
 * the date editors use. The box shows the locale's short date and takes typed dates (in the
 * locale's order, or ISO); a range is "from – to". Alt+Down, F4 or the button open the
 * calendar; then the arrows and PageUp / PageDown move in it, Enter picks and Escape closes
 * it (only it: the popup or form around stays open). With `text` (the filter row) the box
 * holds whatever is typed and a pick writes its text.
 *
 * Brought by the editors module (`gridnova/modules/editors`); without it the grid uses the
 * browser's date box.
 */
export const calendarDate: DateFactory = (p: DateParams): DateControl => {
  const locale = p.locale;
  const range = p.mode === 'range';
  const text = p.text;
  const min = p.min ?? null;
  const max = p.max ?? null;

  const wrap = document.createElement('div');
  wrap.className = `gn-date-field ${p.className ?? ''}`.trim();
  const box = document.createElement('input');
  box.type = 'text';
  box.className = 'gn-date-field-input';
  box.autocomplete = 'off';
  box.setAttribute('role', 'combobox');
  box.setAttribute('aria-haspopup', 'dialog');
  box.setAttribute('aria-expanded', 'false');
  if (p.label) box.setAttribute('aria-label', p.label);
  if (p.placeholder) box.placeholder = p.placeholder;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'gn-date-field-btn';
  // the box keeps the focus: the button is for the pointer, Alt+Down for the keyboard
  button.tabIndex = -1;
  const texts = { getOptions: () => ({ locale, rtl: p.rtl, localeText: p.localeText }) };
  button.setAttribute('aria-label', String(p.localeText?.calendarDialog ?? 'Choose date'));
  wrap.append(box, button);

  let value: DateValue = p.value;
  let disabled = false;
  /** Typed since the calendar last wrote the box: Left / Right move the caret. */
  let typing = false;

  const fmt = (v: DateValue) =>
    !v
      ? ''
      : Array.isArray(v)
        ? `${formatDateText(v[0], locale)}${RANGE_SEP}${formatDateText(v[1], locale)}`
        : formatDateText(v, locale);
  const inBounds = (d: Date) => {
    const day = startOfDay(d);
    return !(min && day < startOfDay(min)) && !(max && day > startOfDay(max));
  };
  /** What the box holds: null (empty), undefined (no valid date), else the day or range. */
  const read = (): DateValue | undefined => {
    const s = box.value.trim();
    if (!s) return null;
    if (!range) {
      const d = parseDateText(s, locale);
      return d && inBounds(d) ? d : undefined;
    }
    const [a, b, extra] = splitRange(s);
    if (extra !== undefined) return undefined;
    const from = parseDateText(a, locale);
    const to = b ? parseDateText(b, locale) : from;
    if (!from || !to || !inBounds(from) || !inBounds(to)) return undefined;
    return from <= to ? [from, to] : [to, from];
  };
  const markValid = (ok: boolean) => {
    wrap.classList.toggle('gn-date-invalid', !ok);
    if (ok) box.removeAttribute('aria-invalid');
    else box.setAttribute('aria-invalid', 'true');
  };
  const showIn = (v: DateValue) => {
    if (Array.isArray(v)) cal.setRange(v[0], v[1]);
    else if (range) cal.setRange(null, null);
    else cal.setValue(v);
  };
  /** A pick from the calendar: into the box, then told (as text, with `text`). */
  const picked = (v: DateValue) => {
    value = v;
    typing = false;
    markValid(true);
    if (text) {
      box.value = v ? text.format(v) : '';
      text.onInput(box.value);
      return;
    }
    box.value = fmt(v);
    p.onChange(v);
  };

  const cal = new Calendar({
    container: p.container,
    api: texts,
    locale,
    rtl: p.rtl,
    mode: range ? 'range' : 'single',
    min,
    max,
    noClear: !!p.required,
    onSelect: (d) => {
      picked(d);
      cal.hide();
    },
    onRangeSelect: (a, b, done) => {
      if (!done) return;
      picked(a && b ? [a, b] : null);
      cal.hide();
    },
    onClose: () => {
      if (cal.el.contains(document.activeElement)) box.focus();
    },
  });

  const open = () => {
    if (disabled || cal.open) return;
    // the calendar opens on what the box names
    const v = text ? text.days?.(box.value) : read();
    if (v) showIn(v);
    cal.show(wrap, box);
  };

  box.value = text ? text.value : fmt(value);
  showIn(value);

  box.addEventListener('input', () => {
    typing = true;
    if (text) {
      text.onInput(box.value);
      return;
    }
    const v = read();
    markValid(v !== undefined);
    if (v === undefined) return;
    value = v;
    showIn(v);
    p.onChange(v);
  });
  button.addEventListener('mousedown', (e) => {
    // the box keeps the focus, and the press is not one on the grid or a menu behind
    e.preventDefault();
    e.stopPropagation();
  });
  button.addEventListener('click', () => {
    if (cal.open) cal.hide();
    else {
      box.focus();
      open();
    }
  });
  wrap.addEventListener('focusout', (e) => {
    const to = e.relatedTarget as Node | null;
    if (to && (wrap.contains(to) || cal.el.contains(to))) return;
    cal.hide();
  });
  box.addEventListener('keydown', (e) => {
    if (e.isComposing || disabled) return;
    const k = e.key;
    const own = () => {
      e.preventDefault();
      e.stopPropagation();
    };
    if (!cal.open) {
      if (k === 'F4' || ((k === 'ArrowDown' || k === 'ArrowUp') && e.altKey)) {
        own();
        open();
      }
      return; // Enter, Tab and Escape: the popup's or form's around
    }
    if (k === 'Escape' || (k === 'ArrowUp' && e.altKey)) {
      own();
      if (cal.choosingMonth) cal.handleKey(e);
      else cal.hide();
    } else if (k === 'Enter') {
      // a typed date is already in: the Enter goes on (a filter popup applies); else the
      // day the keyboard is on is picked
      if (typing && !cal.choosingMonth) cal.hide();
      else cal.handleKey(e);
    } else if (k === 'Tab') cal.hide();
    else if (k === 'ArrowUp' || k === 'ArrowDown' || k === 'PageUp' || k === 'PageDown') {
      typing = false;
      cal.handleKey(e);
    } else if (k === 'ArrowLeft' || k === 'ArrowRight' || k === 'Home' || k === 'End') {
      if (!typing || cal.choosingMonth) cal.handleKey(e);
    }
  });

  return {
    el: wrap,
    get value() {
      return value;
    },
    set value(v: DateValue) {
      value = v;
      typing = false;
      markValid(true);
      if (text) box.value = v ? text.format(v) : '';
      else box.value = fmt(v);
      showIn(v);
    },
    get disabled() {
      return disabled;
    },
    set disabled(on: boolean) {
      disabled = on;
      box.disabled = on;
      button.disabled = on;
      wrap.classList.toggle('gn-date-field-disabled', on);
      if (on) cal.hide();
    },
    focus: () => box.focus(),
    destroy: () => cal.destroy(),
  };
};
