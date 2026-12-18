/* eslint-disable @typescript-eslint/no-explicit-any */
import type { FilterCondition, FilterOperator, RowNode, SelectControl, SelectItem } from '../types';
import type { Column } from '../model/ColumnModel';
import type { GridCore } from '../core/GridCore';
import type { LocaleText } from '../core/locale';
import {
  BLANK_KEY,
  filterPartsOf,
  isMultiFilter,
  matches,
  multiParts,
  valueKey,
} from '../model/filter';
import { compareValues, cssEscape, isBlank } from '../utils/value';
import { el, placeFixed } from './elements';
import { DateTreeList } from './FilterDateTree';
import { createSelect } from './Select';

/** One distinct value of the column, as listed in the popup. */
interface ValueEntry {
  key: string;
  value: any;
  label: string;
  count: number;
}

/** Heading of each part of a multi filter. */
const PART_TITLE = {
  text: 'filterPartText',
  number: 'filterPartNumber',
  date: 'filterPartDate',
  values: 'filterPartValues',
} as const;
let seq = 0;

/** Most values drawn at once; typing in the search box narrows the rest. */
const LIST_LIMIT = 500;
/** An operator offered for a condition: its label, and how many values it needs. */
export type OpOption = { op: FilterOperator; text: keyof LocaleText; needs: 0 | 1 | 2 };

export const TEXT_OPS: OpOption[] = [
  { op: 'contains', text: 'opContains', needs: 1 },
  { op: 'notContains', text: 'opNotContains', needs: 1 },
  { op: 'equals', text: 'opEquals', needs: 1 },
  { op: 'notEquals', text: 'opNotEquals', needs: 1 },
  { op: 'startsWith', text: 'opStartsWith', needs: 1 },
  { op: 'endsWith', text: 'opEndsWith', needs: 1 },
  { op: 'blank', text: 'opBlank', needs: 0 },
  { op: 'notBlank', text: 'opNotBlank', needs: 0 },
];
export const NUMBER_OPS: OpOption[] = [
  { op: 'equals', text: 'opEquals', needs: 1 },
  { op: 'notEquals', text: 'opNotEquals', needs: 1 },
  { op: 'gt', text: 'opGt', needs: 1 },
  { op: 'gte', text: 'opGte', needs: 1 },
  { op: 'lt', text: 'opLt', needs: 1 },
  { op: 'lte', text: 'opLte', needs: 1 },
  { op: 'between', text: 'opBetween', needs: 2 },
  { op: 'blank', text: 'opBlank', needs: 0 },
  { op: 'notBlank', text: 'opNotBlank', needs: 0 },
];
export const DATE_OPS: OpOption[] = [
  { op: 'equals', text: 'opEquals', needs: 1 },
  { op: 'notEquals', text: 'opNotEquals', needs: 1 },
  { op: 'gt', text: 'opAfter', needs: 1 },
  { op: 'lt', text: 'opBefore', needs: 1 },
  { op: 'between', text: 'opBetween', needs: 2 },
  { op: 'blank', text: 'opBlank', needs: 0 },
  { op: 'notBlank', text: 'opNotBlank', needs: 0 },
];

/** How a column is filtered: its `filter` kind, else one from its type. */
export function filterKind(col: Column<any>): 'text' | 'number' | 'date' | 'select' {
  const own = col.def.filter;
  if (own && own !== 'multi') return own;
  return col.type === 'select' || col.type === 'boolean' ? 'select' : col.type;
}

/** The condition operators for a filter kind (`select` columns test their shown text). */
export function opsFor(kind: string): OpOption[] {
  return kind === 'number' ? NUMBER_OPS : kind === 'date' ? DATE_OPS : TEXT_OPS;
}

/** A condition row of the popup. */
interface CondRow {
  op: SelectControl;
  a: HTMLInputElement;
  b: HTMLInputElement;
}

/**
 * The Excel-style filter popup of a column: sort, up to two conditions joined by and / or,
 * and a searchable list of the column's values to tick. Opened from the header's filter
 * button, the header menu, or `grid.openFilterMenu(colId)`.
 */
export class FilterMenu<T> {
  private popup: HTMLElement | null = null;
  private offs: Array<() => void> = [];
  private returnFocus: HTMLElement | null = null;
  /** The column whose popup is open. */
  column: Column<T> | null = null;

  /** The drop-downs of the open popup, dropped with it. */
  private controls: SelectControl[] = [];

  constructor(private readonly g: GridCore<T>) {}

  get isOpen(): boolean {
    return !!this.popup;
  }

  /**
   * True when the column's value list is a tree of years, months and days: a date column
   * with `filterTree` (on the column, else the grid).
   */
  usesDateTree(col: Column<T>): boolean {
    const on = col.def.filterTree ?? this.g.opts.filterTree ?? false;
    return on && (col.type === 'date' || filterKind(col) === 'date');
  }

  /** True when the column shows a filter button and can open the popup. */
  enabled(col: Column<T>): boolean {
    return (
      col.isData &&
      col.def.filter !== false &&
      col.def.filterMenu !== false &&
      this.g.opts.filterMenu !== false &&
      this.g.protection.allows('allowFilter')
    );
  }

  /** A drop-down of the popup (see `createSelect`), put in `parent`. */
  private select(
    parent: HTMLElement,
    className: string,
    label: string,
    options: SelectItem[],
    onChange: (value: string) => void = () => {},
  ): SelectControl {
    const control = createSelect(this.g.opts, {
      options,
      value: options[0]?.value ?? '',
      className,
      label,
      container: this.g.root,
      onChange,
    });
    parent.appendChild(control.el);
    this.controls.push(control);
    return control;
  }

  /** Opens under a header cell (or at viewport coordinates). */
  open(col: Column<T>, at?: HTMLElement | { x: number; y: number }): void {
    const { g } = this;
    this.close();
    if (!this.enabled(col)) return;
    g.editing.commitQuietly();
    g.menu.close();
    this.column = col;
    this.returnFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const t = (key: keyof LocaleText, vars?: Record<string, string | number>) => g.text(key, vars);
    const popup = el('div', 'gn-filter-menu', g.root);
    popup.setAttribute('role', 'dialog');
    popup.setAttribute('aria-label', t('filterMenuTitle', { column: col.header }));
    popup.tabIndex = -1;
    this.popup = popup;

    // ---- sort
    if (g.view.isSortable(col)) {
      const sort = el('div', 'gn-fm-sort', popup);
      const dir = g.state.sort.find((s) => s.colId === col.colId)?.dir;
      for (const d of ['asc', 'desc'] as const) {
        const btn = el('button', 'gn-btn gn-fm-sort-btn', sort);
        btn.type = 'button';
        btn.dataset.dir = d;
        btn.textContent = t(d === 'asc' ? 'menuSortAsc' : 'menuSortDesc');
        btn.classList.toggle('gn-active', dir === d);
        btn.addEventListener('click', () => {
          g.view.setSort([{ colId: col.colId, dir: d }]);
          this.close();
        });
      }
    }

    // ---- filters: conditions and values, or the parts of a multi filter
    const current = g.state.filter[col.colId] ?? null;
    const multi = isMultiFilter(col);
    const sections: Array<{ read: () => FilterCondition | null; focus: HTMLElement | null }> = [];
    let readPlain: (() => FilterCondition | null) | null = null;
    if (multi) {
      popup.classList.add('gn-filter-menu-multi');
      const parts = filterPartsOf(col);
      const now = multiParts(col, current);
      // the value list shows what the column's other parts leave, as the other columns do
      const others: FilterCondition = {
        op: 'multi',
        filters: now.map((f, i) => (parts[i] === 'values' ? null : f)),
      };
      parts.forEach((part, i) => {
        const box = el('div', `gn-fm-part gn-fm-part-${part}`, popup);
        box.setAttribute('role', 'group');
        const title = el('div', 'gn-fm-part-title', box);
        title.id = `gn-fm-part-${++seq}`;
        title.textContent = t(PART_TITLE[part]);
        box.setAttribute('aria-labelledby', title.id);
        if (part === 'values') {
          const v = this.valuesSection(
            box,
            col,
            now[i]?.op === 'in' ? now[i]!.values! : null,
            others,
          );
          sections.push({ read: () => v.read(), focus: v.focus });
        } else {
          const ops = opsFor(part);
          const c = this.conditionSection(box, part, now[i]);
          sections.push({
            read: () => buildFilter(c.rows(), ops, c.joiner(), [], new Set()),
            focus: c.focus,
          });
        }
      });
    } else {
      const { conds, joiner, values } = splitFilter(current);
      const kind = filterKind(col);
      const ops = opsFor(kind);
      const c = kind !== 'select' ? this.conditionSection(popup, kind, null, conds, joiner) : null;
      const v = this.valuesSection(popup, col, values, null);
      sections.push({ read: () => null, focus: c?.focus ?? v.focus });
      readPlain = () =>
        buildFilter(c?.rows() ?? [], ops, c?.joiner() ?? 'and', v.entries, v.checked);
    }

    // ---- actions
    const actions = el('div', 'gn-fm-actions', popup);
    const button = (text: string, cls: string, action: () => void) => {
      const b = el('button', `gn-btn ${cls}`, actions);
      b.type = 'button';
      b.textContent = text;
      b.addEventListener('click', action);
      return b;
    };
    button(t('filterClear'), 'gn-fm-clear', () => {
      g.view.setColumnFilter(col.colId, null);
      this.close();
    });
    el('span', 'gn-fm-grow', actions);
    button(t('formCancel'), 'gn-fm-cancel', () => this.close());
    const apply = () => {
      let picked: FilterCondition | null;
      if (readPlain) picked = readPlain();
      else {
        const filters = sections.map((s) => s.read());
        picked = filters.some(Boolean) ? { op: 'multi', filters } : null;
      }
      g.view.setColumnFilter(col.colId, picked);
      this.close();
    };
    button(t('filterApply'), 'gn-btn-primary gn-fm-apply', apply);

    popup.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        this.close();
      } else if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') {
        const input = e.target as HTMLInputElement;
        if (input.type === 'checkbox') return;
        e.preventDefault();
        apply();
      }
    });
    // keys typed here are not grid shortcuts
    popup.addEventListener('keydown', (e) => e.stopPropagation());

    this.place(popup, at, col);
    sections.find((x) => x.focus)?.focus?.focus({ preventScroll: true });

    const outside = (e: Event) => {
      const target = e.target as Element;
      // a drop-down's list lies on the grid root, outside the popup
      if (popup.contains(target) || target.closest?.('.gn-filter-btn, .gn-list')) return;
      this.close();
    };
    const close = () => this.close();
    document.addEventListener('mousedown', outside, true);
    window.addEventListener('resize', close);
    g.frame.scroller.addEventListener('scroll', close, { passive: true });
    this.offs.push(
      () => document.removeEventListener('mousedown', outside, true),
      () => window.removeEventListener('resize', close),
      () => g.frame.scroller.removeEventListener('scroll', close),
    );
    g.header.paint();
  }

  /**
   * Up to two conditions joined by and / or, for a filter kind. `cond` is a stored part (a
   * condition, or an and / or of two); `conds` and `joiner` are already split.
   */
  private conditionSection(
    box: HTMLElement,
    kind: string,
    cond: FilterCondition | null | undefined,
    conds?: FilterCondition[],
    joiner?: 'and' | 'or',
  ): {
    rows: () => Array<{ op: FilterOperator | ''; a: string; b: string }>;
    joiner: () => 'and' | 'or';
    focus: HTMLElement;
  } {
    const t = (key: keyof LocaleText) => this.g.text(key);
    if (!conds) {
      const split = splitFilter(cond ?? null);
      conds = split.conds;
      joiner = split.joiner;
    }
    const ops = opsFor(kind);
    const holder = el('div', 'gn-fm-conds', box);
    const row = (c: FilterCondition | undefined): CondRow => {
      const line = el('div', 'gn-fm-cond', holder);
      // `sync` and the first input exist by the time the user picks
      const op = this.select(
        line,
        'gn-fm-op',
        t('filterCondition'),
        [{ value: '', label: t('opNone') }, ...ops.map((o) => ({ value: o.op, label: t(o.text) }))],
        () => {
          sync();
          if (!a.hidden) a.focus();
        },
      );
      const inputs = el('div', 'gn-fm-inputs', line);
      const input = () => {
        const i = el('input', 'gn-fm-value', inputs);
        i.type = kind === 'date' ? 'date' : kind === 'number' ? 'number' : 'text';
        i.setAttribute('aria-label', t('filterValue'));
        return i;
      };
      const a = input();
      const b = input();
      op.value = c && ops.some((o) => o.op === c.op) ? c.op : '';
      a.value = c?.value != null ? String(c.value) : '';
      b.value = c?.value2 != null ? String(c.value2) : '';
      const sync = () => {
        const needs = ops.find((o) => o.op === op.value)?.needs ?? 1;
        a.hidden = !op.value || needs < 1;
        b.hidden = !op.value || needs < 2;
      };
      sync();
      return { op, a, b };
    };
    const rows: CondRow[] = [row(conds[0])];
    const join = this.select(holder, 'gn-fm-join', t('filterJoin'), [
      { value: 'and', label: t('filterAnd') },
      { value: 'or', label: t('filterOr') },
    ]);
    join.value = joiner ?? 'and';
    rows.push(row(conds[1]));
    return {
      rows: () =>
        rows.map((r) => ({ op: r.op.value as FilterOperator | '', a: r.a.value, b: r.b.value })),
      joiner: () => join.value as 'and' | 'or',
      focus: rows[0].op.el,
    };
  }

  /**
   * The searchable list of the column's values to tick. `values` are the ticked values
   * (null: all); `own` is a filter on this column the listed rows must pass as well.
   */
  private valuesSection(
    box: HTMLElement,
    col: Column<T>,
    values: any[] | null,
    own: FilterCondition | null,
  ): {
    entries: ValueEntry[];
    checked: Set<string>;
    /** An `in` condition, or null when every value is ticked. */
    read: () => FilterCondition | null;
    focus: HTMLElement | null;
  } {
    const { g } = this;
    const t = (key: keyof LocaleText, vars?: Record<string, string | number>) => g.text(key, vars);
    const entries = this.distinct(col, own);
    const checked = new Set<string>(
      values
        ? values.map(valueKey).filter((k) => entries.some((e) => e.key === k))
        : entries.map((e) => e.key),
    );
    const search = el('input', 'gn-fm-search', box);
    search.type = 'search';
    search.placeholder = t('filterSearch');
    search.setAttribute('aria-label', t('filterSearch'));
    const all = el('label', 'gn-fm-item gn-fm-all', box);
    const allBox = el('input', 'gn-fm-check', all);
    allBox.type = 'checkbox';
    el('span', 'gn-fm-label', all).textContent = t('filterSelectAll');
    const list = el('div', 'gn-fm-list', box);
    list.setAttribute('aria-label', t('filterPartValues'));
    // a date column may list years → months → days (`filterTree`)
    const tree = this.usesDateTree(col)
      ? new DateTreeList(
          list,
          entries,
          g.opts.locale,
          { checked, changed: () => paintAll() },
          LIST_LIMIT,
          g.rtl,
        )
      : null;
    // native check boxes, so a group of them, not a listbox (which owns only options)
    if (!tree) list.setAttribute('role', 'group');
    const note = el('div', 'gn-fm-note', box);
    // a data source has no full list of values unless the column gives one
    const hidden = g.server.active && !col.def.filterValues;
    if (hidden) for (const part of [search, all, list, note]) part.hidden = true;

    let shown: ValueEntry[] = entries;
    const paintTree = (q: string) => {
      const { keys, rows } = tree!.paint(q);
      const keep = new Set(keys);
      shown = entries.filter((e) => keep.has(e.key));
      note.textContent =
        rows > LIST_LIMIT
          ? t('filterMore', { shown: LIST_LIMIT, total: rows })
          : rows
            ? ''
            : t('filterNoValues');
      paintAll();
    };
    const paint = () => {
      const q = search.value.trim().toLowerCase();
      if (tree) return paintTree(q);
      shown = q ? entries.filter((e) => e.label.toLowerCase().includes(q)) : entries;
      list.replaceChildren();
      for (const e of shown.slice(0, LIST_LIMIT)) {
        const item = el('label', 'gn-fm-item', list);
        const box = el('input', 'gn-fm-check', item);
        box.type = 'checkbox';
        box.checked = checked.has(e.key);
        box.dataset.key = e.key;
        el('span', 'gn-fm-label', item).textContent = e.label;
        el('span', 'gn-fm-count', item).textContent = e.count ? String(e.count) : '';
      }
      note.textContent =
        shown.length > LIST_LIMIT
          ? t('filterMore', { shown: LIST_LIMIT, total: shown.length })
          : shown.length
            ? ''
            : t('filterNoValues');
      paintAll();
    };
    const paintAll = () => {
      const on = shown.filter((e) => checked.has(e.key)).length;
      allBox.checked = shown.length > 0 && on === shown.length;
      allBox.indeterminate = on > 0 && on < shown.length;
    };
    list.addEventListener('change', (e) => {
      if (tree) return;
      const box = e.target as HTMLInputElement;
      if (box.checked) checked.add(box.dataset.key!);
      else checked.delete(box.dataset.key!);
      paintAll();
    });
    allBox.addEventListener('change', () => {
      for (const e of shown) {
        if (allBox.checked) checked.add(e.key);
        else checked.delete(e.key);
      }
      if (tree) tree.refresh();
      else
        for (const box of list.querySelectorAll<HTMLInputElement>('input')) {
          box.checked = allBox.checked;
        }
      paintAll();
    });
    search.addEventListener('input', paint);
    paint();
    return {
      entries,
      checked,
      read: () => buildFilter([], [], 'and', entries, checked),
      focus: hidden ? null : search,
    };
  }

  close(): void {
    if (!this.popup) return;
    this.popup.remove();
    this.popup = null;
    this.column = null;
    this.controls.forEach((c) => c.destroy?.());
    this.controls = [];
    this.offs.forEach((off) => off());
    this.offs = [];
    const back = this.returnFocus;
    this.returnFocus = null;
    if (back?.isConnected) back.focus({ preventScroll: true });
    this.g.header.paint();
  }

  /**
   * The column's distinct values with their counts, from the rows that pass the other
   * columns' filters (as in Excel), sorted like the column sorts.
   */
  /** The column's `filterValues`, for a data source (no counts). */
  private listedValues(col: Column<T>): ValueEntry[] {
    const { g } = this;
    const seen = new Set<string>();
    const out: ValueEntry[] = [];
    for (const value of col.def.filterValues ?? []) {
      const key = valueKey(value);
      if (seen.has(key)) continue;
      seen.add(key);
      const label =
        key === BLANK_KEY
          ? g.text('filterBlanks')
          : col.type === 'boolean'
            ? g.text(value ? 'yes' : 'no')
            : col.labelled
              ? col.labelOf(value)
              : col.format(value, { value } as never, g.opts.locale) || String(value);
      out.push({ key, value, label, count: 0 });
    }
    return out;
  }

  private distinct(col: Column<T>, own: FilterCondition | null = null): ValueEntry[] {
    const { g } = this;
    if (g.server.active) return this.listedValues(col);
    const others = Object.entries(g.state.filter)
      .filter(([id, cond]) => id !== col.colId && cond)
      .map(([id, cond]) => ({ c: g.columns.get(id), cond }))
      .filter((f): f is { c: Column<T>; cond: FilterCondition } => !!f.c);
    if (own) others.push({ c: col, cond: own });
    const map = new Map<string, ValueEntry & { node: RowNode<T> }>();
    for (const n of g.rows.allNodes()) {
      if (n.group || (g.opts.hideDeletedRows && n.state === 'deleted')) continue;
      if (
        !others.every(({ c, cond }) =>
          matches(c, c.getValue(n.data), cond, () => g.view.textOf(c, n)),
        )
      )
        continue;
      const value = col.getValue(n.data);
      const key = valueKey(value);
      const e = map.get(key);
      if (e) e.count++;
      else map.set(key, { key, value, label: '', count: 1, node: n });
    }
    const out = [...map.values()];
    for (const e of out) {
      e.label =
        e.key === BLANK_KEY
          ? g.text('filterBlanks')
          : col.type === 'boolean'
            ? g.text(e.value ? 'yes' : 'no')
            : col.format(e.value, g.cellParams(e.node, col, -1), g.opts.locale) || String(e.value);
    }
    const blanks = out.filter((e) => e.key === BLANK_KEY);
    const rest = out
      .filter((e) => e.key !== BLANK_KEY)
      .sort((a, b) =>
        col.labelled ? a.label.localeCompare(b.label) : compareValues(a.value, b.value, col.type),
      );
    return [...rest, ...blanks].map(({ key, value, label, count }) => ({
      key,
      value,
      label,
      count,
    }));
  }

  /** Under the header cell, kept inside the viewport. */
  private place(
    popup: HTMLElement,
    at: HTMLElement | { x: number; y: number } | undefined,
    col: Column<T>,
  ): void {
    let x = 0;
    let y = 0;
    const anchor =
      at instanceof HTMLElement
        ? (at.closest<HTMLElement>('.gn-header-leaf') ?? at)
        : !at
          ? this.g.frame.header.el.querySelector<HTMLElement>(
              `.gn-header-leaf[data-col-id="${cssEscape(col.colId)}"]`,
            )
          : null;
    if (anchor) {
      const r = anchor.getBoundingClientRect();
      x = r.left;
      y = r.bottom;
    } else if (at && !(at instanceof HTMLElement)) {
      x = at.x;
      y = at.y;
    }
    popup.style.left = '0px';
    popup.style.top = '0px';
    const { width, height } = popup.getBoundingClientRect();
    const vw = document.documentElement.clientWidth || window.innerWidth;
    const vh = document.documentElement.clientHeight || window.innerHeight;
    placeFixed(
      popup,
      Math.max(4, Math.min(x, vw - width - 4)),
      Math.max(4, Math.min(y, vh - height - 4)),
    );
  }
}

/** Splits a column filter into its conditions (up to two) and its ticked values. */
export function splitFilter(cond: FilterCondition | null): {
  conds: FilterCondition[];
  joiner: 'and' | 'or';
  values: any[] | null;
} {
  if (!cond) return { conds: [], joiner: 'and', values: null };
  if (cond.op === 'in') return { conds: [], joiner: 'and', values: cond.values ?? [] };
  if (cond.op === 'and' || cond.op === 'or') {
    const parts = cond.conditions ?? [];
    const list = parts.find((c) => c.op === 'in');
    const rest = parts.filter((c) => c !== list);
    if (list && cond.op === 'and') {
      // the popup builds { and: [conditions, values] }
      const inner = rest.length === 1 ? rest[0] : { op: 'and' as const, conditions: rest };
      const sub = splitFilter(inner);
      return { conds: sub.conds, joiner: sub.joiner, values: list.values ?? [] };
    }
    if (!list) {
      return {
        conds: rest.filter((c) => c.op !== 'and' && c.op !== 'or').slice(0, 2),
        joiner: cond.op,
        values: null,
      };
    }
  }
  return { conds: [cond], joiner: 'and', values: null };
}

/** The popup's choices as one filter condition, or null for no filter. */
export function buildFilter(
  rows: Array<{ op: FilterOperator | ''; a: string; b: string }>,
  ops: Array<{ op: FilterOperator; needs: 0 | 1 | 2 }>,
  joiner: 'and' | 'or',
  entries: Array<{ key: string; value: any }>,
  checked: Set<string>,
): FilterCondition | null {
  const conds: FilterCondition[] = [];
  for (const r of rows) {
    if (!r.op) continue;
    const needs = ops.find((o) => o.op === r.op)?.needs ?? 1;
    if (needs >= 1 && r.a.trim() === '') continue;
    if (needs === 2 && r.b.trim() === '') continue;
    const c: FilterCondition = { op: r.op };
    if (needs >= 1) c.value = r.a.trim();
    if (needs === 2) c.value2 = r.b.trim();
    conds.push(c);
  }
  const condition = conds.length > 1 ? { op: joiner, conditions: conds } : (conds[0] ?? null);
  const everything = entries.every((e) => checked.has(e.key));
  const list: FilterCondition | null = everything
    ? null
    : {
        op: 'in',
        values: entries
          .filter((e) => checked.has(e.key))
          .map((e) => (isBlank(e.value) ? null : e.value)),
      };
  if (condition && list) return { op: 'and', conditions: [condition, list] };
  return condition ?? list;
}
