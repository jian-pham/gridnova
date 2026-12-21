import type { DateControl, DateFactory, DateParams, DateValue } from '../types';
import { toDate, toDateInputValue } from '../utils/value';
import { useNative, type ControlOptions } from './Select';

/** One `<input type=date>`, its value as a local day. */
function dayBox(p: DateParams): HTMLInputElement {
  const box = document.createElement('input');
  box.type = 'date';
  if (p.label) box.setAttribute('aria-label', p.label);
  if (p.min) box.min = toDateInputValue(p.min);
  if (p.max) box.max = toDateInputValue(p.max);
  if (p.required) box.required = true;
  return box;
}

/**
 * The browser's own date box behind the same interface (`nativeControls`, or a grid without
 * the editors module): `<input type=date>`, two of them for a range. With `text` (the filter
 * row) it is a plain text box, as the browser has no date box that takes typed filters.
 */
export const nativeDate: DateFactory = (p: DateParams): DateControl => {
  if (p.text) {
    const text = p.text;
    const box = document.createElement('input');
    box.type = 'text';
    box.className = p.className ?? '';
    if (p.label) box.setAttribute('aria-label', p.label);
    if (p.placeholder) box.placeholder = p.placeholder;
    box.value = text.value;
    box.addEventListener('input', () => text.onInput(box.value));
    let value: DateValue = p.value;
    return {
      el: box,
      get value() {
        return value;
      },
      set value(v: DateValue) {
        value = v;
        box.value = v ? text.format(v) : '';
      },
      get disabled() {
        return box.disabled;
      },
      set disabled(on: boolean) {
        box.disabled = on;
      },
      focus: () => box.focus(),
    };
  }

  const range = p.mode === 'range';
  const from = dayBox(p);
  const to = range ? dayBox(p) : null;
  // the grid's classes draw each box; a range holds two side by side
  from.className = p.className ?? '';
  if (to) to.className = from.className;
  const el = range ? document.createElement('div') : from;
  if (range) {
    el.className = 'gn-date-range-native';
    el.append(from, to!);
  }

  const read = (): DateValue => {
    const a = toDate(from.value);
    if (!range) return a;
    const b = toDate(to!.value);
    if (!a || !b) return null;
    return a <= b ? [a, b] : [b, a];
  };
  const write = (v: DateValue) => {
    const [a, b] = Array.isArray(v) ? v : [v, null];
    from.value = toDateInputValue(a);
    if (to) to.value = toDateInputValue(b);
  };
  write(p.value);
  // a range is told once both ends are set (or both cleared)
  const changed = () => {
    if (range && !!from.value !== !!to!.value) return;
    p.onChange(read());
  };
  from.addEventListener('change', changed);
  to?.addEventListener('change', changed);

  return {
    el,
    get value() {
      return read();
    },
    set value(v: DateValue) {
      write(v);
    },
    get disabled() {
      return from.disabled;
    },
    set disabled(on: boolean) {
      from.disabled = on;
      if (to) to.disabled = on;
    },
    focus: () => from.focus(),
  };
};

/**
 * A date box as the grid's options ask: the app's own (`components.date`), the browser's
 * (`nativeControls`, or no `builtIn` because the grid lacks the editors module), or the
 * grid's own with its calendar.
 */
export function createDate(
  opts: ControlOptions & { locale?: string; rtl?: boolean; localeText?: object },
  builtIn: DateFactory | undefined,
  p: DateParams,
): DateControl {
  p = {
    locale: opts.locale,
    rtl: opts.rtl,
    localeText: opts.localeText as DateParams['localeText'],
    ...p,
  };
  const own = opts.components?.date;
  if (own) return own(p);
  return (builtIn && !useNative(opts) ? builtIn : nativeDate)(p);
}
