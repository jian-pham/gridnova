/* eslint-disable @typescript-eslint/no-explicit-any */
import type { RowNode } from '../types';
import type { Column } from '../model/ColumnModel';
import type { GridCore } from '../core/GridCore';
import type { CellUpdate } from '../services/EditService';
import { cloneRow, isSame, toDateInputValue, toNumber } from '../utils/value';
import { el } from './elements';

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
}

/**
 * A dialog to add or edit one row, built from the column definitions.
 * Uses the same validation as cell editing; saving goes through the normal edit path (undoable).
 */
export class RowForm<T> {
  private dialog: HTMLDialogElement | null = null;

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
    let input: HTMLInputElement | HTMLSelectElement;
    let read: () => any;
    let refresh: (() => void) | undefined;

    switch (col.type) {
      case 'boolean': {
        const box = el('input', 'gn-field-check');
        box.type = 'checkbox';
        box.checked = !!value;
        input = box;
        read = () => box.checked;
        break;
      }
      case 'select': {
        const sel = el('select', 'gn-input');
        let list = col.optionsFor(draft);
        const fill = (selected: unknown) => {
          sel.replaceChildren();
          if (!col.def.required) sel.appendChild(new Option('', ''));
          list.forEach((o, i) => {
            const opt = new Option(o.label, String(i));
            opt.selected = o.value === selected;
            sel.appendChild(opt);
          });
        };
        fill(value);
        input = sel;
        read = () => (sel.value === '' ? null : list[Number(sel.value)]?.value);
        if (typeof col.def.options === 'function') {
          refresh = () => {
            const next = col.optionsFor(draft);
            if (next === list) return;
            const picked = read();
            list = next;
            fill(picked);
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
        n.inputMode = 'decimal';
        n.value = value == null ? '' : String(value);
        input = n;
        read = () => toNumber(n.value);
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
    input.name = col.colId;
    input.disabled = readOnly;
    wrap.appendChild(input);
    const error = el('span', 'gn-field-error', wrap);
    error.setAttribute('aria-live', 'polite');
    return { col, read, input, error, refresh };
  }

  close(): void {
    if (!this.dialog) return;
    if (this.dialog.open && typeof this.dialog.close === 'function') this.dialog.close();
    this.dialog.remove();
    this.dialog = null;
  }
}
