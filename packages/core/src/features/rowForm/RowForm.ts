import type {
  OptionList,
  RowFormLayout,
  RowFormOptions,
  RowNode,
  SelectItem,
  SelectOption,
} from '../../types';
import type { Column } from '../../model/ColumnModel';
import type { GridCore } from '../../core/GridCore';
import type { CellUpdate } from '../../services/EditService';
import { normalizeOptions } from '../../model/ColumnModel';
import { cloneRow, toDate, toDateInputValue } from '../../utils/value';
import { el, placeFixed } from '../../ui/elements';
import { createSelect } from '../../ui/Select';
import { editorField, usesColumnEditor } from './editor';
import { listedIds, planSections, sectionElement, spanOf } from './layout';
import { RowFormChecks, sameValue } from './checks';
import type { FeatureService } from '../../core/modules';

declare module '../../core/modules' {
  interface FeatureServices<T> {
    /** The row form (`openRowForm`, `editType: 'form'`). */
    rowForm: RowForm<T>;
  }
}

interface Field<T> {
  col: Column<T>;
  read: () => unknown;
  input: HTMLElement;
  error: HTMLElement;
  /** Puts the keyboard in the field. */
  focus: () => void;
  /** Marks the field invalid or not. */
  mark: (invalid: boolean) => void;
  /** Lists the choices again after another field changed (`options` as a function). */
  refresh?: () => void;
  /** A message when the field cannot give a value (a lookup text that names no option). */
  check?: () => string;
  /** Stops a running lookup search. */
  dispose?: () => void;
}

let lookupSeq = 0;
let formSeq = 0;

/** The controls Tab stops at in the form, in order: enabled, shown, not taken out. */
function tabStops(root: HTMLElement): HTMLElement[] {
  const all = root.querySelectorAll<HTMLElement>(
    'input, select, textarea, button, [tabindex]:not([tabindex="-1"])',
  );
  return [...all].filter(
    (e) =>
      e.tabIndex >= 0 &&
      !(e as HTMLInputElement).disabled &&
      e.getClientRects().length > 0 &&
      !e.closest('[inert]'),
  );
}

/**
 * A dialog to add or edit one row, built from the column definitions, laid out by the `form`
 * option (order, groups, fields per line). Uses the same validation as cell editing, and waits
 * for `asyncValidator` answers before it closes; saving goes through the normal edit path (one
 * undo step).
 */
export class RowForm<T> implements FeatureService {
  private dialog: HTMLDialogElement | null = null;
  private disposers: Array<() => void> = [];
  /** Resolves the open form's promise with null when it closes another way (a new form, destroy). */
  private settle: (() => void) | null = null;

  constructor(private readonly g: GridCore<T>) {}

  get isOpen(): boolean {
    return !!this.dialog;
  }

  /** Columns shown in the form, in column order. */
  fields(layout: RowFormLayout | undefined = this.g.opts.form): Column<T>[] {
    const listed = listedIds(layout);
    return this.g.columns.all.filter((c) => {
      if (!c.isData || c.def.form === false) return false;
      if (!c.def.field && !c.def.valueSetter) return false; // computed columns
      return !c.hidden || c.def.form !== undefined || listed.has(c.colId);
    });
  }

  /**
   * Opens the form. `initialKey`: the key typed on a cell with `editType: 'form'`, which goes
   * into the field of `options.focus` as it would into the cell's editor.
   */
  open(
    node: RowNode<T> | null,
    options: RowFormOptions<T> = {},
    initialKey?: string,
  ): Promise<T | null> {
    const { g } = this;
    this.close();
    g.editing.commitQuietly();
    if (!g.events.ask('beforeRowForm', { node, colId: options.focus })) {
      return Promise.resolve(null);
    }
    const isNew = !node;
    const draft: T = node ? cloneRow(node.data) : ({ ...(options.initial ?? {}) } as T);
    const layout = options.layout ?? g.opts.form;
    const id = `gn-form-${++formSeq}`;

    const dialog = el('dialog', 'gn-dialog gn-row-form', g.root) as HTMLDialogElement;
    this.dialog = dialog;
    const title = options.title ?? g.text(isNew ? 'formAddTitle' : 'formEditTitle');
    dialog.setAttribute('aria-label', title);
    const form = el('form', 'gn-form', dialog);
    form.noValidate = true;
    el('h2', 'gn-form-title', form).textContent = title;
    const body = el('div', 'gn-form-body', form);
    const rowError = el('p', 'gn-form-row-error', form);
    rowError.hidden = true;

    const sections = planSections(this.fields(layout), layout);
    const widest = Math.max(...sections.map((s) => s.columns), 1);
    dialog.style.setProperty('--gn-form-columns', String(widest));
    const fields: Field<T>[] = [];
    for (const section of sections) {
      const parent = sectionElement(body, section, sections.length === 1);
      for (const col of section.cols) {
        const key = col.colId === options.focus ? initialKey : undefined;
        const f = this.field(parent, col, draft, node, isNew, `${id}-${fields.length}`, key);
        const span = spanOf(col, section.columns);
        if (span > 1) {
          f.input.closest('.gn-field')?.setAttribute('data-span', String(span));
          (f.input.closest('.gn-field') as HTMLElement | null)?.style.setProperty(
            '--gn-field-span',
            String(span),
          );
        }
        fields.push(f);
      }
    }
    for (const f of fields) if (f.dispose) this.disposers.push(f.dispose);
    if (fields.some((f) => f.refresh)) {
      // a choice can depend on another field (country → port): follow the form, not the row
      form.addEventListener('change', () => {
        for (const f of fields) f.col.setValue(draft, f.read());
        for (const f of fields) f.refresh?.();
      });
    }

    const status = el('p', 'gn-form-status', form);
    status.setAttribute('role', 'status');
    const actions = el('div', 'gn-form-actions', form);
    const cancel = el('button', 'gn-btn', actions);
    cancel.type = 'button';
    cancel.textContent = g.text('formCancel');
    const submit = el('button', 'gn-btn gn-btn-primary', actions);
    submit.type = 'submit';
    submit.textContent = g.text('formSave');

    const checks = new RowFormChecks(g, node);
    this.disposers.push(() => checks.stop());
    const cols = fields.map((f) => f.col);

    return new Promise<T | null>((resolve) => {
      this.settle = () => resolve(null);
      const done = (row: T | null) => {
        this.settle = null;
        this.close();
        g.grid.focus({ preventScroll: true });
        g.events.emit('rowFormClose', { node, row });
        resolve(row);
      };
      const setBusy = (on: boolean) => {
        form.classList.toggle('gn-form-checking', on);
        if (on) form.setAttribute('aria-busy', 'true');
        else form.removeAttribute('aria-busy');
        status.textContent = on ? g.text('formChecking') : '';
      };
      /** Shows the messages; true when there are none. */
      const show = (errors: Record<string, string>): boolean => {
        let first: Field<T> | null = null;
        for (const f of fields) {
          const msg = errors[f.col.colId] ?? '';
          f.error.textContent = msg;
          f.mark(!!msg);
          if (msg && !first) first = f;
        }
        rowError.textContent = errors._row ?? '';
        rowError.hidden = !errors._row;
        if (!Object.keys(errors).length) return true;
        (first as Field<T> | null)?.focus();
        return false;
      };
      /** Checks the form, waits for the server's checks, then writes. */
      const save = () => {
        if (checks.running) return;
        for (const f of fields) f.col.setValue(draft, f.read());
        const errors = g.edits.validateRow(draft);
        for (const f of fields) {
          const msg = f.check?.();
          if (msg && !errors[f.col.colId]) errors[f.col.colId] = msg;
        }
        // answers already got for these values still count
        for (const [k, v] of Object.entries(checks.known(cols, draft))) errors[k] ??= v;
        if (!show(errors)) return;
        const pending = checks.pending(cols, draft);
        if (!pending.length) return finish();
        setBusy(true);
        void checks.run(pending, draft).then((found) => {
          if (!found || this.dialog !== dialog) return; // closed meanwhile
          setBusy(false);
          // typed on while waiting: check what the form holds now
          if (fields.some((f) => !sameValue(f.read(), f.col.getValue(draft)))) return save();
          if (show(found)) finish();
        });
      };
      const finish = () => {
        const saved = this.apply(node, draft, fields, checks);
        if (!saved) return done(null);
        g.events.emit('rowFormSaved', { node: saved, row: saved.data, isNew });
        done(saved.data);
      };
      cancel.addEventListener('click', () => done(null));
      dialog.addEventListener('cancel', (e) => {
        e.preventDefault();
        done(null);
      });
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        save();
      });
      // Tab stays in the form: from the last control to the first and back (a modal dialog
      // alone lets it out to the browser's own controls)
      dialog.addEventListener('keydown', (e) => {
        if (e.key !== 'Tab' || e.defaultPrevented) return;
        const stops = tabStops(form);
        if (!stops.length) return;
        const at = stops.indexOf(document.activeElement as HTMLElement);
        const last = stops.length - 1;
        if (e.shiftKey ? at <= 0 : at === last || at < 0) {
          e.preventDefault();
          stops[e.shiftKey ? last : 0].focus();
        }
      });
      // Enter in an editor that is no text box (stars, a slider) saves, as Enter in the cell
      form.addEventListener('keydown', (e) => {
        const t = e.target as HTMLElement;
        if (e.key !== 'Enter' || e.defaultPrevented || e.isComposing) return;
        if (!t.closest('.gn-field-editor') || t.matches('input, textarea, button, select')) return;
        e.preventDefault();
        save();
      });

      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
      g.events.emit('rowFormOpen', { node });
      const enabled = fields.filter((f) => !(f.input as HTMLInputElement).disabled);
      (enabled.find((f) => f.col.colId === options.focus) ?? enabled[0])?.focus();
    });
  }

  /**
   * Writes the form values: a new row, or one undo step on the existing row. Null when a
   * `beforeRowsAdd` handler refused the new row.
   */
  private apply(
    node: RowNode<T> | null,
    draft: T,
    fields: Field<T>[],
    checks: RowFormChecks<T>,
  ): RowNode<T> | null {
    const { g } = this;
    const cols = fields.map((f) => f.col);
    if (!node) {
      const added = g.data.addRows([draft], {})[0];
      if (added) checks.handOver(added, cols, added.data);
      return added ?? null;
    }
    // the answers got in the form go first, so the write does not ask again
    checks.handOver(node, cols, draft);
    const items: CellUpdate<T>[] = fields
      .map((f) => ({ node, col: f.col, value: f.col.getValue(draft) }))
      .filter((u) => !sameValue(u.col.getValue(node.data), u.value));
    g.edits.apply(items, 'form');
    return node;
  }

  private field(
    parent: HTMLElement,
    col: Column<T>,
    draft: T,
    node: RowNode<T> | null,
    isNew: boolean,
    id: string,
    initialKey?: string,
  ): Field<T> {
    const { g } = this;
    const opts = col.def.form || {};
    const readOnly =
      !isNew && node ? !g.isEditable(node, col, -1) && col.def.editable === false : false;
    // the column's own editor (several controls, buttons): a labelled group, not a <label>
    const own = !readOnly && usesColumnEditor(col);
    const wrap = el(own ? 'div' : 'label', `gn-field gn-field-${col.type}`, parent);
    if (opts.span === 2) wrap.classList.add('gn-field-wide');
    const label = el('span', 'gn-field-label', wrap);
    label.textContent = col.header;
    label.id = `${id}-label`;
    if (col.def.required) el('span', 'gn-required', label).textContent = '*';
    const errorId = `${id}-error`;
    if (own) {
      wrap.classList.add('gn-field-own');
      wrap.setAttribute('role', 'group');
      wrap.setAttribute('aria-labelledby', label.id);
      const f = editorField(g, wrap, col, draft, node, this.dialog ?? g.root, initialKey);
      const control = f.input;
      if (opts.placeholder) {
        const box = control.matches('input, textarea')
          ? control
          : control.querySelector('input, textarea');
        if (box && !(box as HTMLInputElement).placeholder)
          (box as HTMLInputElement).placeholder = opts.placeholder;
      }
      control.dataset.name = col.colId;
      const error = el('span', 'gn-field-error', wrap);
      error.id = errorId;
      error.setAttribute('aria-live', 'polite');
      f.mark(false, errorId);
      return {
        col,
        read: f.read,
        get input() {
          return f.input;
        },
        error,
        focus: f.focus,
        mark: (invalid) => f.mark(invalid, errorId),
        refresh: f.refresh,
        dispose: f.dispose,
      };
    }

    const value = col.getValue(draft);
    let input: HTMLElement;
    /** A control of the grid's (a drop-down, a date box): read-only through `disabled`. */
    let control: { disabled?: boolean; focus(): void } | undefined;
    let read: () => unknown;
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
        const box = g.checkboxControl({
          checked: !!value,
          className: 'gn-field-check',
          // the form follows values that others depend on (see `open`)
          onChange: () => box.el.dispatchEvent(new Event('change', { bubbles: true })),
        });
        control = box;
        input = box.el;
        read = () => box.checked;
        dispose = () => box.destroy?.();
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
        const bounds = col.def.dateInput;
        const date = g.dateControl({
          value: toDate(value),
          className: 'gn-input',
          label: col.header,
          placeholder: opts.placeholder,
          min: toDate(bounds?.min),
          max: toDate(bounds?.max),
          required: !!col.def.required,
          container: this.dialog ?? g.root,
          // the form follows values that others depend on (see `open`)
          onChange: () => date.el.dispatchEvent(new Event('change', { bubbles: true })),
        });
        control = date;
        input = date.el;
        // the data keeps its type: a Date stays a Date, else `YYYY-MM-DD` text
        read = () => {
          const d = date.value;
          if (!(d instanceof Date)) return null;
          return value instanceof Date ? d : toDateInputValue(d);
        };
        dispose = () => date.destroy?.();
        break;
      }
      case 'number': {
        // takes only a number, typed the locale's way (the grid's), or the app's own box
        const o = col.def.numberInput;
        const num = g.numberControl({
          value: typeof value === 'number' ? value : null,
          className: 'gn-input gn-input-number',
          label: col.header,
          placeholder: opts.placeholder,
          locale: o?.locale,
          min: o?.min,
          max: o?.max,
          step: o?.step,
          decimals: o?.decimals ?? col.def.numberFormat?.maximumFractionDigits,
          // the form follows values that others depend on (see `open`)
          onChange: () => num.el.dispatchEvent(new Event('change', { bubbles: true })),
        });
        // a key typed on the cell (`editType: 'form'`) starts the number, as in the cell
        if (
          initialKey !== undefined &&
          /^[\d.,-]$/.test(initialKey) &&
          num.el instanceof HTMLInputElement
        )
          num.el.value = initialKey;
        control = num;
        input = num.el;
        read = () => num.value;
        dispose = () => num.destroy?.();
        break;
      }
      default: {
        // a lookup column shows the label: parse turns it back into the value
        const text = value == null ? '' : col.labelled ? col.labelOf(value, draft) : String(value);
        const t = g.inputControl({
          // a key typed on the cell (`editType: 'form'`) replaces the text, as in the cell
          value: initialKey ?? text,
          className: 'gn-input',
          label: col.header,
          placeholder: opts.placeholder,
          onInput: () => {},
        });
        control = t;
        input = t.el;
        read = () => col.parse(t.value, draft);
        dispose = () => t.destroy?.();
      }
    }
    if (opts.placeholder && 'placeholder' in input)
      (input as HTMLInputElement).placeholder = opts.placeholder;
    if (control) {
      control.disabled = readOnly;
      input.dataset.name = col.colId;
      if (input instanceof HTMLInputElement) input.name = col.colId;
    } else {
      (input as HTMLInputElement).name = col.colId;
      (input as HTMLInputElement).disabled = readOnly;
    }
    if (!input.parentNode) wrap.appendChild(input);
    const error = el('span', 'gn-field-error', wrap);
    error.id = errorId;
    error.setAttribute('aria-live', 'polite');
    input.setAttribute('aria-describedby', errorId);
    const field = input;
    const mark = (invalid: boolean) => {
      field.classList.toggle('gn-invalid', invalid);
      field.setAttribute('aria-invalid', String(invalid));
    };
    const ctl = control;
    const focus = () => {
      if (ctl) ctl.focus();
      else field.focus();
      // after a typed key the caret goes after it
      const box = document.activeElement;
      if (
        initialKey !== undefined &&
        box instanceof HTMLInputElement &&
        box.type === 'text' &&
        field.contains(box)
      ) {
        const end = box.value.length;
        box.setSelectionRange(end, end);
      }
    };
    return { col, read, input, error, focus, mark, refresh, check, dispose };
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
    value: unknown,
  ): {
    input: HTMLInputElement;
    read: () => unknown;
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
    let picked: { value: unknown; label: string } | null =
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

  destroy(): void {
    this.close();
  }

  close(): void {
    const settle = this.settle;
    this.settle = null;
    settle?.();
    for (const dispose of this.disposers) dispose();
    this.disposers = [];
    if (!this.dialog) return;
    if (this.dialog.open && typeof this.dialog.close === 'function') this.dialog.close();
    this.dialog.remove();
    this.dialog = null;
  }
}
