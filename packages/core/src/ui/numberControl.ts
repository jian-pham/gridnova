import type { NumberControl, NumberFactory, NumberParams } from '../types';
import { attachNumberInput, formatNumberForEdit } from '../editing/numberInput';
import { useNative, type ControlOptions } from './Select';

/**
 * The grid's own number box: a text box that takes only a number, typed the locale's way
 * (see `attachNumberInput`: its separators, Alt+Up / Alt+Down and PageUp / PageDown step),
 * lined up on the end edge.
 */
export const numberBox: NumberFactory = (p: NumberParams): NumberControl => {
  const box = document.createElement('input');
  box.type = 'text';
  box.className = `gn-number-box ${p.className ?? ''}`.trim();
  box.autocomplete = 'off';
  box.spellcheck = false;
  if (p.label) box.setAttribute('aria-label', p.label);
  if (p.placeholder) box.placeholder = p.placeholder;
  box.value = formatNumberForEdit(p.value, p.locale);
  const handle = attachNumberInput(box, {
    locale: p.locale,
    min: p.min,
    max: p.max,
    step: p.step,
    decimals: p.decimals,
  });
  let last = handle.read();
  box.addEventListener('input', () => {
    const n = handle.read();
    // `-` or `1,` on the way to a number: wait for it
    if (n === last || (n === null && box.value.trim() !== '')) return;
    last = n;
    p.onChange(n);
  });
  return {
    el: box,
    get value() {
      return handle.read();
    },
    set value(n: number | null) {
      box.value = formatNumberForEdit(n, p.locale);
      last = handle.read();
    },
    get disabled() {
      return box.disabled;
    },
    set disabled(on: boolean) {
      box.disabled = on;
    },
    focus: () => box.focus(),
    destroy: () => handle.destroy(),
  };
};

/** The browser's `<input type=number>` behind the same interface (`nativeControls`). */
export const nativeNumber: NumberFactory = (p: NumberParams): NumberControl => {
  const box = document.createElement('input');
  box.type = 'number';
  box.className = p.className ?? '';
  if (p.label) box.setAttribute('aria-label', p.label);
  if (p.placeholder) box.placeholder = p.placeholder;
  if (p.min !== undefined) box.min = String(p.min);
  if (p.max !== undefined) box.max = String(p.max);
  box.step = p.step !== undefined ? String(p.step) : p.decimals === 0 ? '1' : 'any';
  const read = () =>
    box.value === '' || !Number.isFinite(box.valueAsNumber) ? null : box.valueAsNumber;
  box.value = p.value === null ? '' : String(p.value);
  box.addEventListener('input', () => p.onChange(read()));
  return {
    el: box,
    get value() {
      return read();
    },
    set value(n: number | null) {
      box.value = n === null ? '' : String(n);
    },
    get disabled() {
      return box.disabled;
    },
    set disabled(on: boolean) {
      box.disabled = on;
    },
    focus: () => box.focus(),
  };
};

/** A number box as the grid's options ask: the app's own, the browser's, or the grid's. */
export function createNumber(
  opts: ControlOptions & { locale?: string },
  p: NumberParams,
): NumberControl {
  p = { locale: opts.locale, ...p };
  const own = opts.components?.number;
  if (own) return own(p);
  return (useNative(opts) ? nativeNumber : numberBox)(p);
}
