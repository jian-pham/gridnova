/* eslint-disable @typescript-eslint/no-explicit-any */
import type { CellEditor, EditorFactory, EditorParams } from '../types';
import { toNumber } from '../utils/value';

/** Options of a number-only input (`attachNumberInput`, `numberEditor`). */
export interface NumberInputOptions {
  /** The locale whose decimal and group separators are typed. Default: the browser's. */
  locale?: string;
  /** The smallest value. A minus sign can be typed only when it is below 0 or not set. */
  min?: number;
  /** The largest value (the arrow keys stop there; typing more is left to validation). */
  max?: number;
  /** What Alt+ArrowUp / Alt+ArrowDown add or take away (PageUp / PageDown: ten times). Default 1. */
  step?: number;
  /** The most digits after the decimal separator; 0 takes whole numbers only. Default: any. */
  decimals?: number;
}

/** A text input made number-only by `attachNumberInput`. */
export interface NumberInputHandle {
  /** The number typed: null when empty or not yet a number (`-`, `,`). Never NaN. */
  read(): number | null;
  /** Takes the listeners off; the input becomes a plain text box again. */
  destroy(): void;
}

interface Separators {
  decimal: string;
  group: string;
}

const cache = new Map<string, Separators>();

/** The locale's decimal and group separators. */
function separatorsOf(locale: string | undefined): Separators {
  const k = locale ?? '';
  let s = cache.get(k);
  if (!s) {
    let decimal = '.';
    let group = ',';
    try {
      const nf = new Intl.NumberFormat(locale);
      decimal = nf.formatToParts(1.1).find((p) => p.type === 'decimal')?.value ?? '.';
      group = nf.formatToParts(1234567.1).find((p) => p.type === 'group')?.value ?? '';
    } catch {
      /* an unknown locale: keep the English separators */
    }
    s = { decimal, group };
    cache.set(k, s);
  }
  return s;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Western, Arabic-Indic and Persian digits are all read as digits.
const DIGIT = '0-9\\u0660-\\u0669\\u06F0-\\u06F9';
// The ASCII hyphen, the true minus sign and the full-width hyphen are all a minus.
const MINUS = '\\-\\u2212\\uFF0D';

/** The rules for one input: which text is a valid (partial) number, and how to read it. */
class NumberRules {
  readonly sep: Separators;
  readonly allowMinus: boolean;
  private readonly partial: RegExp;
  private readonly groups: RegExp;

  constructor(readonly o: NumberInputOptions) {
    this.sep = separatorsOf(o.locale);
    this.allowMinus = o.min === undefined || o.min < 0;
    // a space stands for the group separator when that is a (no-break) space, as in fr-FR
    const groupChars = this.sep.group
      ? escapeRe(this.sep.group) + (/\s/.test(this.sep.group) ? ' ' : '')
      : '';
    this.groups = groupChars ? new RegExp(`[${groupChars}]`, 'g') : /(?!)/g;
    const minus = this.allowMinus ? `[${MINUS}]?` : '';
    // groups may come between digits of the whole part only, never first
    const whole = groupChars ? `(?:[${DIGIT}][${DIGIT}${groupChars}]*)?` : `[${DIGIT}]*`;
    const fracLen = o.decimals === undefined ? '*' : `{0,${Math.max(0, o.decimals)}}`;
    const frac = o.decimals === 0 ? '' : `(?:${escapeRe(this.sep.decimal)}[${DIGIT}]${fracLen})?`;
    this.partial = new RegExp(`^${minus}${whole}${frac}$`);
  }

  /** True when the text is a number, or the start of one. */
  valid(text: string): boolean {
    return this.partial.test(text);
  }

  read(text: string): number | null {
    let s = text.trim().replace(this.groups, '');
    s = s.replace(new RegExp(`[${MINUS}]`, 'g'), '-');
    s = s.replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660));
    s = s.replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
    s = s.split(this.sep.decimal).join('.');
    if (!/\d/.test(s)) return null;
    const n = Number(s);
    return Number.isFinite(n) ? n : null;
  }

  /** The number as text to edit: no grouping, the locale's decimal separator. */
  format(n: number | null | undefined): string {
    if (n == null || !Number.isFinite(n)) return '';
    // shortest text that reads back as the same number (0.1 + 0.2 stays as it is)
    let s = String(n);
    if (/e/i.test(s)) {
      s = n.toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 20 });
    }
    return s.replace('.', this.sep.decimal);
  }

  /**
   * Pasted or dropped text as text to edit: `1,234.5` and `1.234,5` both work (with both
   * separators the last one is the decimal). Null when it is not a number.
   */
  normalize(raw: string): string | null {
    let s = raw.trim().replace(/[\s\u00a0\u202f']/g, '');
    s = s.replace(new RegExp(`[${MINUS}]`, 'g'), '-');
    if (this.sep.group && !/\s/.test(this.sep.group)) s = s.split(this.sep.group).join('\u0001');
    s = s.split(this.sep.decimal).join('\u0002');
    // what is left of '.' and ',' when the locale uses neither (fr: '.')
    s = s.replace(/[.,]/g, (c) => (c === '.' ? '\u0003' : '\u0004'));
    if (!new RegExp(`^-?[${DIGIT}\\u0001-\\u0004]*$`).test(s)) return null;
    const marks = [...s].filter((c) => c >= '\u0001' && c <= '\u0004');
    let decimalMark: string | undefined;
    if (new Set(marks).size > 1) decimalMark = marks[marks.length - 1];
    else if (marks.length === 1 && marks[0] !== '\u0001') decimalMark = marks[0];
    else if (marks.length && marks[0] === '\u0002') decimalMark = '\u0002';
    if (decimalMark && marks.filter((c) => c === decimalMark).length > 1) return null;
    let out = '';
    for (const c of s) {
      if (c === decimalMark) out += this.sep.decimal;
      else if (c < '\u0001' || c > '\u0004') out += c;
    }
    return out;
  }

  /** Rounds to `decimals` and keeps between min and max. */
  fit(n: number): number {
    const { min, max, decimals } = this.o;
    if (decimals !== undefined) n = Number(n.toFixed(Math.max(0, Math.min(20, decimals))));
    if (min !== undefined && n < min) n = min;
    if (max !== undefined && n > max) n = max;
    return n;
  }
}

const fractionDigits = (n: number) => {
  const s = String(n);
  const e = /e-(\d+)$/.exec(s);
  if (e) return Number(e[1]);
  return s.includes('.') ? s.split('.')[1].length : 0;
};

/** Input types that put text in (as opposed to deleting, undo, formatting). */
const INSERTS = /^insert(Text|FromPaste|FromDrop|ReplacementText|CompositionText|FromYank)$/;

/**
 * Makes a text input number-only: a key, paste, drop or IME text that would not leave a number
 * (or the start of one) is refused. One minus sign (only when `min` is below 0 or not set) and
 * one decimal separator of the locale; the locale's group separator may be typed and is ignored.
 * Alt+ArrowUp / Alt+ArrowDown step by `step`, PageUp / PageDown by ten steps, within min and
 * max; plain ArrowUp / ArrowDown are left to the page (the grid moves with them).
 */
export function attachNumberInput(
  input: HTMLInputElement,
  options: NumberInputOptions = {},
): NumberInputHandle {
  const rules = new NumberRules(options);
  const { decimal } = rules.sep;
  let last = input.value;
  let refusedTimer: ReturnType<typeof setTimeout> | undefined;

  const hadRole = input.hasAttribute('role');
  if (!hadRole) input.setAttribute('role', 'spinbutton');
  if (!input.inputMode) input.inputMode = options.decimals === 0 ? 'numeric' : 'decimal';
  input.setAttribute('aria-keyshortcuts', 'Alt+ArrowUp Alt+ArrowDown PageUp PageDown');
  if (options.min !== undefined) input.setAttribute('aria-valuemin', String(options.min));
  if (options.max !== undefined) input.setAttribute('aria-valuemax', String(options.max));

  const syncAria = () => {
    const n = rules.read(input.value);
    if (n === null) input.removeAttribute('aria-valuenow');
    else input.setAttribute('aria-valuenow', String(n));
  };
  syncAria();

  /** A short flash, so the user sees the key was heard and refused. */
  const refuse = () => {
    input.classList.remove('gn-number-refused');
    // restart the animation when keys are refused one after another
    void input.offsetWidth;
    input.classList.add('gn-number-refused');
    clearTimeout(refusedTimer);
    refusedTimer = setTimeout(() => input.classList.remove('gn-number-refused'), 400);
  };

  const selection = (): [number, number] => {
    const len = input.value.length;
    return [input.selectionStart ?? len, input.selectionEnd ?? len];
  };

  /** The text after putting `text` over the selection. */
  const after = (text: string): string => {
    const [a, b] = selection();
    return input.value.slice(0, a) + text + input.value.slice(b);
  };

  /** Puts text over the selection ourselves (the browser's own insert was cancelled). */
  const insert = (text: string) => {
    const [a, b] = selection();
    input.setRangeText(text, a, b, 'end');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };

  const setValue = (n: number) => {
    input.value = rules.format(n);
    const len = input.value.length;
    input.setSelectionRange(len, len);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };

  const stepBy = (count: number) => {
    const step = options.step && options.step > 0 ? options.step : 1;
    const from = rules.read(input.value) ?? rules.fit(0);
    // round to the digits in play, so 0.1 + 0.2 gives 0.3
    const digits = Math.min(20, Math.max(fractionDigits(step), fractionDigits(from)));
    setValue(rules.fit(Number((from + count * step).toFixed(digits))));
  };

  /** Pasted or dropped text: read it as a number in any usual notation, then put it in. */
  const take = (raw: string) => {
    const text = rules.normalize(raw);
    if (text === null) return refuse();
    const next = after(text);
    if (rules.valid(next)) return insert(text);
    // too many decimals: a whole number pasted over everything is rounded rather than refused
    const [a, b] = selection();
    const n = rules.read(text);
    if (a === 0 && b === input.value.length && n !== null && options.decimals !== undefined) {
      const v = Number(n.toFixed(Math.max(0, Math.min(20, options.decimals))));
      if (rules.valid(rules.format(v))) return setValue(v);
    }
    refuse();
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.isComposing || e.ctrlKey || e.metaKey) return;
    const k = e.key;
    if ((k === 'ArrowUp' || k === 'ArrowDown') && e.altKey) {
      e.preventDefault();
      e.stopPropagation();
      stepBy(k === 'ArrowUp' ? 1 : -1);
      return;
    }
    if (k === 'PageUp' || k === 'PageDown') {
      e.preventDefault();
      e.stopPropagation();
      stepBy(k === 'PageUp' ? 10 : -10);
      return;
    }
    if (k.length !== 1 || e.altKey) return;
    // the keypad's decimal key types the locale's separator, whatever it prints ('.' in vi-VN)
    if (e.code === 'NumpadDecimal' && k !== decimal) {
      e.preventDefault();
      if (rules.valid(after(decimal))) insert(decimal);
      else refuse();
      return;
    }
    if (!rules.valid(after(k))) {
      e.preventDefault();
      refuse();
    }
  };

  const onBeforeInput = (e: InputEvent) => {
    if (!INSERTS.test(e.inputType) || e.data == null) return;
    if (e.inputType === 'insertFromPaste' || e.inputType === 'insertFromDrop') return;
    if (!rules.valid(after(e.data)) && e.cancelable) {
      e.preventDefault();
      refuse();
    }
  };

  const onPaste = (e: ClipboardEvent) => {
    const text = e.clipboardData?.getData('text/plain');
    if (text == null) return;
    e.preventDefault();
    take(text);
  };

  const onDrop = (e: DragEvent) => {
    const text = e.dataTransfer?.getData('text/plain');
    if (text == null) return;
    e.preventDefault();
    input.focus();
    take(text);
  };

  // The last word: whatever got in another way (an IME, autofill) and is not a number is undone.
  const onInput = (e: Event) => {
    const type = (e as InputEvent).inputType ?? '';
    if (!rules.valid(input.value) && (type === '' || INSERTS.test(type))) {
      // text set by our own code (a raw value with more decimals) stays
      if (type === '' && !e.isTrusted) {
        last = input.value;
        return syncAria();
      }
      const pos = Math.max(0, (input.selectionStart ?? 0) - (input.value.length - last.length));
      input.value = last;
      input.setSelectionRange(pos, pos);
      refuse();
    }
    last = input.value;
    syncAria();
  };

  input.addEventListener('keydown', onKey);
  input.addEventListener('beforeinput', onBeforeInput);
  input.addEventListener('paste', onPaste);
  input.addEventListener('drop', onDrop);
  input.addEventListener('input', onInput);

  return {
    read: () => rules.read(input.value),
    destroy() {
      clearTimeout(refusedTimer);
      input.removeEventListener('keydown', onKey);
      input.removeEventListener('beforeinput', onBeforeInput);
      input.removeEventListener('paste', onPaste);
      input.removeEventListener('drop', onDrop);
      input.removeEventListener('input', onInput);
      input.classList.remove('gn-number-refused');
      if (!hadRole) input.removeAttribute('role');
      input.removeAttribute('aria-keyshortcuts');
    },
  };
}

/** The number as text to edit in the locale (no grouping); '' for no number. */
export function formatNumberForEdit(n: unknown, locale?: string): string {
  return new NumberRules({ locale }).format(typeof n === 'number' ? n : null);
}

/**
 * The number cell editor: a text box that takes only a number (see `attachNumberInput`),
 * right-aligned, whose value is a number or null. Options not given come from the column
 * (`numberFormat.maximumFractionDigits` gives `decimals`) and the grid (`locale`).
 */
export function numberEditor<T = any>(options: NumberInputOptions = {}): EditorFactory<T> {
  return (p: EditorParams<T>): CellEditor => {
    const def = p.column.def;
    const o: NumberInputOptions = {
      locale: p.api.getOptions().locale,
      decimals: def.numberFormat?.maximumFractionDigits,
      ...options,
    };
    const rules = new NumberRules(o);
    const el = document.createElement('input');
    el.type = 'text';
    el.className = 'gn-editor gn-editor-input gn-editor-number';
    el.autocomplete = 'off';
    el.spellcheck = false;
    // numbers line up on the end edge, which is the left in a right-to-left grid
    el.style.textAlign = 'end';

    const raw = p.value;
    // data may hold numbers as text ('12.5'): read that the neutral way, not in the locale
    let start = rules.format(typeof raw === 'number' ? raw : toNumber(raw));
    const key = p.initialKey;
    if (key !== undefined) {
      // '.' or ',' as the first key starts the fraction, in any locale
      const typed = (key === '.' || key === ',') && o.decimals !== 0 ? rules.sep.decimal : key;
      start = rules.valid(typed) ? typed : '';
    }
    el.value = start;
    const handle = attachNumberInput(el, o);

    return {
      el,
      focus() {
        el.focus();
        // caret at the end: after the typed key, or after the number for F2 / double click
        const len = el.value.length;
        el.setSelectionRange(len, len);
      },
      getValue: () => handle.read(),
      destroy: () => handle.destroy(),
    };
  };
}
