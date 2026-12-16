/* eslint-disable @typescript-eslint/no-explicit-any */
import type {
  BuiltinEditor,
  CellEditor,
  EditorFactory,
  EditorParams,
  OptionList,
  SelectOption,
} from '../types';
import { normalizeOptions } from '../model/ColumnModel';
import { toDateInputValue, toNumber } from '../utils/value';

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
  const start = p.initialKey ?? (p.value == null ? '' : String(p.value));
  const ed = input('text', p, start);
  return { ...ed, getValue: () => p.column.parse((ed.el as HTMLInputElement).value, p.row) };
};

const numberEditor: EditorFactory = (p) => {
  const start = p.initialKey ?? (p.value == null ? '' : String(p.value));
  const ed = input('text', p, start);
  (ed.el as HTMLInputElement).inputMode = 'decimal';
  return { ...ed, getValue: () => toNumber((ed.el as HTMLInputElement).value) };
};

const dateEditor: EditorFactory = (p) => {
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

const selectEditor: EditorFactory = (p) => {
  const el = document.createElement('select');
  el.className = 'gn-editor gn-editor-select';
  const opts = p.column.optionsFor(p.row);
  if (!p.column.def.required) el.appendChild(new Option('', ''));
  opts.forEach((o, i) => {
    const opt = new Option(o.label, String(i));
    if (o.value === p.value) opt.selected = true;
    el.appendChild(opt);
  });
  el.addEventListener('change', () => p.commit());
  return {
    el,
    focus: () => {
      el.focus();
      // open the list right away where the browser allows it
      (el as any).showPicker?.();
    },
    getValue: () => (el.value === '' ? null : opts[Number(el.value)]?.value),
  };
};

const checkboxEditor: EditorFactory = (p) => {
  const el = document.createElement('input');
  el.type = 'checkbox';
  el.className = 'gn-editor gn-editor-checkbox';
  el.checked = !!p.value;
  return { el, focus: () => el.focus(), getValue: () => el.checked };
};

let comboSeq = 0;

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

  // a fixed list in the grid root, like the menus: the cell does not clip it, the theme applies
  const list = document.createElement('div');
  list.className = 'gn-combo-list';
  list.setAttribute('role', 'listbox');
  const listId = `gn-combo-${++comboSeq}`;
  list.id = listId;
  // full-row editing keeps the editor while the user is in other cells: the list shows on focus
  list.hidden = true;
  box.addEventListener('blur', () => (list.hidden = true));
  box.setAttribute('aria-controls', listId);
  (p.api.elements?.root ?? document.body).appendChild(list);

  let shown: SelectOption[] = [];
  let active = -1;
  let closed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let asking: AbortController | undefined;

  const place = () => {
    const r = wrap.getBoundingClientRect();
    list.style.left = `${r.left}px`;
    list.style.minWidth = `${r.width}px`;
    const below = window.innerHeight - r.bottom;
    if (below < 200 && r.top > below) {
      list.style.top = '';
      list.style.bottom = `${window.innerHeight - r.top + 2}px`;
    } else {
      list.style.bottom = '';
      list.style.top = `${r.bottom + 2}px`;
    }
  };

  const setActive = (i: number) => {
    active = Math.max(-1, Math.min(shown.length - 1, i));
    list.querySelectorAll('.gn-combo-option').forEach((el, j) => {
      el.classList.toggle('gn-active', j === active);
      el.setAttribute('aria-selected', String(j === active));
      if (j === active) (el as HTMLElement).scrollIntoView?.({ block: 'nearest' });
    });
    if (active >= 0) box.setAttribute('aria-activedescendant', `${listId}-${active}`);
    else box.removeAttribute('aria-activedescendant');
  };

  /** Lists `matches`; `all`: the box still names the current value, so mark it. */
  const show = (matches: SelectOption[], all: boolean, typed: boolean) => {
    shown = matches.slice(0, COMBO_LIMIT);
    list.replaceChildren(
      ...shown.map((o, i) => {
        const item = document.createElement('div');
        item.className = 'gn-combo-option';
        item.id = `${listId}-${i}`;
        item.setAttribute('role', 'option');
        item.textContent = o.label;
        if (o.value === p.value) item.classList.add('gn-current');
        // keep the focus in the text box
        item.addEventListener('mousedown', (e) => e.preventDefault());
        item.addEventListener('click', () => {
          box.value = o.label;
          p.commit();
        });
        return item;
      }),
    );
    list.hidden = !shown.length;
    setActive(all ? shown.findIndex((o) => o.value === p.value) : typed ? 0 : -1);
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
      setActive(active + (e.key === 'ArrowDown' ? 1 : -1));
    } else if ((e.key === 'Enter' || e.key === 'Tab') && active >= 0 && shown[active]) {
      box.value = shown[active].label; // then the grid commits
    }
  });

  return {
    el: wrap,
    focus() {
      box.focus();
      if (p.initialKey === undefined) box.select();
      filter();
      place();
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
      list.remove();
    },
  };
};

/** Text over several lines: Alt+Enter or Shift+Enter starts a new line, Enter finishes. */
const textareaEditor: EditorFactory = (p) => {
  const el = document.createElement('textarea');
  el.className = 'gn-editor gn-editor-textarea';
  el.value = p.initialKey ?? (p.value == null ? '' : String(p.value));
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

export const builtinEditors: Record<BuiltinEditor, EditorFactory> = {
  text: textEditor,
  number: numberEditor,
  date: dateEditor,
  select: selectEditor,
  checkbox: checkboxEditor,
  combo: comboEditor,
  textarea: textareaEditor,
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
