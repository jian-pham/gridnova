import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type Grid, type GridOptions } from '../src';
import {
  attachNumberInput,
  numberEditor,
  type NumberInputOptions,
} from '../src/editing/numberInput';

interface Row {
  id: number;
  qty: number | null;
}

let host: HTMLElement;
let grid: Grid<Row> | undefined;
let box: HTMLInputElement | undefined;

afterEach(() => {
  grid?.destroy();
  grid = undefined;
  host?.remove();
  box?.remove();
  box = undefined;
});

function make(extra: Partial<GridOptions<Row>> = {}, opts?: NumberInputOptions) {
  host = document.createElement('div');
  document.body.appendChild(host);
  grid = createGrid<Row>(host, {
    columns: [{ field: 'qty', type: 'number', editor: numberEditor(opts) }],
    rowData: [
      { id: 1, qty: 5 },
      { id: 2, qty: 1.5 },
    ],
    getRowId: (r) => r.id,
    editable: true,
    ...extra,
  });
  return grid;
}

const keydown = (target: Element, k: string, init: KeyboardEventInit = {}) =>
  target.dispatchEvent(
    new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init }),
  );

/** Types like a browser: the key goes in unless its keydown is cancelled. */
function type(el: HTMLInputElement, text: string, init: KeyboardEventInit = {}) {
  for (const ch of text) {
    if (!keydown(el, ch, init)) continue;
    const a = el.selectionStart ?? el.value.length;
    const b = el.selectionEnd ?? el.value.length;
    el.setRangeText(ch, a, b, 'end');
    el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: ch }));
  }
}

function paste(el: HTMLInputElement, text: string) {
  const e = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent;
  Object.defineProperty(e, 'clipboardData', { value: { getData: () => text } });
  el.dispatchEvent(e);
}

function attach(opts: NumberInputOptions = {}, value = '') {
  box = document.createElement('input');
  box.value = value;
  document.body.appendChild(box);
  box.focus();
  box.setSelectionRange(value.length, value.length);
  return attachNumberInput(box, opts);
}

describe('attachNumberInput', () => {
  it('refuses letters and takes digits, one minus first and one decimal point', () => {
    const h = attach({ locale: 'en-US' });
    type(box!, 'a1b2-.3.4e');
    expect(box!.value).toBe('12.34');
    expect(box!.classList.contains('gn-number-refused')).toBe(true);
    expect(h.read()).toBe(12.34);
    box!.value = '';
    type(box!, '--5');
    expect(box!.value).toBe('-5');
    expect(h.read()).toBe(-5);
  });

  it('takes no minus when min is 0 or more, and whole numbers only with decimals: 0', () => {
    const h = attach({ locale: 'en-US', min: 0, decimals: 0 });
    type(box!, '-4.2');
    expect(box!.value).toBe('42');
    expect(h.read()).toBe(42);
    expect(box!.inputMode).toBe('numeric');
  });

  it('stops at the number of decimals', () => {
    const h = attach({ locale: 'en-US', decimals: 2 });
    type(box!, '3.14159');
    expect(h.read()).toBe(3.14);
  });

  it('uses the locale’s decimal comma (vi-VN, de-DE); its group separator is ignored', () => {
    let h = attach({ locale: 'vi-VN' });
    type(box!, '1.234,5');
    expect(box!.value).toBe('1.234,5');
    expect(h.read()).toBe(1234.5);
    h.destroy();
    box!.remove();
    h = attach({ locale: 'de-DE' });
    type(box!, '7,25,1');
    expect(box!.value).toBe('7,251');
    expect(h.read()).toBe(7.251);
    // a group separator cannot start the number, nor follow the decimal comma
    box!.value = '';
    type(box!, '.1,2.3');
    expect(box!.value).toBe('1,23');
  });

  it('the keypad decimal key types the locale’s separator', () => {
    const h = attach({ locale: 'vi-VN' }, '2');
    keydown(box!, '.', { code: 'NumpadDecimal' });
    type(box!, '5');
    expect(box!.value).toBe('2,5');
    expect(h.read()).toBe(2.5);
  });

  it('reads pasted numbers in either notation', () => {
    let h = attach({ locale: 'en-US' });
    paste(box!, ' 1,234.5 ');
    expect(box!.value).toBe('1234.5');
    expect(h.read()).toBe(1234.5);
    box!.value = '';
    paste(box!, '1.234,5');
    expect(h.read()).toBe(1234.5);
    box!.value = '';
    paste(box!, 'abc');
    expect(box!.value).toBe('');
    expect(h.read()).toBeNull();
    h.destroy();
    box!.remove();
    h = attach({ locale: 'de-DE' });
    paste(box!, '1.234,5');
    expect(box!.value).toBe('1234,5');
    expect(h.read()).toBe(1234.5);
    box!.value = '';
    paste(box!, '−12'); // a true minus sign
    expect(h.read()).toBe(-12);
  });

  it('rounds a pasted number with too many decimals when it replaces the whole text', () => {
    const h = attach({ locale: 'en-US', decimals: 2 }, '9');
    box!.select();
    paste(box!, '3.14159');
    expect(h.read()).toBe(3.14);
    // in the middle of other digits it is refused
    paste(box!, '0.001');
    expect(h.read()).toBe(3.14);
  });

  it('undoes other input that is not a number (IME, autofill)', () => {
    attach({ locale: 'en-US' }, '12');
    box!.value = '12x';
    box!.setSelectionRange(3, 3);
    box!.dispatchEvent(new InputEvent('input', { inputType: 'insertText', data: 'x' }));
    expect(box!.value).toBe('12');
  });

  it('steps with Alt+arrows and PageUp/PageDown within min and max, leaves plain arrows', () => {
    const h = attach({ locale: 'en-US', min: 0, max: 25, step: 0.1 }, '1');
    keydown(box!, 'ArrowUp', { altKey: true });
    expect(h.read()).toBe(1.1);
    keydown(box!, 'ArrowUp', { altKey: true });
    expect(box!.value).toBe('1.2');
    keydown(box!, 'PageDown');
    expect(h.read()).toBe(0.2);
    keydown(box!, 'ArrowDown', { altKey: true });
    keydown(box!, 'ArrowDown', { altKey: true });
    keydown(box!, 'ArrowDown', { altKey: true });
    expect(h.read()).toBe(0);
    box!.value = '24.95';
    keydown(box!, 'PageUp');
    expect(h.read()).toBe(25);
    expect(box!.getAttribute('aria-valuenow')).toBe('25');
    expect(keydown(box!, 'ArrowUp')).toBe(true); // not cancelled: the grid's key
    expect(h.read()).toBe(25);
  });

  it('read() gives null for empty or partial text, never NaN, and clamps nothing', () => {
    const h = attach({ locale: 'en-US', max: 10 });
    expect(h.read()).toBeNull();
    type(box!, '-');
    expect(h.read()).toBeNull();
    type(box!, '.');
    expect(h.read()).toBeNull();
    box!.value = '99';
    expect(h.read()).toBe(99);
  });

  it('destroy() makes it a plain text box again', () => {
    const h = attach({ locale: 'en-US' });
    h.destroy();
    expect(keydown(box!, 'x')).toBe(true);
    expect(box!.hasAttribute('role')).toBe(false);
  });
});

describe('numberEditor', () => {
  const editor = () => host.querySelector<HTMLInputElement>('.gn-editor-number')!;

  it('edits the number as text, refuses letters and saves a number with Enter', () => {
    const g = make();
    g.startEditing(0, 0);
    const ed = editor();
    expect(ed.classList.contains('gn-editor')).toBe(true);
    expect(ed.value).toBe('5');
    expect(ed.style.textAlign).toBe('end');
    type(ed, 'x0');
    expect(ed.value).toBe('50');
    keydown(ed, 'Enter');
    expect(g.isEditing).toBe(false);
    expect(g.getValue(1, 'qty')).toBe(50);
    expect(g.getFocusedCell()).toMatchObject({ rowIndex: 1 });
  });

  it('writes the value in the grid’s locale and reads it back', () => {
    const g = make({ locale: 'de-DE' });
    g.startEditing(1, 0);
    const ed = editor();
    expect(ed.value).toBe('1,5');
    type(ed, '5');
    keydown(ed, 'Enter');
    expect(g.getValue(2, 'qty')).toBe(1.55);
  });

  it('takes decimals from the column’s numberFormat; explicit options win', () => {
    let g = make({
      columns: [
        {
          field: 'qty',
          type: 'number',
          editor: numberEditor(),
          numberFormat: { maximumFractionDigits: 0 },
        },
      ],
    });
    g.startEditing(0, 0);
    type(editor(), '.7');
    expect(editor().value).toBe('57');
    g.stopEditing();
    g.destroy();
    host.remove();
    g = make({}, { min: 0, max: 6 });
    g.startEditing(0, 0);
    type(editor(), '-');
    expect(editor().value).toBe('5');
    keydown(editor(), 'PageUp');
    expect(editor().value).toBe('6');
    keydown(editor(), 'Escape');
    expect(g.getValue(1, 'qty')).toBe(5);
  });

  it('a typed digit starts the edit; a typed letter starts it empty', () => {
    const g = make();
    g.setFocusedCell(0, 'qty');
    keydown(g.elements.scroller, '7');
    expect(editor().value).toBe('7');
    keydown(editor(), 'Escape');
    keydown(g.elements.scroller, 'q');
    expect(g.isEditing).toBe(true);
    expect(editor().value).toBe('');
    keydown(editor(), 'Enter');
    expect(g.getValue(1, 'qty')).toBeNull();
  });

  it('a typed comma or point starts the fraction in the locale', () => {
    const g = make({ locale: 'vi-VN' });
    g.setFocusedCell(0, 'qty');
    keydown(g.elements.scroller, '.');
    expect(editor().value).toBe(',');
    type(editor(), '25');
    keydown(editor(), 'Tab');
    expect(g.getValue(1, 'qty')).toBe(0.25);
  });

  it('keeps Escape, Enter and Tab for the grid and leaves the plain arrows alone', () => {
    const g = make();
    g.startEditing(0, 0);
    expect(keydown(editor(), 'ArrowUp')).toBe(true);
    keydown(editor(), 'Escape');
    expect(g.isEditing).toBe(false);
  });
});
