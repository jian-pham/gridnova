/* eslint-disable @typescript-eslint/no-explicit-any */
import type { BuiltinEditor, CellEditor, EditorFactory, EditorParams } from '../types';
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
  return { ...ed, getValue: () => p.column.parse((ed.el as HTMLInputElement).value) };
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
  const opts = p.column.options;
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
 * A text box over a filtered list of the column's options. Arrows move in the list, Enter
 * or a click picks; text that matches no option keeps the old value.
 */
const comboEditor: EditorFactory = (p) => {
  const opts = p.column.options;
  const wrap = document.createElement('div');
  wrap.className = 'gn-editor gn-editor-combo';
  const box = document.createElement('input');
  box.className = 'gn-editor-combo-input';
  box.setAttribute('role', 'combobox');
  box.setAttribute('aria-autocomplete', 'list');
  box.setAttribute('aria-expanded', 'true');
  wrap.appendChild(box);
  const current = opts.find((o) => o.value === p.value);
  box.value = p.initialKey ?? current?.label ?? '';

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

  let shown: typeof opts = [];
  let active = -1;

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

  const filter = () => {
    const q = box.value.trim().toLowerCase();
    // a box that still shows the current value lists everything
    const all = !q || (current && box.value === current.label);
    const matches = all ? opts : opts.filter((o) => o.label.toLowerCase().includes(q));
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
    const at = all && current ? shown.indexOf(current) : q ? 0 : -1;
    setActive(at);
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
      const hit =
        opts.find((o) => o.label === text) ??
        opts.find((o) => o.label.toLowerCase() === text.toLowerCase());
      return hit ? hit.value : p.value;
    },
    destroy: () => list.remove(),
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
    getValue: () => p.column.parse(el.value),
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
  const name = e ?? (p.column.def.formulas ? 'text' : DEFAULT_EDITOR[p.column.type]);
  const factory = editors.get(name ?? 'text');
  if (!factory) throw new Error(`[gridnova] unknown editor "${String(e)}"`);
  return factory(p);
}
