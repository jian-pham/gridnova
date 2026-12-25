import type { CellParams, ColumnDef, DateValue } from '../types';
import type { Column } from '../model/ColumnModel';
import type { GridCore } from '../core/GridCore';
import type { FilterCondition } from '../types';
import {
  filterPartsOf,
  isMultiFilter,
  multiParts,
  parseFilterText,
  withPart,
} from '../model/filter';
import { isBlank, toDate, toDateInputValue } from '../utils/value';
import { PANES } from './Frame';
import { appendContent, checkbox } from './CellView';
import { filterKind } from './filterOps';
import { addIcon, addRequiredMark } from './icons';
import { clear, el } from './elements';
import { createSelect } from './Select';

/** Column headers, header groups and the filter row. */
export class HeaderView<T> {
  private filterTimer = 0;
  /** Group header cells and the group definition each one shows. */
  private groupCells = new WeakMap<Element, ColumnDef<T>>();

  constructor(private readonly g: GridCore<T>) {}

  /**
   * Height of each header row (group levels, then the leaf row), without the filter row, as
   * last measured. Empty while every row is `headerHeight` (no `autoHeaderHeight`).
   */
  private levels: number[] = [];

  /** Heights of the header rows, outermost group first. */
  levelHeights(): number[] {
    const { columns } = this.g;
    const depth = columns.headerDepth;
    if (this.levels.length === depth) return this.levels;
    return new Array<number>(depth).fill(this.g.headerHeight);
  }

  /** Height of the whole header: its rows and the filter row. */
  get height(): number {
    const filter = this.g.opts.filterRow ? this.g.headerHeight : 0;
    return sum(this.levelHeights(), 0, this.g.columns.headerDepth) + filter;
  }

  render(): void {
    this.draw();
    if (!this.anyAutoHeight()) {
      this.levels = [];
      return;
    }
    // drawn at the heights it had, then measured: drawn again only when a row must change
    const next = this.measure();
    const prev = this.levelHeights();
    this.levels = next;
    if (next.every((h, i) => h === prev[i])) return;
    this.g.frame.layout();
    this.draw();
  }

  private draw(): void {
    const { g } = this;
    const levels = this.levelHeights();
    const offsets = {
      left: 0,
      center: g.columns.centerStart,
      right: g.columns.centerStart + g.columns.panes.center.length,
    };
    for (const p of PANES) {
      const pane = g.frame.header[p];
      g.mounts.disposeWithin(pane);
      clear(pane);
      // the row of column letters (spreadsheet mode) is part of the pane: its background must
      // cover the scrolled headers under the pinned panes all the way down
      pane.style.height = `${g.frame.lettersHeight + this.height}px`;
      const cols = g.columns.panes[p];
      // one `row` per header row (group levels, column headers, filter row), as the body's rows:
      // each pane has its own, with the same aria-rowindex. Made when a cell needs it, so a pane
      // has no empty rows. They take no room: the cells are placed in the pane.
      const rows: HTMLElement[] = [];
      const rowOf = (level: number) => (rows[level] ??= this.headerRow(pane, level));
      this.renderGroups(rowOf, cols, levels, offsets[p]);
      if (g.frame.lettersHeight) this.renderLetters(pane, cols, offsets[p]);
      cols.forEach((col, i) => {
        rowOf(levels.length - 1).appendChild(this.leafCell(col, offsets[p] + i, levels));
        if (g.opts.filterRow)
          rowOf(levels.length).appendChild(this.filterCell(col, offsets[p] + i, levels));
      });
      // the cells at the end of the header go on over the scrollbar's room (`Frame.fillGutter`)
      if (p === (g.columns.panes.right.length ? 'right' : 'center'))
        for (const cell of pane.querySelectorAll<HTMLElement>(
          '.gn-header-cell, .gn-filter-cell, .gn-sheet-letter',
        ))
          if (parseFloat(cell.style.left) + parseFloat(cell.style.width) > g.columns.widths[p] - 1)
            cell.classList.add('gn-header-end');
    }
  }

  private headerRow(pane: HTMLElement, level: number): HTMLElement {
    const row = el('div', 'gn-header-row', pane);
    row.setAttribute('role', 'row');
    row.setAttribute('aria-rowindex', String(level + 1));
    return row;
  }

  /** A header flag of a column or group, else the one in `defaultColumn`. */
  private flag(def: ColumnDef<T>, key: 'wrapHeaderText' | 'autoHeaderHeight'): boolean {
    return !!(def[key] ?? this.g.opts.defaultColumn?.[key]);
  }

  private anyAutoHeight(): boolean {
    return this.g.columns.displayed.some(
      (c) =>
        (c.isData && this.flag(c.def, 'autoHeaderHeight')) ||
        c.groups.some((grp) => this.flag(grp, 'autoHeaderHeight')),
    );
  }

  /**
   * The header row heights the content asks for: a group level fits its tallest
   * `autoHeaderHeight` group, and the leaf row grows until every such column header fits.
   * Never below `headerHeight`.
   */
  private measure(): number[] {
    const { g } = this;
    const depth = g.columns.headerDepth;
    const next = new Array<number>(depth).fill(g.headerHeight);
    const root = g.frame.header.el;
    const groups = [...root.querySelectorAll<HTMLElement>('.gn-header-group.gn-header-autoheight')];
    const leaves = [...root.querySelectorAll<HTMLElement>('.gn-header-leaf.gn-header-autoheight')];
    const cells = [...groups, ...leaves];
    // write all, then read all: one layout pass
    for (const cell of cells) cell.style.height = 'auto';
    const heights = cells.map((cell) => Math.ceil(cell.offsetHeight));
    for (const cell of cells) cell.style.height = '';
    groups.forEach((cell, i) => {
      const level = Number(cell.dataset.level);
      next[level] = Math.max(next[level], heights[i]);
    });
    leaves.forEach((cell, i) => {
      const col = g.columns.get(cell.dataset.colId!);
      if (!col) return;
      // a column header runs from under its groups to the bottom: the leaf row takes the rest
      const above = sum(next, col.groups.length, depth - 1);
      next[depth - 1] = Math.max(next[depth - 1], heights[groups.length + i] - above);
    });
    return next;
  }

  /** `wrapHeaderText` / `autoHeaderHeight` classes of a header cell. */
  private wrapClasses(cell: HTMLElement, def: ColumnDef<T>): void {
    const auto = this.flag(def, 'autoHeaderHeight');
    if (auto || this.flag(def, 'wrapHeaderText')) cell.classList.add('gn-header-wrap');
    if (auto) cell.classList.add('gn-header-autoheight');
  }

  /** Spreadsheet mode: a row of column letters over the headers; a click selects the column. */
  private renderLetters(pane: HTMLElement, cols: Column<T>[], offset: number): void {
    const { g } = this;
    const h = g.frame.lettersHeight;
    cols.forEach((col, i) => {
      const letter = g.sheetBar.letter(col);
      const cell = el('div', 'gn-sheet-letter', pane);
      // the address is in the name box; the letter row is a visual aid only
      cell.setAttribute('aria-hidden', 'true');
      cell.dataset.c = String(offset + i);
      cell.style.left = `${col.left}px`;
      cell.style.width = `${col.width}px`;
      cell.style.height = `${h}px`;
      cell.textContent = letter;
      if (!letter) return;
      // a click selects the column: the class carries its cursor, the id lets a page style one
      cell.classList.add('gn-select-column');
      cell.dataset.colId = col.colId;
      cell.title = g.text('sheetColumnLetter', { letter });
      cell.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        g.sheetBar.selectColumn(offset + i, e.shiftKey);
        g.grid.focus({ preventScroll: true });
      });
    });
  }

  /** Header groups, merged over neighbouring columns that share the same group. */
  private renderGroups(
    rowOf: (level: number) => HTMLElement,
    cols: Column<T>[],
    levels: number[],
    offset: number,
  ): void {
    let top = 0;
    for (let level = 0; level < levels.length - 1; top += levels[level], level++) {
      let seg: { group: ColumnDef<T>; width: number; cell: HTMLElement } | null = null;
      cols.forEach((col, i) => {
        const ci = offset + i;
        const grp = col.groups[level];
        if (!grp) {
          seg = null;
          return;
        }
        if (seg && seg.group === grp) {
          seg.width += col.width;
          seg.cell.style.width = `${seg.width}px`;
          seg.cell.dataset.c1 = String(ci); // last display column under this group cell
          seg.cell.setAttribute('aria-colspan', String(ci - Number(seg.cell.dataset.c0) + 1));
          return;
        }
        const cell = el('div', 'gn-header-cell gn-header-group', rowOf(level));
        // the header of the columns under it (in this pane): a screen reader names it with
        // the column header when it reads a cell of one of them
        cell.setAttribute('role', 'columnheader');
        cell.setAttribute('aria-colindex', String(ci + 1));
        cell.setAttribute('aria-colspan', '1');
        cell.dataset.c0 = cell.dataset.c1 = String(ci);
        cell.style.left = `${col.left}px`;
        cell.style.width = `${col.width}px`;
        cell.dataset.level = String(level);
        cell.style.top = `${this.g.frame.lettersHeight + top}px`;
        cell.style.height = `${levels[level]}px`;
        el('span', 'gn-header-label', cell).textContent = grp.header ?? '';
        if (grp.headerClass) cell.classList.add(grp.headerClass);
        this.wrapClasses(cell, grp);
        if (this.g.columns.isCollapsible(grp)) this.groupToggle(cell, grp);
        if (this.g.view.groupSortColumn(grp)) cell.classList.add('gn-sortable');
        this.groupCells.set(cell, grp);
        seg = { group: grp, width: col.width, cell };
      });
    }
  }

  /** The expand / collapse button of a collapsible header group. */
  private groupToggle(cell: HTMLElement, grp: ColumnDef<T>): void {
    const { g } = this;
    const id = g.columns.groupIdOf(grp)!;
    const open = !!g.columns.isGroupOpen(id);
    cell.classList.add('gn-header-collapsible');
    const btn = el('span', `gn-header-tool gn-group-expand${open ? ' gn-open' : ''}`, cell);
    btn.dataset.groupId = id;
    btn.setAttribute('role', 'button');
    btn.setAttribute('aria-expanded', String(open));
    const label = g.text(open ? 'columnGroupCollapse' : 'columnGroupExpand', {
      group: grp.header ?? id,
    });
    btn.setAttribute('aria-label', label);
    btn.title = label;
    addIcon(g, btn, 'toggle');
  }

  /** The group header under an event target, with the shown columns under it. */
  groupAt(target: EventTarget | null): { group: ColumnDef<T>; columns: Column<T>[] } | null {
    const cell = (target as Element | null)?.closest?.('.gn-header-group');
    const group = cell && this.groupCells.get(cell);
    if (!group) return null;
    return { group, columns: this.g.columns.displayed.filter((c) => c.groups.includes(group)) };
  }

  private leafCell(col: Column<T>, colIndex: number, levels: number[]): HTMLElement {
    const { g } = this;
    const lo = this.g.frame.lettersHeight;
    const top = sum(levels, 0, col.groups.length);
    const bottom = sum(levels, 0, levels.length);
    const cell = el('div', 'gn-header-cell gn-header-leaf');
    cell.dataset.c = String(colIndex);
    cell.dataset.colId = col.colId;
    cell.setAttribute('role', 'columnheader');
    cell.setAttribute('aria-colindex', String(colIndex + 1));
    cell.style.left = `${col.left}px`;
    cell.style.width = `${col.width}px`;
    cell.style.top = `${lo + top}px`;
    cell.style.height = `${bottom - top}px`;
    if (col.def.headerClass) cell.classList.add(col.def.headerClass);
    if (col.isData) this.wrapClasses(cell, col.def);

    if (col.special === 'rownum' && g.opts.enableRangeSelection) {
      cell.classList.add('gn-select-all');
    }
    if (col.special === 'check') {
      cell.classList.add('gn-header-check');
      if (g.opts.rowSelection === 'multiple')
        cell.appendChild(checkbox(g, false, '', g.text('selectAllRows')));
    } else {
      const label = el('span', 'gn-header-label', cell);
      const own = col.def.headerRenderer;
      const custom = own ? own(col) : namedHeader(g, col);
      if (custom === undefined || custom === null) label.textContent = col.header;
      else appendContent(g, label, custom, cell);
      if (col.def.required) {
        cell.setAttribute('aria-required', 'true');
        addRequiredMark(g, cell);
      }
      const mark = this.sortMark(cell, col);
      if (mark) cell.appendChild(mark);
      if (g.view.isSortable(col)) cell.classList.add('gn-sortable');
      if (col.def.align === 'right' || (col.type === 'number' && !col.def.align)) {
        cell.classList.add('gn-align-right');
      }
      if (g.state.filter[col.colId]) cell.classList.add('gn-filtered');
      if (g.maybe('filterMenu')?.enabled(col)) {
        const btn = el('span', 'gn-header-tool gn-filter-btn', cell);
        btn.setAttribute('role', 'button');
        btn.setAttribute('aria-label', g.text('filterButton'));
        btn.setAttribute('aria-haspopup', 'dialog');
        btn.title = g.text('filterButton');
        addIcon(g, btn, 'filter');
      }
    }
    if (col.def.ai) g.ai.decorateHeader(cell, col);
    if (col.def.resizable !== false && g.protection.allows('allowFormatColumns'))
      el('span', 'gn-resize', cell);
    for (const hook of g.registry.headerHooks) hook(cell, col);
    return cell;
  }

  /** A column's sort mark (and its aria-sort on the cell), or null when it is not sorted. */
  private sortMark(cell: HTMLElement, col: Column<T>): HTMLElement | null {
    const { g } = this;
    const sortIdx = g.state.sort.findIndex((s) => s.colId === col.colId);
    if (sortIdx < 0) {
      cell.removeAttribute('aria-sort');
      return null;
    }
    const s = g.state.sort[sortIdx];
    const ind = el('span', `gn-sort gn-sort-${s.dir}`);
    const own = s.dir === 'desc' && g.opts.icons?.sortDesc;
    addIcon(g, ind, own ? 'sortDesc' : 'sort');
    if (g.state.sort.length > 1) el('sup', 'gn-sort-order', ind).textContent = String(sortIdx + 1);
    cell.setAttribute('aria-sort', s.dir === 'asc' ? 'ascending' : 'descending');
    return ind;
  }

  /**
   * After a sort: swaps the sort marks in the header cells that are there, instead of building
   * the header again. A new cell under the pointer starts without :hover, so its hover colour,
   * filter button and resize line would fade in again: the header would blink on every click.
   * A header that custom code draws (headerRenderer, header hooks) or that sizes itself to its
   * text (autoHeight) may change with the sort: it is built again.
   */
  updateSort(): void {
    const { g } = this;
    const cols = g.columns.displayed;
    if (
      this.anyAutoHeight() ||
      g.registry.headerHooks.length ||
      cols.some((c) => c.def.headerRenderer)
    ) {
      this.render();
      return;
    }
    g.frame.header.el.querySelectorAll<HTMLElement>('.gn-header-leaf').forEach((cell) => {
      const col = g.columns.get(cell.dataset.colId ?? '');
      if (!col) return;
      const old = cell.querySelector(':scope > .gn-sort');
      const mark = this.sortMark(cell, col);
      if (old && mark) old.replaceWith(mark);
      else if (old) old.remove();
      else if (mark) {
        // where draw puts it: after the label and the required star
        const before =
          cell.querySelector(':scope > .gn-required') ??
          cell.querySelector(':scope > .gn-header-label');
        if (before) before.after(mark);
        else cell.appendChild(mark);
      }
    });
  }

  private filterCell(col: Column<T>, colIndex: number, levels: number[]): HTMLElement {
    const fc = el('div', 'gn-filter-cell');
    // a row of its own under the column headers, of grid cells holding the inputs
    fc.setAttribute('role', 'gridcell');
    fc.setAttribute('aria-colindex', String(colIndex + 1));
    fc.style.left = `${col.left}px`;
    fc.style.width = `${col.width}px`;
    fc.style.top = `${this.g.frame.lettersHeight + sum(levels, 0, levels.length)}px`;
    fc.style.height = `${this.g.headerHeight}px`;
    if (col.isData && col.def.filter !== false && this.g.protection.allows('allowFilter'))
      fc.appendChild(this.filterInput(col));
    return fc;
  }

  private filterInput(col: Column<T>): HTMLElement {
    const { g } = this;
    let kind: string = filterKind(col);
    // a multi filter: the filter row edits its first condition part (or its values) and
    // keeps the other parts
    let current: FilterCondition | undefined = g.state.filter[col.colId];
    let write = (cond: FilterCondition | null, fromInput?: boolean) =>
      g.view.setColumnFilter(col.colId, cond, fromInput);
    let as: 'text' | 'number' | 'date' | undefined;
    if (isMultiFilter(col)) {
      const parts = filterPartsOf(col);
      let part = parts.findIndex((p) => p !== 'values');
      if (part < 0) part = parts.indexOf('values');
      const p = parts[part];
      kind = p === 'values' ? 'select' : p;
      if (p !== 'values') as = p;
      current = multiParts(col, current)[part] ?? undefined;
      write = (cond, fromInput) =>
        g.view.setColumnFilter(
          col.colId,
          withPart(col, g.state.filter[col.colId], part, cond),
          fromInput,
        );
    }

    if (kind === 'select') {
      const values = this.choices(col);
      let at = '';
      if (current?.op === 'in' && current.values?.length === 1) {
        const i = values.findIndex((v) => v.value === current.values![0]);
        if (i >= 0) at = String(i);
      }
      const sel = createSelect(g.opts, {
        options: [
          { value: '', label: g.text('filterAll') },
          ...values.map((v, i) => ({ value: String(i), label: v.label })),
        ],
        value: at,
        className: 'gn-filter-input gn-filter-select',
        label: col.header || col.colId,
        container: g.root,
        onChange: (key) => {
          const v = key === '' ? null : values[Number(key)].value;
          write(v === null ? null : { op: 'in', values: [v] });
        },
      });
      return sel.el;
    }

    const agg = col.def.aggregate;
    const byGroups = !!(g.opts.groupAggFiltering && g.opts.groupBy.length && agg);
    /** What was typed: kept for the next draw, read as a filter after a pause. */
    const typed = (text: string) => {
      g.state.filterText[col.colId] = text;
      clearTimeout(this.filterTimer);
      this.filterTimer = window.setTimeout(() => {
        write(parseFilterText(text, col, as), true);
      }, 200);
    };

    if (kind === 'date' && !byGroups) {
      // the typed filters stay (>a, a..b, |); the calendar writes a day or a range of days
      const iso = (d: Date) => toDateInputValue(d);
      const format = (v: Exclude<DateValue, null>) => {
        const [a, b] = Array.isArray(v) ? v : [v, v];
        return iso(a) === iso(b) ? iso(a) : `${iso(a)}..${iso(b)}`;
      };
      const date = g.dateControl({
        mode: 'range',
        value: daysOf(current),
        className: 'gn-filter-input',
        label: col.header || col.colId,
        placeholder: g.text('filterRangePlaceholder'),
        text: {
          value: g.state.filterText[col.colId] ?? '',
          onInput: typed,
          format,
          days: (text) => daysOf(parseFilterText(text, col, as) ?? undefined),
        },
        // a control of the app's that holds no text: the picked days are the filter
        onChange: (v) => {
          g.state.filterText[col.colId] = v ? format(v) : '';
          const [a, b] = Array.isArray(v) ? v : [v, v];
          write(a && b ? { op: 'between', value: iso(a), value2: iso(b) } : null, true);
        },
      });
      return date.el;
    }

    // byGroups: this box filters groups by their aggregate, not rows
    const input = g.inputControl({
      value: g.state.filterText[col.colId] ?? '',
      className: byGroups ? 'gn-filter-input gn-filter-group' : 'gn-filter-input',
      placeholder: g.text(
        byGroups
          ? 'filterGroupPlaceholder'
          : kind === 'number' || kind === 'date'
            ? 'filterRangePlaceholder'
            : 'filterPlaceholder',
      ),
      onInput: typed,
    });
    if (byGroups)
      input.el.title = g.text('filterGroupTitle', {
        aggregate: typeof agg === 'string' ? agg : 'aggregate',
      });
    return input.el;
  }

  /** Values offered by a select filter. */
  private choices(col: Column<T>): Array<{ value: unknown; label: string }> {
    if (col.type === 'select' && !col.dynamicOptions)
      return col.options.map((o) => ({ value: o.value, label: o.label }));
    if (col.dynamicOptions) {
      // row-dependent options or a lookup: the values in the rows, named by their own row
      const named = new Map<unknown, string>();
      for (const n of this.g.rows.allNodes()) {
        const v = col.getValue(n.data);
        if (!isBlank(v) && !named.has(v)) named.set(v, col.labelOf(v, n.data));
      }
      return [...named].map(([value, label]) => ({ value, label }));
    }
    if (col.type === 'boolean') {
      return [
        { value: true, label: this.g.text('yes') },
        { value: false, label: this.g.text('no') },
      ];
    }
    return distinct(this.g.rows.allNodes().map((n) => col.getValue(n.data))).map((v) => ({
      value: v,
      label: col.format(v, { value: v } as CellParams<T>, this.g.opts.locale),
    }));
  }

  /** Highlights headers of selected columns and updates the select-all checkbox. */
  paint(): void {
    const { g } = this;
    const r = g.paintedRange();
    const filtering = g.maybe('filterMenu')?.column?.colId;
    g.frame.header.el.querySelectorAll<HTMLElement>('.gn-sheet-letter').forEach((h) => {
      const ci = Number(h.dataset.c);
      h.classList.toggle('gn-header-active', !!r && ci >= r.startCol && ci <= r.endCol);
    });
    g.frame.header.el.querySelectorAll<HTMLElement>('.gn-header-leaf').forEach((h) => {
      const ci = Number(h.dataset.c);
      h.classList.toggle('gn-header-active', !!r && ci >= r.startCol && ci <= r.endCol);
      h.classList.toggle('gn-filter-open', h.dataset.colId === filtering);
    });
    // a group header is active when the range covers all its columns, partly active when some
    g.frame.header.el.querySelectorAll<HTMLElement>('.gn-header-group').forEach((h) => {
      const c0 = Number(h.dataset.c0);
      const c1 = Number(h.dataset.c1);
      const full = !!r && r.startCol <= c0 && r.endCol >= c1;
      const some = !!r && r.startCol <= c1 && r.endCol >= c0;
      h.classList.toggle('gn-header-active', full);
      h.classList.toggle('gn-header-partial', some && !full);
    });
    const check = g.frame.header.el.querySelector('.gn-header-check .gn-checkbox');
    if (check) {
      const leaves = g.display.leaves;
      const n = leaves.filter((x) => x.selected).length;
      check.classList.toggle('gn-checked', n > 0 && n === leaves.length);
      check.classList.toggle('gn-indeterminate', n > 0 && n < leaves.length);
    }
    g.headerKeys.paint();
  }

  dispose(): void {
    clearTimeout(this.filterTimer);
  }
}

/** The header a module draws for the column's renderer (`contributes.headers`), if any. */
function namedHeader<T>(g: GridCore<T>, col: Column<T>): unknown {
  const name = col.def.renderer;
  return typeof name === 'string' ? g.namedHeaders.get(name)?.(g, col) : undefined;
}

function sum(list: number[], from: number, to: number): number {
  let s = 0;
  for (let i = from; i < to; i++) s += list[i];
  return s;
}

/** What `distinct` sorts its values as. */
type Ordered = string | number | boolean | Date;

function distinct(values: unknown[]): unknown[] {
  const seen = new Set<string>();
  const out: unknown[] = [];
  for (const v of values) {
    if (isBlank(v)) continue;
    const k = v instanceof Date ? `d${v.getTime()}` : `${typeof v}:${String(v)}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(v);
  }
  // cell values order as `<` orders them: numbers, text, dates
  const ordered = out as Ordered[];
  return ordered.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)).slice(0, 500);
}

/** The day or days a date filter names (`=a`, `a..b`), for the calendar to open on. */
function daysOf(cond: FilterCondition | undefined): DateValue {
  if (!cond) return null;
  const a = toDate(cond.value);
  if (cond.op === 'equals' && a) return [a, a];
  const b = toDate(cond.value2);
  return cond.op === 'between' && a && b ? (a <= b ? [a, b] : [b, a]) : null;
}
