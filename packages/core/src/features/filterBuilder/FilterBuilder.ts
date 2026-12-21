import type {
  AdvancedFilter,
  AdvancedFilterCondition,
  FilterCondition,
  FilterOperator,
  SelectControl,
  SelectItem,
} from '../../types';
import type { Column } from '../../model/ColumnModel';
import type { GridCore } from '../../core/GridCore';
import type { LocaleText } from '../../core/locale';
import { isAdvancedCondition } from '../../model/filter';
import { toDateInputValue } from '../../utils/value';
import { el } from '../../ui/elements';
import { createSelect } from '../../ui/Select';
import { valueBox, type ValueBox } from '../../ui/filterValue';
import { filterKind, opsFor, type OpOption } from '../../ui/filterOps';
import type { FeatureService } from '../../core/modules';

declare module '../../core/modules' {
  interface FeatureServices<T> {
    /** The filter builder (`openFilterBuilder`). */
    filterBuilder: FilterBuilder<T>;
  }
}

/** Operator value of a condition the builder cannot show (kept as it was). */
const CUSTOM = '\u0000custom';

/** What a group or condition of the dialog gives on apply. */
interface Part {
  el: HTMLElement;
  read(): AdvancedFilter | AdvancedFilterCondition | null;
}

let seq = 0;

/**
 * The filter builder (`openFilterBuilder`): a modal dialog to edit the advanced filter as a
 * tree of conditions on any columns, joined by and / or, with nested groups. Nothing changes
 * until Apply.
 */
export class FilterBuilder<T> implements FeatureService {
  private dialog: HTMLDialogElement | null = null;
  private returnFocus: HTMLElement | null = null;
  /** The drop-downs of the open dialog, dropped with it. */
  private controls: SelectControl[] = [];

  constructor(private readonly g: GridCore<T>) {}

  get isOpen(): boolean {
    return !!this.dialog;
  }

  /** A drop-down of the dialog, its list in the dialog (a modal one is over the grid). */
  private select(
    parent: HTMLElement,
    className: string,
    label: string,
    options: SelectItem[],
    value: string,
    onChange: (value: string) => void = () => {},
  ): SelectControl {
    const control = createSelect(this.g.opts, {
      options,
      value,
      className,
      label,
      container: this.dialog ?? this.g.root,
      onChange,
    });
    parent.appendChild(control.el);
    this.controls.push(control);
    return control;
  }

  /** Columns a condition can test: data columns that allow filtering, hidden ones too. */
  columns(): Column<T>[] {
    return this.g.columns.all.filter((c) => c.isData && c.def.filter !== false);
  }

  open(): void {
    const { g } = this;
    this.close();
    g.editing.commitQuietly();
    g.menu.close();
    g.maybe('filterMenu')?.close();
    this.returnFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const t = (key: keyof LocaleText) => g.text(key);

    const dialog = el('dialog', 'gn-dialog gn-filter-builder', g.root) as HTMLDialogElement;
    this.dialog = dialog;
    const titleId = `gn-fb-title-${++seq}`;
    dialog.setAttribute('aria-labelledby', titleId);
    const form = el('form', 'gn-form', dialog);
    form.noValidate = true;
    const title = el('h2', 'gn-form-title', form);
    title.id = titleId;
    title.textContent = t('filterBuilderTitle');
    const body = el('div', 'gn-fb-body', form);

    // with no filter yet, one empty condition to fill in
    const current: AdvancedFilter = g.view.getAdvancedFilter() ?? {
      op: 'and',
      conditions: [{ colId: '' } as AdvancedFilterCondition],
    };
    const root = this.group(body, current, null);

    const actions = el('div', 'gn-form-actions', form);
    const button = (text: string, cls: string, type: 'button' | 'submit' = 'button') => {
      const b = el('button', `gn-btn ${cls}`, actions);
      b.type = type;
      b.textContent = text;
      return b;
    };
    button(t('filterClear'), 'gn-fb-clear').addEventListener('click', () => {
      this.close();
      g.view.setAdvancedFilter(null);
    });
    el('span', 'gn-fm-grow', actions);
    button(t('formCancel'), 'gn-fb-cancel').addEventListener('click', () => this.close());
    button(t('filterApply'), 'gn-btn-primary gn-fb-apply', 'submit');

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const model = root.read() as AdvancedFilter | null;
      this.close();
      g.view.setAdvancedFilter(model);
    });
    dialog.addEventListener('cancel', (e) => {
      e.preventDefault();
      this.close();
    });
    dialog.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        this.close();
      } else if (e.key === 'Tab') this.trap(e);
      // keys typed here are not grid shortcuts
      e.stopPropagation();
    });

    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
    body.querySelector<HTMLElement>('select, .gn-select, input, button')?.focus();
  }

  destroy(): void {
    this.close();
  }

  close(): void {
    const dialog = this.dialog;
    if (!dialog) return;
    this.dialog = null;
    if (dialog.open && typeof dialog.close === 'function') dialog.close();
    dialog.remove();
    this.controls.forEach((c) => c.destroy?.());
    this.controls = [];
    const back = this.returnFocus;
    this.returnFocus = null;
    if (this.g.destroyed) return;
    if (back?.isConnected) back.focus({ preventScroll: true });
    else this.g.grid.focus({ preventScroll: true });
  }

  /** Keeps Tab inside the dialog where `showModal` is missing (older browsers, jsdom). */
  private trap(e: KeyboardEvent): void {
    const items = [
      ...this.dialog!.querySelectorAll<HTMLElement>('select, input, button, [tabindex]'),
    ].filter((x) => !x.hidden && !(x as HTMLInputElement).disabled && x.tabIndex >= 0);
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }

  // ------------------------------------------------------------ parts

  /** A group: its join, its items, and buttons to add more. `onRemove` null for the root. */
  private group(parent: HTMLElement, model: AdvancedFilter, onRemove: (() => void) | null): Part {
    const { g } = this;
    const t = (key: keyof LocaleText) => g.text(key);
    const box = el('div', `gn-fb-group${onRemove ? '' : ' gn-fb-root'}`, parent);
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', t(onRemove ? 'filterBuilderGroup' : 'filterBuilderTitle'));

    const head = el('div', 'gn-fb-head', box);
    const join = this.select(
      head,
      'gn-fb-join',
      t('filterBuilderJoin'),
      [
        { value: 'and', label: t('filterBuilderAll') },
        { value: 'or', label: t('filterBuilderAny') },
      ],
      model.op === 'or' ? 'or' : 'and',
    );
    if (onRemove) {
      el('span', 'gn-fm-grow', head);
      const x = this.removeButton(head, t('filterBuilderRemoveGroup'));
      x.addEventListener('click', onRemove);
    }

    const list = el('div', 'gn-fb-items', box);
    const empty = el('p', 'gn-fb-empty', list);
    empty.textContent = t('filterBuilderEmpty');
    const parts: Part[] = [];
    const paint = () => (empty.hidden = parts.length > 0);

    const add = el('div', 'gn-fb-add', box);
    const addCond = el('button', 'gn-btn gn-fb-add-condition', add);
    addCond.type = 'button';
    addCond.textContent = `+ ${t('filterBuilderAddCondition')}`;
    const addGroup = el('button', 'gn-btn gn-fb-add-group', add);
    addGroup.type = 'button';
    addGroup.textContent = `+ ${t('filterBuilderAddGroup')}`;

    const append = (item: AdvancedFilter | AdvancedFilterCondition): Part => {
      const remove = () => {
        part.el.remove();
        parts.splice(parts.indexOf(part), 1);
        paint();
        addCond.focus();
      };
      const part = isAdvancedCondition(item)
        ? this.condition(list, item, remove)
        : this.group(list, item, remove);
      parts.push(part);
      paint();
      return part;
    };
    for (const item of model.conditions ?? []) append(item);
    addCond.addEventListener('click', () => {
      append({ colId: '', op: '' as FilterOperator })
        .el.querySelector<HTMLElement>('select, .gn-select')
        ?.focus();
    });
    addGroup.addEventListener('click', () => {
      append({ op: 'and', conditions: [{ colId: '', op: '' as FilterOperator }] })
        .el.querySelector<HTMLElement>('.gn-fb-cond :is(select, .gn-select)')
        ?.focus();
    });
    paint();

    return {
      el: box,
      read: () => {
        const conditions = parts
          .map((p) => p.read())
          .filter((x): x is AdvancedFilter | AdvancedFilterCondition => !!x);
        return conditions.length ? { op: join.value as 'and' | 'or', conditions } : null;
      },
    };
  }

  /** One condition: column, operator, up to two values. */
  private condition(
    parent: HTMLElement,
    model: AdvancedFilterCondition,
    onRemove: () => void,
  ): Part {
    const { g } = this;
    const t = (key: keyof LocaleText) => g.text(key);
    const cols = this.columns();
    const line = el('div', 'gn-fb-cond', parent);
    line.setAttribute('role', 'group');
    line.setAttribute('aria-label', t('filterCondition'));

    const colItems = cols.map((c) => ({ value: c.colId, label: c.header || c.colId }));
    // a condition on a column the grid does not have: keep it, named by its id
    if (model.colId && !cols.some((c) => c.colId === model.colId))
      colItems.push({ value: model.colId, label: model.colId });
    // `fill` and `sync` exist by the time the user picks
    const colSel = this.select(
      line,
      'gn-fb-col',
      t('filterBuilderColumn'),
      colItems,
      model.colId || cols[0]?.colId || '',
      () => {
        fill(true);
        sync();
      },
    );
    const opSel = this.select(line, 'gn-fb-op', t('filterBuilderOperator'), [], '', () => {
      sync();
      if (!a.hidden) a.focus();
    });
    // the value boxes follow the column's kind: the date control for dates, else text
    let boxKind = '';
    let a!: ValueBox;
    let b!: ValueBox;
    const boxes = (kind: string) => {
      const box = kind === 'date' ? 'date' : kind === 'number' ? 'number' : 'text';
      if (box === boxKind) return;
      boxKind = box;
      const next = (cls: string, label: string, old?: ValueBox) => {
        const made = valueBox(g, box, cls, label, this.dialog ?? undefined);
        if (old) {
          made.hidden = old.hidden;
          old.el.replaceWith(made.el);
          old.destroy();
        } else line.insertBefore(made.el, list);
        return made;
      };
      a = next('gn-fb-value', t('filterValue'), a);
      b = next('gn-fb-value gn-fb-value2', t('filterBuilderValueTo'), b);
    };
    const list = el('datalist', 'gn-fb-values', line);
    list.id = `gn-fb-list-${++seq}`;
    const x = this.removeButton(line, t('filterBuilderRemoveCondition'));
    x.addEventListener('click', onRemove);

    let ops: OpOption[] = [];
    const custom = model.op && !opsFor(this.kind(model.colId)).some((o) => o.op === model.op);
    const fill = (keep: boolean) => {
      const kind = this.kind(colSel.value);
      const was = opSel.value;
      ops = opsFor(kind);
      const items = [
        { value: '', label: t('opNone') },
        ...ops.map((o) => ({ value: o.op, label: t(o.text) })),
      ];
      // a condition the builder has no row for (e.g. a ticked value list) stays as set
      if (custom && colSel.value === model.colId)
        items.push({ value: CUSTOM, label: t('filterBuilderCustom') });
      opSel.setOptions(items);
      opSel.value = keep && ops.some((o) => o.op === was) ? was : (ops[0]?.op ?? '');
      boxes(kind);
      this.suggest(list, colSel.value);
      if (list.childElementCount) a.input?.setAttribute('list', list.id);
      else a.input?.removeAttribute('list');
    };
    const sync = () => {
      const needs =
        opSel.value === CUSTOM ? 0 : (ops.find((o) => o.op === opSel.value)?.needs ?? 1);
      a.hidden = !opSel.value || needs < 1;
      b.hidden = !opSel.value || needs < 2;
    };
    fill(false);
    if (model.op) {
      opSel.value = custom ? CUSTOM : model.op;
      a.value = this.inputValue(model.value, boxKind);
      b.value = this.inputValue(model.value2, boxKind);
    }
    sync();

    return {
      el: line,
      read: () => {
        const op = opSel.value;
        if (!op || !colSel.value) return null;
        if (op === CUSTOM) return { ...model, colId: colSel.value };
        const needs = ops.find((o) => o.op === op)?.needs ?? 1;
        if (needs >= 1 && a.value.trim() === '') return null;
        if (needs === 2 && b.value.trim() === '') return null;
        const cond: AdvancedFilterCondition = { colId: colSel.value, op: op as FilterOperator };
        if (needs >= 1) cond.value = a.value.trim();
        if (needs === 2) cond.value2 = b.value.trim();
        return cond;
      },
    };
  }

  private removeButton(parent: HTMLElement, label: string): HTMLButtonElement {
    const x = el('button', 'gn-fb-remove', parent);
    x.type = 'button';
    x.textContent = '×';
    x.setAttribute('aria-label', label);
    x.title = label;
    return x;
  }

  private kind(colId: string): string {
    const col = this.g.columns.get(colId);
    return col ? filterKind(col) : 'text';
  }

  /** Choices typed values can match: the labels of select columns, yes / no of booleans. */
  private suggest(list: HTMLDataListElement, colId: string): void {
    list.replaceChildren();
    const col = this.g.columns.get(colId);
    if (!col) return;
    // select columns are matched on their shown text, booleans on true / false
    const texts =
      col.type === 'select'
        ? col.options.map((o) => o.label)
        : col.type === 'boolean'
          ? ['true', 'false']
          : [];
    for (const text of texts) list.appendChild(new Option(text, text));
  }

  /** A condition value as an input shows it (date inputs want yyyy-mm-dd). */
  private inputValue(value: FilterCondition['value'], type: string): string {
    if (value === null || value === undefined) return '';
    if (type === 'date') return toDateInputValue(value) || String(value);
    return String(value);
  }
}
