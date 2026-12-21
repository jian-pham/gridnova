import type { CheckboxControl, CheckboxFactory, CheckboxParams, GridComponents } from '../types';

/**
 * The grid's check box: the browser's `<input type=checkbox>`, drawn in the grid's style by the
 * theme (`nativeControls` leaves the browser's look, see the theme's `:where` rules).
 */
export const checkboxInput: CheckboxFactory = (p: CheckboxParams): CheckboxControl => {
  const box = document.createElement('input');
  box.type = 'checkbox';
  if (p.className) box.className = p.className;
  box.checked = p.checked;
  box.indeterminate = !!p.indeterminate;
  if (p.label) box.setAttribute('aria-label', p.label);
  if (p.decorative) {
    box.tabIndex = -1;
    box.setAttribute('aria-hidden', 'true');
  }
  box.addEventListener('change', () => p.onChange(box.checked));
  return {
    el: box,
    get checked() {
      return box.checked;
    },
    set checked(on: boolean) {
      box.checked = on;
    },
    get indeterminate() {
      return box.indeterminate;
    },
    set indeterminate(on: boolean) {
      box.indeterminate = on;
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

/** A check box as the grid's options ask: the app's own (`components.checkbox`), or the grid's. */
export function createCheckbox(
  opts: { components?: GridComponents },
  p: CheckboxParams,
): CheckboxControl {
  return (opts.components?.checkbox ?? checkboxInput)(p);
}
