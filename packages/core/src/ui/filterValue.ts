import type { GridCore } from '../core/GridCore';
import { el } from './elements';
import { toDate, toDateInputValue } from '../utils/value';

/**
 * A value box of a filter condition (the filter menu, the filter builder). Its `value` is the
 * text the condition stores: what was typed, or a date as `YYYY-MM-DD`.
 */
export interface ValueBox {
  readonly el: HTMLElement;
  /** The text box, for a list of suggestions (`list`); none for a date. */
  readonly input?: HTMLInputElement;
  value: string;
  hidden: boolean;
  focus(): void;
  destroy(): void;
}

/**
 * A value box for a filter kind: the grid's date control for dates (see `GridCore.dateControl`),
 * its number control for numbers, else a text box.
 */
export function valueBox<T>(
  g: GridCore<T>,
  kind: string,
  className: string,
  label: string,
  container?: HTMLElement,
): ValueBox {
  if (kind === 'date') {
    const date = g.dateControl({ value: null, className, label, container, onChange: () => {} });
    return {
      el: date.el,
      get value() {
        const v = date.value;
        return v instanceof Date ? toDateInputValue(v) : '';
      },
      set value(text: string) {
        date.value = toDate(text);
      },
      get hidden() {
        return date.el.hidden;
      },
      set hidden(on: boolean) {
        date.el.hidden = on;
      },
      focus: () => date.focus(),
      destroy: () => date.destroy?.(),
    };
  }
  if (kind === 'number') {
    const num = g.numberControl({ value: null, className, label, onChange: () => {} });
    return {
      el: num.el,
      // suggestions (`list`) need the text box itself
      input: num.el instanceof HTMLInputElement ? num.el : undefined,
      get value() {
        // conditions store numbers as neutral text (`12.5`), not in the locale
        const n = num.value;
        return n === null ? '' : String(n);
      },
      set value(text: string) {
        const n = text.trim() === '' ? NaN : Number(text);
        num.value = Number.isFinite(n) ? n : null;
      },
      get hidden() {
        return num.el.hidden;
      },
      set hidden(on: boolean) {
        num.el.hidden = on;
      },
      focus: () => num.focus(),
      destroy: () => num.destroy?.(),
    };
  }
  const input = el('input', className);
  input.type = 'text';
  input.setAttribute('aria-label', label);
  return {
    el: input,
    input,
    get value() {
      return input.value;
    },
    set value(text: string) {
      input.value = text;
    },
    get hidden() {
      return input.hidden;
    },
    set hidden(on: boolean) {
      input.hidden = on;
    },
    focus: () => input.focus(),
    destroy: () => {},
  };
}
