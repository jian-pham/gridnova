/* eslint-disable @typescript-eslint/no-explicit-any */
import type {
  BuiltinEditor,
  CellEditor,
  EditorFactory,
  EditorParams,
  OptionList,
  SelectItem,
  SelectOption,
} from '../types';
import { normalizeOptions } from '../model/ColumnModel';
import { createSelect, PopupList, useNative } from '../ui/Select';
import { toDateInputValue } from '../utils/value';
import { plainValue } from '../utils/richText';
import { numberEditor as numberInputEditor } from './numberInput';
import { dateEditor as calendarDateEditor, dateRangeEditor, dateTimeEditor } from './dateEditors';
import { multiSelectEditor } from './multiSelect';
import { treeSelectEditor } from './treeSelect';
import { fileEditor } from './fileInput';
import { ratingEditor } from '../ui/renderers/rating';
import { sliderEditor } from '../ui/renderers/slider';

function input(type: string, p: EditorParams<any>, initial: string): CellEditor {
  const el = document.createElement('input');
  el.type = type;
  el.className = 'gn-editor gn-editor-input';
  el.value = initial;
  if (p.column.type === 'number' || p.column.def.align === 'right') el.style.textAlign = 'right';
  return {
    el,
    focus() {
      el.focus();
      // caret at the end: after the typed key, or after the existing text for F2 / double click
      if (type !== 'date') {
        const len = el.value.length;
        try {
          el.setSelectionRange(len, len);
        } catch {
          /* not supported for this input type */
        }
      }
    },
    getValue: () => el.value,
  };
}

const textEditor: EditorFactory = (p) => {
  const start = p.initialKey ?? (p.value == null ? '' : String(plainValue(p.value)));
  const ed = input('text', p, start);
  return { ...ed, getValue: () => p.column.parse((ed.el as HTMLInputElement).value, p.row) };
};

/** The number editor: one that takes only a number, with the column's `numberInput` options. */
const numberEditor: EditorFactory = (p) => numberInputEditor(p.column.def.numberInput)(p);

/** The browser's date box, for `nativeControls`. */
const nativeDateEditor: EditorFactory = (p) => {
  const ed = input('date', p, toDateInputValue(p.value));
  return {
    ...ed,
    getValue: () => {
      const v = (ed.el as HTMLInputElement).value;
      if (!v) return null;
      // keep the type the data already uses
      if (p.value instanceof Date) {
        const [y, m, d] = v.split('-').map(Number);
        return new Date(y, m - 1, d);
      }
      return v;
    },
  };
};

/**
 * A drop-down of the column's options (the row's, when `options` is a function): the grid's
 * own list, the browser's `<select>` with `nativeControls`, or the app's `components.select`.
 * The list opens with the editor; typing a letter while the cell is selected starts there.
 */
const selectEditor: EditorFactory = (p) => {
  const opts = p.column.optionsFor(p.row);
  const required = !!p.column.def.required;
  const items: SelectItem[] = opts.map((o, i) => ({ value: String(i), label: o.label }));
  if (!required) items.unshift({ value: '', label: '' });
  const at = opts.findIndex((o) => o.value === p.value);
  const grid = p.api.getOptions();
  const control = createSelect(grid, {
    options: items,
    value: at >= 0 ? String(at) : '',
    className: 'gn-editor gn-editor-select',
    label: p.column.header || p.column.colId,
    container: p.api.elements?.root ?? document.body,
    editor: true,
    onChange: () => p.commit(),
  });
  return {
    el: control.el,
    focus: () => {
      control.focus();
      // the key that started the edit: the first choice it starts
      const key = p.initialKey;
      if (key && key.length === 1) {
        const i = opts.findIndex((o) => o.label.toLowerCase().startsWith(key.toLowerCase()));
        if (i >= 0) {
          control.value = String(i);
          control.focus();
        }
      }
    },
    getValue: () => {
      const v = control.value;
      if (v === '') return required ? p.value : null;
      // a required column whose value is not among the options keeps it until one is chosen
      return opts[Number(v)]?.value ?? p.value;
    },
    destroy: () => control.destroy?.(),
  };
};

const checkboxEditor: EditorFactory = (p) => {
  const el = document.createElement('input');
  el.type = 'checkbox';
  el.className = 'gn-editor gn-editor-checkbox';
  el.checked = !!p.value;
  return { el, focus: () => el.focus(), getValue: () => el.checked };
};

/** Most options a combo list shows at once; typing narrows the rest. */
const COMBO_LIMIT = 200;

/**
 * A text box over a filtered list of the column's options (the row's, when `options` is a
 * function). With `lookup` the list is the server's answer to what was typed. Arrows move in
 * the list, Enter or a click picks; text that matches no option keeps the old value.
 */
const comboEditor: EditorFactory = (p) => {
  const col = p.column;
  const lookup = col.def.lookup;
  // with a lookup: the latest answer; else the row's options
  let opts: SelectOption[] = lookup ? [] : col.optionsFor(p.row);
  const wrap = document.createElement('div');
  wrap.className = 'gn-editor gn-editor-combo';
  const box = document.createElement('input');
  box.className = 'gn-editor-combo-input';
  box.setAttribute('role', 'combobox');
  box.setAttribute('aria-autocomplete', 'list');
  box.setAttribute('aria-expanded', 'true');
  wrap.appendChild(box);
  const currentLabel = p.value == null || p.value === '' ? '' : col.labelOf(p.value, p.row);
  box.value = p.initialKey ?? currentLabel;

  // a list on a layer of the grid root, like the menus: the cell does not clip it
  let shown: SelectOption[] = [];
  const list = new PopupList(
    p.api.elements?.root ?? document.body,
    box,
    (i) => {
      box.value = shown[i].label;
      p.commit();
    },
    'gn-combo-list',
  );
  // full-row editing keeps the editor while the user is in other cells: the list shows on focus
  box.addEventListener('blur', () => list.hide());

  let closed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let asking: AbortController | undefined;

  /** Lists `matches`; `all`: the box still names the current value, so mark it. */
  const show = (matches: SelectOption[], all: boolean, typed: boolean) => {
    shown = matches.slice(0, COMBO_LIMIT);
    list.render(
      shown.map((o) => ({ label: o.label, current: o.value === p.value })),
      all ? shown.findIndex((o) => o.value === p.value) : typed ? 0 : -1,
      'gn-combo-option',
    );
    if (document.activeElement === box) list.show(wrap);
    else list.hide();
  };

  const setSearching = (on: boolean) => {
    wrap.classList.toggle('gn-combo-searching', on);
    if (on) box.setAttribute('aria-busy', 'true');
    else box.removeAttribute('aria-busy');
  };

  /** Asks the lookup for `text` once typing pauses; a newer search aborts the older one. */
  const search = (text: string) => {
    clearTimeout(timer);
    asking?.abort();
    asking = undefined;
    if (text.length < (lookup!.minLength ?? 1)) {
      setSearching(false);
      show([], false, false);
      return;
    }
    setSearching(true);
    timer = setTimeout(() => {
      const ask = (asking = new AbortController());
      let answer: Promise<OptionList | null | undefined>;
      try {
        answer = Promise.resolve(lookup!.search(text, p.row, { signal: ask.signal }));
      } catch (error) {
        answer = Promise.reject(error);
      }
      const done = (found: OptionList | null | undefined) => {
        if (ask.signal.aborted || closed) return;
        asking = undefined;
        opts = normalizeOptions(found ?? []);
        col.remember(opts); // so the cell can show the label of what is picked
        setSearching(false);
        show(opts, false, true);
      };
      // a failed search lists nothing; the cell keeps its value
      answer.then(done, () => done([]));
    }, lookup!.delay ?? 250);
  };

  const filter = () => {
    const q = box.value.trim().toLowerCase();
    // a box that still shows the current value lists everything
    const all = !q || (!!currentLabel && box.value === currentLabel);
    if (lookup) {
      // the current value is no search; with `minLength: 0` an empty one lists the defaults
      search(all ? '' : box.value.trim());
      return;
    }
    show(all ? opts : opts.filter((o) => o.label.toLowerCase().includes(q)), all, !!q);
  };

  box.addEventListener('input', filter);
  box.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      list.setActive(list.active + (e.key === 'ArrowDown' ? 1 : -1));
    } else if ((e.key === 'Enter' || e.key === 'Tab') && list.active >= 0 && shown[list.active]) {
      box.value = shown[list.active].label; // then the grid commits
    }
  });

  return {
    el: wrap,
    focus() {
      box.focus();
      if (p.initialKey === undefined) box.select();
      filter();
    },
    getValue() {
      const text = box.value.trim();
      if (!text) return null;
      if (text === currentLabel.trim()) return p.value;
      const lower = text.toLowerCase();
      const hit =
        opts.find((o) => o.label === text) ??
        opts.find((o) => o.label.toLowerCase() === lower) ??
        // typed in full before the answer came: a label met earlier still names it
        (lookup ? col.optionsFor().find((o) => o.label === text) : undefined);
      return hit ? hit.value : p.value;
    },
    destroy: () => {
      closed = true;
      clearTimeout(timer);
      asking?.abort();
      list.destroy();
    },
  };
};

/** Text over several lines: Alt+Enter or Shift+Enter starts a new line, Enter finishes. */
const textareaEditor: EditorFactory = (p) => {
  const el = document.createElement('textarea');
  el.className = 'gn-editor gn-editor-textarea';
  el.value = p.initialKey ?? (p.value == null ? '' : String(plainValue(p.value)));
  el.rows = 5;
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.altKey || e.shiftKey)) {
      e.preventDefault();
      e.stopPropagation(); // not the grid's Enter
      el.setRangeText('\n', el.selectionStart, el.selectionEnd, 'end');
    }
  });
  return {
    el,
    focus() {
      el.focus();
      const len = el.value.length;
      el.setSelectionRange(len, len);
    },
    getValue: () => p.column.parse(el.value, p.row),
  };
};

/** The grid's calendar, or the browser's date box with `nativeControls`. */
const dateEditor: EditorFactory = (p) =>
  useNative(p.api.getOptions())
    ? nativeDateEditor(p)
    : calendarDateEditor(p.column.def.dateInput)(p);

export const builtinEditors: Record<BuiltinEditor, EditorFactory> = {
  text: textEditor,
  number: numberEditor,
  date: dateEditor,
  datetime: (p) => dateTimeEditor(p.column.def.dateInput)(p),
  daterange: (p) => dateRangeEditor(p.column.def.dateInput)(p),
  select: selectEditor,
  multiselect: (p) => multiSelectEditor(p.column.def.multiSelect)(p),
  treeselect: treeSelectEditor(),
  checkbox: checkboxEditor,
  combo: comboEditor,
  textarea: textareaEditor,
  file: fileEditor(),
  rating: ratingEditor(),
  slider: sliderEditor(),
};

const DEFAULT_EDITOR: Record<string, BuiltinEditor> = {
  number: 'number',
  date: 'date',
  select: 'select',
  boolean: 'checkbox',
};

/** Picks the editor: the column's own (factory or registered name), else one for its type. */
export function editorFor(
  p: EditorParams<any>,
  editors: Map<string, EditorFactory<any>>,
): CellEditor {
  const e = p.column.def.editor;
  if (typeof e === 'function') return e(p);
  // formula columns take text, whatever their type
  const def = p.column.def;
  const name = e ?? (def.formulas ? 'text' : def.lookup ? 'combo' : DEFAULT_EDITOR[p.column.type]);
  const factory = editors.get(name ?? 'text');
  if (!factory) throw new Error(`[gridnova] unknown editor "${String(e)}"`);
  return factory(p);
}
