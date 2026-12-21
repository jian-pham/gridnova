import type { GridComponents, InputControl, InputFactory, InputParams } from '../types';

/** The grid's text box: the browser's `<input>` (a `<textarea>` for `multiline`), in the grid's style. */
export const textInput: InputFactory = (p: InputParams): InputControl => {
  const box =
    p.kind === 'multiline' ? document.createElement('textarea') : document.createElement('input');
  if (box instanceof HTMLInputElement) box.type = p.kind === 'search' ? 'search' : 'text';
  if (p.className) box.className = p.className;
  if (p.label) box.setAttribute('aria-label', p.label);
  if (p.placeholder) box.placeholder = p.placeholder;
  box.value = p.value;
  box.addEventListener('input', () => p.onInput(box.value));
  return {
    el: box,
    get value() {
      return box.value;
    },
    set value(text: string) {
      box.value = text;
    },
    get disabled() {
      return box.disabled;
    },
    set disabled(on: boolean) {
      box.disabled = on;
    },
    focus: () => box.focus(),
    select: () => box.select(),
  };
};

/** A text box as the grid's options ask: the app's own (`components.input`), or the grid's. */
export function createInput(opts: { components?: GridComponents }, p: InputParams): InputControl {
  return (opts.components?.input ?? textInput)(p);
}
