/* eslint-disable @typescript-eslint/no-explicit-any */
import type { OptionList, RowNode, SelectControl, SelectItem, SelectOption } from '../types';
import type { Column } from '../model/ColumnModel';
import type { GridCore } from '../core/GridCore';
import type { CellUpdate } from '../services/EditService';
import { normalizeOptions } from '../model/ColumnModel';
import { cloneRow, isSame, toDateInputValue } from '../utils/value';
import { el, placeFixed } from './elements';
import { createSelect } from './Select';
import { attachNumberInput, formatNumberForEdit } from '../editing/numberInput';

export interface RowFormOptions<T> {
  title?: string;
  /** Starting values for a new row. */
  initial?: Partial<T>;
}

interface Field<T> {
  col: Column<T>;
  read: () => any;
  input: HTMLElement;
  error: HTMLElement;
  /** Lists the choices again after another field changed (`options` as a function). */
  refresh?: () => void;
  /** A message when the field cannot give a value (a lookup text that names no option). */
  check?: () => string;
  /** Stops a running lookup search. */
  dispose?: () => void;
}

let lookupSeq = 0;

/**
 * A dialog to add or edit one row, built from the column definitions.
 * Uses the same validation as cell editing; saving goes through the normal edit path (undoable).
 */
export class RowForm<T> {
  private dialog: HTMLDialogElement | null = null;
  private disposers: Array<() => void> = [];

  constructor(private readonly g: GridCore<T>) {}

  /** Columns shown in the form. */
  fields(): Column<T>[] {
    return this.g.columns.all.filter((c) => {
      if (!c.isData || c.def.form === false) return false;
      if (!c.def.field && !c.def.valueSetter) return false; // computed columns
      return !c.hidden || c.def.form !== undefined;
    });
  }

  open(node: RowNode<T> | null, options: RowFormOptions<T> = {}): Promise<T | null> {
    const { g } = this;
    this.close();
    g.editing.commitQuietly();
    const isNew = !node;
    const draft: T = node ? cloneRow(node.data) : ({ ...(options.initial ?? {}) } as T);

    const dialog = el('dialog', 'gn-dialog', g.root) as HTMLDialogElement;
    this.dialog = dialog;
    dialog.setAttribute(
      'aria-label',
      options.title ?? g.text(isNew ? 'formAddTitle' : 'formEditTitle'),
    );
    const form = el('form', 'gn-form', dialog);
    form.noValidate = true;
    el('h2', 'gn-form-title', form).textContent = dialog.getAttribute('aria-label');
    const body = el('div', 'gn-form-body', form);
    const rowError = el('p', 'gn-form-row-error', form);
    rowError.hidden = true;

    const fields = this.fields().map((col) => this.field(body, col, draft, node, isNew));
    for (const f of fields) if (f.dispose) this.disposers.push(f.dispose);
    if (fields.some((f) => f.refresh)) {
      // a choice can depend on another field (country → port): follow the form, not the row
      form.addEventListener('change', () => {
        for (const f of fields) f.col.setValue(draft, f.read());
        for (const f of fields) f.refresh?.();
      });
    }

    const actions = el('div', 'gn-form-actions', form);
    const cancel = el('button', 'gn-btn', actions);
    cancel.type = 'button';
    cancel.textContent = g.text('formCancel');
    const submit = el('button', 'gn-btn gn-btn-primary', actions);
    submit.type = 'submit';
    submit.textContent = g.text('formSave');

    return new Promise<T | null>((resolve) => {
      const done = (row: T | null) => {
        this.close();
        g.root.focus({ preventScroll: true });
        g.events.emit('rowFormClose', { node, row });
        resolve(row);
      };
      cancel.addEventListener('click', () => done(null));
      dialog.addEventListener('cancel', (e) => {
        e.preventDefault();
        done(null);
      });
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        for (const f of fields) f.col.setValue(draft, f.read());
        const errors = g.edits.validateRow(draft);
        for (const f of fields) {
          const msg = f.check?.();
          if (msg && !errors[f.col.colId]) errors[f.col.colId] = msg;
        }
        let first: HTMLElement | null = null;
        for (const f of fields) {
          const msg = errors[f.col.colId] ?? '';
          f.error.textContent = msg;
          f.input.classList.toggle('gn-invalid', !!msg);
          f.input.setAttribute('aria-invalid', String(!!msg));
          if (msg && !first) first = f.input;
        }
        rowError.textContent = errors._row ?? '';
        rowError.hidden = !errors._row;
        if (Object.keys(errors).length) {
          first?.focus();
          return;
        }
        done(this.apply(node, draft, fields));
      });

      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
      g.events.emit('rowFormOpen', { node });
      (
        fields.find((f) => !(f.input as HTMLInputElement).disabled)?.input as
          HTMLElement | undefined
      )?.focus();
    });
  }

  /** Writes the form values: a new row, or one undo step on the existing row. */
  private apply(node: RowNode<T> | null, draft: T, fields: Field<T>[]): T {
    const { g } = this;
    if (!node) return g.data.addRows([draft], {})[0].data;
    const items: CellUpdate<T>[] = fields
      .map((f) => ({ node, col: f.col, value: f.col.getValue(draft) }))
      .filter((u) => !isSame(u.col.getValue(node.data), u.value));
    g.edits.apply(items, 'form');
    return node.data;
  }

  private field(
    parent: HTMLElement,
    col: Column<T>,
    draft: T,
    node: RowNode<T> | null,
    isNew: boolean,
  ): Field<T> {
    const { g } = this;
    const opts = col.def.form || {};
    const wrap = el('label', `gn-field gn-field-${col.type}`, parent);
    if (opts.span === 2) wrap.classList.add('gn-field-wide');
    const label = el('span', 'gn-field-label', wrap);
    label.textContent = col.header;
    if (col.def.required) el('span', 'gn-required', label).textContent = '*';

    const value = col.getValue(draft);
    const readOnly =
      !isNew && node ? !g.isEditable(node, col, -1) && col.def.editable === false : false;
    let input: HTMLElement;
    let control: SelectControl | undefined;
    let read: () => any;
    let refresh: (() => void) | undefined;
    let check: (() => string) | undefined;
    let dispose: (() => void) | undefined;

    // a server search, as the `combo` editor does in the cell
    const lookup = col.def.lookup && !col.def.formulas && col.type !== 'boolean';
    switch (lookup ? 'lookup' : col.type) {
      case 'lookup': {
        const f = this.lookupField(wrap, col, draft, value);
        input = f.input;
        read = f.read;
        check = f.check;
        dispose = f.dispose;
        break;
      }
      case 'boolean': {
        const box = el('input', 'gn-field-check');
        box.type = 'checkbox';
        box.checked = !!value;
        input = box;
        read = () => box.checked;
        break;
      }
      case 'select': {
        let list = col.optionsFor(draft);
        const items = (): SelectItem[] => [
          ...(col.def.required ? [] : [{ value: '', label: '' }]),
          ...list.map((o, i) => ({ value: String(i), label: o.label })),
        ];
        const keyOf = (v: unknown) => {
          const i = list.findIndex((o) => o.value === v);
          return i >= 0 ? String(i) : '';
        };
        const sel = createSelect(g.opts, {
          options: items(),
          value: keyOf(value),
          className: 'gn-input',
          label: col.header,
          container: this.dialog ?? g.root,
          // the form follows choices that others depend on (see `open`)
          onChange: () => sel.el.dispatchEvent(new Event('change', { bubbles: true })),
        });
        control = sel;
        input = sel.el;
        read = () => (sel.value === '' ? null : list[Number(sel.value)]?.value);
        dispose = () => sel.destroy?.();
        if (typeof col.def.options === 'function') {
          refresh = () => {
            const next = col.optionsFor(draft);
            if (next === list) return;
            const picked = read();
            list = next;
            sel.setOptions(items());
            sel.value = keyOf(picked);
          };
        }
        break;
      }
      case 'date': {
        const d = el('input', 'gn-input');
        d.type = 'date';
        d.value = toDateInputValue(value);
        input = d;
        read = () => {
          if (!d.value) return null;
          if (value instanceof Date) {
            const [y, m, day] = d.value.split('-').map(Number);
            return new Date(y, m - 1, day);
          }
          return d.value;
        };
        break;
      }
      case 'number': {
        const n = el('input', 'gn-input gn-input-number');
        n.type = 'text';
        const locale = g.opts.locale;
        n.value = formatNumberForEdit(value, locale);
        // takes only a number, typed the locale's way
        const num = attachNumberInput(n, {
          locale,
          decimals: col.def.numberFormat?.maximumFractionDigits,
          ...col.def.numberInput,
        });
        input = n;
        read = () => num.read();
        break;
      }
      default: {
        const t = el('input', 'gn-input');
        t.type = 'text';
        // a lookup column shows the label: parse turns it back into the value
        t.value = value == null ? '' : col.labelled ? col.labelOf(value, draft) : String(value);
        input = t;
        read = () => col.parse(t.value, draft);
      }
    }
    if (opts.placeholder && 'placeholder' in input)
      (input as HTMLInputElement).placeholder = opts.placeholder;
    if (control) {
      control.disabled = readOnly;
      input.dataset.name = col.colId;
    } else {
      (input as HTMLInputElement).name = col.colId;
      (input as HTMLInputElement).disabled = readOnly;
    }
    if (!input.parentNode) wrap.appendChild(input);
    const error = el('span', 'gn-field-error', wrap);
    error.setAttribute('aria-live', 'polite');
    return { col, read, input, error, refresh, check, dispose };
  }

  /**
   * A text box that asks `lookup.search` as the user types (debounced, the older request
   * aborted) and lists the answer under it. Arrows move in the list, Enter or a click picks.
   * Text that names no option is an error on save; an empty box saves a blank value.
   */
  private lookupField(
    wrap: HTMLElement,
    col: Column<T>,
    draft: T,
    value: any,
  ): {
    input: HTMLInputElement;
    read: () => any;
    check: () => string;
    dispose: () => void;
  } {
    const { g } = this;
    const lookup = col.def.lookup!;
    const box = el('div', 'gn-lookup', wrap);
    const input = el('input', 'gn-input gn-lookup-input', box);
    input.type = 'text';
    input.autocomplete = 'off';
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-expanded', 'false');
    const list = el('div', 'gn-lookup-list', box);
    const listId = `gn-lookup-${++lookupSeq}`;
    list.id = listId;
    list.setAttribute('role', 'listbox');
    list.hidden = true;
    input.setAttribute('aria-controls', listId);

    const startLabel = value == null || value === '' ? '' : col.labelOf(value, draft);
    input.value = startLabel;
    /** The value picked; the starting one until the text changes. */
    let picked: { value: any; label: string } | null =
      value == null || value === '' ? null : { value, label: startLabel };
    let opts: SelectOption[] = [];
    let active = -1;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let asking: AbortController | undefined;
    let closed = false;

    /**
     * Fixed under the box, so the scrolling form body does not cut the list off (the dialog has
     * no transform once its opening animation is over).
     */
    const place = () => {
      const r = input.getBoundingClientRect();
      list.style.width = `${r.width}px`;
      const below = window.innerHeight - r.bottom;
      const h = list.getBoundingClientRect().height;
      const above = below < 160 && r.top > below;
      placeFixed(list, r.left, above ? r.top - 2 - h : r.bottom + 2);
    };
    const setOpen = (open: boolean) => {
      list.hidden = !open;
      input.setAttribute('aria-expanded', String(open));
      if (open) place();
    };
    // the list does not follow a scrolled form: close it
    wrap.closest('.gn-form-body')?.addEventListener('scroll', () => setOpen(false));
    const setActive = (i: number) => {
      active = Math.max(-1, Math.min(opts.length - 1, i));
      list.querySelectorAll('.gn-lookup-option').forEach((o, j) => {
        o.classList.toggle('gn-active', j === active);
        o.setAttribute('aria-selected', String(j === active));
        if (j === active) (o as HTMLElement).scrollIntoView?.({ block: 'nearest' });
      });
      if (active >= 0) input.setAttribute('aria-activedescendant', `${listId}-${active}`);
      else input.removeAttribute('aria-activedescendant');
    };
    const pick = (o: SelectOption) => {
      picked = { value: o.value, label: o.label };
      input.value = o.label;
      setOpen(false);
      // dependent fields (`options` as a function) follow the pick
      input.dispatchEvent(new Event('change', { bubbles: true }));
    };
    const show = (list2: SelectOption[]) => {
      opts = list2.slice(0, 200);
      list.replaceChildren(
        ...opts.map((o, i) => {
          const item = el('div', 'gn-lookup-option');
          item.id = `${listId}-${i}`;
          item.setAttribute('role', 'option');
          item.textContent = o.label;
          if (picked && o.value === picked.value) item.classList.add('gn-current');
          item.addEventListener('mousedown', (e) => e.preventDefault()); // keep the focus
          item.addEventListener('click', () => pick(o));
          return item;
        }),
      );
      if (!opts.length && input.value.trim()) {
        el('div', 'gn-lookup-empty', list).textContent = g.text('formLookupNoResults');
      }
      setOpen(list.childElementCount > 0);
      setActive(opts.length ? 0 : -1);
    };
    const setSearching = (on: boolean) => {
      box.classList.toggle('gn-lookup-searching', on);
      if (on) input.setAttribute('aria-busy', 'true');
      else input.removeAttribute('aria-busy');
    };
    const search = (text: string) => {
      clearTimeout(timer);
      asking?.abort();
      asking = undefined;
      if (text.length < (lookup.minLength ?? 1)) {
        setSearching(false);
        show([]);
        return;
      }
      setSearching(true);
      timer = setTimeout(() => {
        const ask = (asking = new AbortController());
        let answer: Promise<OptionList | null | undefined>;
        try {
          answer = Promise.resolve(lookup.search(text, draft, { signal: ask.signal }));
        } catch (error) {
          answer = Promise.reject(error);
        }
        const done = (found: OptionList | null | undefined) => {
          if (ask.signal.aborted || closed) return;
          asking = undefined;
          const list2 = normalizeOptions(found ?? []);
          col.remember(list2); // the cell shows the label of what is picked
          setSearching(false);
          show(list2);
        };
        answer.then(done, () => done([]));
      }, lookup.delay ?? 250);
    };

    input.addEventListener('input', () => {
      const text = input.value.trim();
      if (picked && input.value !== picked.label) picked = null;
      search(text);
    });
    input.addEventListener('keydown', (e) => {
      const open = !list.hidden && opts.length > 0;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (!open) {
          search(input.value.trim());
          return;
        }
        setActive(active + (e.key === 'ArrowDown' ? 1 : -1));
      } else if (e.key === 'Enter' && open && active >= 0) {
        e.preventDefault(); // pick, do not submit the form
        pick(opts[active]);
      } else if (e.key === 'Escape' && !list.hidden) {
        e.preventDefault();
        e.stopPropagation(); // close the list, not the dialog
        setOpen(false);
      }
    });
    input.addEventListener('blur', () => setOpen(false));

    const read = () => {
      const text = input.value.trim();
      if (!text) return null;
      if (picked && input.value === picked.label) return picked.value;
      // typed in full: a label seen in an answer, or one the column knows, still names it
      const lower = text.toLowerCase();
      const hit =
        opts.find((o) => o.label === text) ??
        opts.find((o) => o.label.toLowerCase() === lower) ??
        col.optionFromText(text, draft);
      return hit ? hit.value : value;
    };
    const check = () => {
      const text = input.value.trim();
      if (!text || (picked && input.value === picked.label)) return '';
      const lower = text.toLowerCase();
      const known =
        opts.some((o) => o.label.toLowerCase() === lower) || !!col.optionFromText(text, draft);
      return known ? '' : g.text('formLookupNoMatch');
    };
    const dispose = () => {
      closed = true;
      clearTimeout(timer);
      asking?.abort();
    };
    return { input, read, check, dispose };
  }

  close(): void {
    for (const dispose of this.disposers) dispose();
    this.disposers = [];
    if (!this.dialog) return;
    if (this.dialog.open && typeof this.dialog.close === 'function') this.dialog.close();
    this.dialog.remove();
    this.dialog = null;
  }
}
