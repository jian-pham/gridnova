import type {
  AdvancedFilter,
  ColumnDef,
  FilterCondition,
  FilterModel,
  RowNode,
  SortItem,
} from '../types';
import type { Column } from '../model/ColumnModel';
import type { GridCore } from '../core/GridCore';
import type { PipelineInput, PipelineResult } from '../model/rowPipeline/types';
import { adjustAggregate, avgCounts, computeAggregates } from '../model/aggregate';
import { grandTotalNode } from '../model/rowPipeline/groups';
import { isSame } from '../utils/value';
import { plainValue } from '../utils/richText';
import { pruneAdvanced } from '../model/filter';

type FilterAsk = {
  filter: FilterModel;
  quickFilter: string;
  advancedFilter: AdvancedFilter | null;
};

/** A deep copy of a filter model (values may be dates). */
function copy<V>(value: V): V {
  return structuredClone(value);
}

/** Aggregate column values of some rows, read before an edit. */
export interface AggregateSnapshot<T> {
  cols: Column<T>[];
  before: Map<RowNode<T>, unknown[]>;
}

/** What is shown: sort, filters, grouping, tree expansion, totals. */
export class ViewService<T> {
  /** Lower-cased row text for the quick filter, built once per row and reused while typing. */
  private quickText = new WeakMap<RowNode<T>, string>();
  private quickKey = '';
  /** Rows hidden by `hideRows`, by id. */
  readonly hiddenRows = new Set<string>();
  private hiddenVersion = 0;
  private quickCols: Column<T>[] | null = null;
  private quickLocale: string | undefined;
  /** Lookups for incremental totals, rebuilt lazily for each new `g.display`. */
  private index: {
    display: PipelineResult<T>;
    leaves: Set<RowNode<T>>;
    groups: Map<RowNode<T>, RowNode<T>[]>;
  } | null = null;

  constructor(private readonly g: GridCore<T>) {}

  /** Runs the row pipeline (filter → sort → group → flatten) into `g.display`. */
  compute(): void {
    const { g } = this;
    if (g.server.active) {
      g.server.sync();
      g.pipeline = {
        rows: g.server.rows,
        rowNumbers: g.server.rowNumbers,
        leaves: g.server.leaves,
        totals: g.server.totals,
      };
      const grand = g.opts.grandTotalRow;
      if (grand === 'top' || grand === 'bottom') {
        // the server's totals, as the footer shows them
        const node = grandTotalNode(this.serverGrand, g.server.leaves, g.server.totals, (l) =>
          this.totalLabel(l),
        );
        node.group!.leafCount = -1;
        this.serverGrand = node;
        const rows = grand === 'top' ? [node, ...g.server.rows] : [...g.server.rows, node];
        const rowNumbers =
          grand === 'top' ? [0, ...g.server.rowNumbers] : [...g.server.rowNumbers, 0];
        g.pipeline = { ...g.pipeline, rows, rowNumbers };
      }
      this.slice();
      return;
    }
    g.pivot.sync();
    g.pipeline = g.viewRows.compute(this.pipelineInput());
    // rows open by default (or restored open) whose lazy children are not there yet
    g.treeLoader.loadOpen(g.pipeline.rows);
    this.slice();
  }

  /** What the row pipeline needs; `withHidden` leaves the `hideRows` rows in (exports). */
  pipelineInput(withHidden = false): PipelineInput<T> {
    const { g } = this;
    return {
      columns: g.columns,
      sort: g.state.sort,
      filter: g.state.filter,
      quickFilter: g.state.quickFilter,
      advancedFilter: g.state.advancedFilter,
      groupBy: g.opts.groupBy,
      groupDefaultExpanded: g.opts.groupDefaultExpanded,
      groupAggFiltering: g.opts.groupAggFiltering,
      groupFilter: g.opts.groupFilter,
      hideDeleted: g.opts.hideDeletedRows,
      groupTotalRow: g.opts.groupTotalRow,
      grandTotalRow: g.opts.grandTotalRow,
      totalLabel: (l) => this.totalLabel(l),
      standIn: g.treeLoader.active ? (n) => g.treeLoader.standIn(n) : undefined,
      aggregates: g.registry.aggregates,
      textOf: (col, node) => this.textOf(col, node),
      quickTextOf: (node, cols) => this.quickTextOf(node, cols),
      hidden: withHidden ? undefined : this.hiddenRows,
      hiddenVersion: this.hiddenVersion,
      totalsCacheSize: g.opts.totalsCacheSize,
    };
  }

  // ------------------------------------------------------------ hidden rows

  /**
   * Hides (`hide`) or shows rows by id without filtering them. Unknown ids are skipped.
   * `ids` undefined with `hide` false shows every hidden row. Returns whether anything changed.
   */
  setRowsHidden(ids: Array<string | number> | undefined, hide: boolean): boolean {
    const { g } = this;
    const set = this.hiddenRows;
    let changed = false;
    if (ids === undefined) {
      if (hide || !set.size) return false;
      set.clear();
      changed = true;
    } else {
      for (const raw of ids) {
        const id = String(raw);
        if (hide) {
          if (set.has(id) || !g.rows.get(id)) continue;
          set.add(id);
          changed = true;
        } else if (set.delete(id)) changed = true;
      }
    }
    if (!changed) return false;
    this.hiddenVersion++;
    g.editing.commitQuietly();
    g.renderer.refresh();
    g.events.emit('hiddenRowsChanged', { rowIds: [...set] });
    return true;
  }

  /** Forgets hidden ids of rows that are gone (after `setRowData`). */
  pruneHiddenRows(): void {
    const { g } = this;
    let changed = false;
    for (const id of this.hiddenRows) {
      if (g.rows.get(id)) continue;
      this.hiddenRows.delete(id);
      changed = true;
    }
    if (changed) this.hiddenVersion++;
  }

  private serverGrand: RowNode<T> | undefined;

  /** "Total North" under a group, "Total" for every row. */
  totalLabel(groupLabel: string | null): string {
    return groupLabel === null
      ? this.g.text('grandTotal')
      : this.g.text('groupTotal', { group: groupLabel });
  }

  // ------------------------------------------------------------ pages

  get paged(): boolean {
    return !!this.g.opts.pagination;
  }

  pageCount(): number {
    const { g } = this;
    return this.paged ? Math.max(1, Math.ceil(g.pipeline.rows.length / g.state.pageSize)) : 1;
  }

  /** Cuts the current page out of `g.pipeline` into `g.display`. */
  private slice(): void {
    const { g } = this;
    const full = g.pipeline;
    if (!this.paged) g.display = full;
    else {
      const size = g.state.pageSize;
      g.state.page = Math.max(0, Math.min(this.pageCount() - 1, g.state.page));
      const from = g.state.page * size;
      g.display = {
        ...full,
        rows: full.rows.slice(from, from + size),
        rowNumbers: full.rowNumbers.slice(from, from + size),
      };
    }
    g.selection.clamp(g.display.rows.length, g.columns.displayed.length);
    this.emitPage();
  }

  private lastPage = '';

  private emitPage(): void {
    const { g } = this;
    if (!this.paged) {
      this.lastPage = '';
      return;
    }
    const info = {
      page: g.state.page,
      pageSize: g.state.pageSize,
      pageCount: this.pageCount(),
      rowCount: g.pipeline.rows.length,
    };
    const key = JSON.stringify(info);
    if (key === this.lastPage) return;
    const first = !this.lastPage;
    this.lastPage = key;
    if (!first || g.started) g.events.emit('pageChanged', info);
  }

  /** Shows another page. Clears the cell selection, and scrolls to the top. */
  setPage(page: number): void {
    const { g } = this;
    if (!this.paged) return;
    const p = Math.max(0, Math.min(this.pageCount() - 1, Math.floor(page)));
    if (p === g.state.page || !Number.isFinite(p)) return g.pager.render();
    this.showPage(p);
  }

  setPageSize(size: number): void {
    const { g } = this;
    const n = Math.max(1, Math.floor(size));
    if (!Number.isFinite(n) || n === g.state.pageSize) return;
    const firstRow = g.state.page * g.state.pageSize;
    g.state.pageSize = n;
    this.showPage(Math.floor(firstRow / n)); // keep the first row of the page in view
  }

  private showPage(page: number): void {
    const { g } = this;
    g.editing.commitQuietly();
    g.state.page = page;
    g.selection.clear();
    this.slice();
    g.frame.scroller.scrollTop = 0;
    g.renderer.redraw();
  }

  /**
   * Position of a row on screen, switching to its page when it is on another one.
   * -1 when the row is not displayed (filtered out or in a closed group).
   */
  reveal(node: RowNode<T>): number {
    const { g } = this;
    const at = g.pipeline.rows.indexOf(node);
    if (at < 0 || !this.paged) return at;
    const page = Math.floor(at / g.state.pageSize);
    if (page !== g.state.page) this.showPage(page);
    return at - page * g.state.pageSize;
  }

  /** Cell text as the user reads it, for filters and quick filter. */
  textOf(col: Column<T>, node: RowNode<T>): string {
    if (node.group) return '';
    const v = col.getValue(node.data);
    if (col.def.formatter)
      return col.format(v, this.g.cellParams(node, col, -1), this.g.opts.locale);
    if (v === null || v === undefined) return '';
    if (col.labelled) return col.labelOf(v, node.data);
    return String(plainValue(v));
  }

  /** All searchable text of a row, lower-cased. Cached until the row or the columns change. */
  quickTextOf(node: RowNode<T>, cols: Column<T>[]): string {
    // one filter pass passes the same column list for every row: check the key once per list
    if (cols !== this.quickCols || this.g.opts.locale !== this.quickLocale) {
      this.quickCols = cols;
      this.quickLocale = this.g.opts.locale;
      const key = `${this.g.opts.locale ?? ''}|${cols.map((c) => c.colId).join(',')}`;
      if (key !== this.quickKey) {
        this.quickKey = key;
        this.quickText = new WeakMap();
        this.g.rows.touch(); // text changed, so earlier filter results are stale
      }
    }
    let text = this.quickText.get(node);
    if (text === undefined) {
      text = cols
        .map((c) => this.textOf(c, node))
        .join('\u0001')
        .toLowerCase();
      this.quickText.set(node, text);
    }
    return text;
  }

  /**
   * Drops cached row text: for these rows, or for all rows when none are given.
   * Call it whenever row values change outside `setValue` / `updateRow`.
   */
  forgetText(nodes?: Iterable<RowNode<T>>): void {
    // row text changed: the row model must not narrow from earlier filter results
    this.g.rows.touch();
    if (!nodes) {
      this.quickText = new WeakMap();
      return;
    }
    for (const n of nodes) this.quickText.delete(n);
  }

  /**
   * True when new values in these top-level fields cannot move, hide or regroup a row: every
   * sort, column filter and grouping reads a plain field (no getter, formula, formatter,
   * comparator or row-dependent options) outside them, and nothing reads the whole row
   * (quick filter, advanced filter, tree data, pivot, formulas over cells, group filters).
   * Then values pushed from outside need no pass of the row pipeline: totals are moved by
   * the difference and the rows drawn again where they are.
   */
  keepsRows(fields: Set<string>): boolean {
    const { g } = this;
    const st = g.state;
    if (
      g.server.active ||
      g.pivot.active ||
      g.rows.isTree ||
      g.columns.formulas.usesCells ||
      st.quickFilter.trim() ||
      st.advancedFilter ||
      g.opts.groupFilter ||
      g.opts.groupAggFiltering
    )
      return false;
    const plain = (colId: string) => {
      const col = g.columns.get(colId);
      const d = col?.def;
      return (
        !!d &&
        !!d.field &&
        !d.field.includes('.') &&
        !fields.has(d.field) &&
        d.formula === undefined &&
        !d.formulas &&
        !d.valueGetter &&
        !d.formatter &&
        !d.comparator &&
        !col.dynamicOptions
      );
    };
    return (
      st.sort.every((s) => plain(s.colId)) &&
      Object.keys(st.filter).every(plain) &&
      g.opts.groupBy.every(plain)
    );
  }

  // ------------------------------------------------------------ totals

  private aggregateColumns(): Column<T>[] {
    return this.g.columns.all.filter((c) => c.def.aggregate);
  }

  /** Reads the aggregate columns of rows that are about to change. */
  snapshotAggregates(nodes: Iterable<RowNode<T>>): AggregateSnapshot<T> | null {
    const cols = this.aggregateColumns();
    if (!cols.length) return null;
    const before = new Map<RowNode<T>, unknown[]>();
    for (const n of nodes) {
      if (!before.has(n))
        before.set(
          n,
          cols.map((c) => c.getValue(n.data)),
        );
    }
    return { cols, before };
  }

  /**
   * After an edit: moves footer and group totals by the difference instead of reading
   * every row again. Falls back to `recalcAggregates` when a total cannot be adjusted.
   */
  updateAggregates(snap: AggregateSnapshot<T> | null): void {
    if (!snap) return;
    const { g } = this;
    const index = this.lookups();
    for (const [node, before] of snap.before) {
      if (node.state === 'deleted' || !index.leaves.has(node)) continue;
      const records = [
        g.display.totals,
        ...(index.groups.get(node) ?? []).map((x) => x.group!.aggregates),
      ];
      for (let i = 0; i < snap.cols.length; i++) {
        const col = snap.cols[i];
        const after = col.getValue(node.data);
        if (isSame(before[i], after)) continue;
        for (const rec of records) {
          const count = avgCounts.get(rec)?.[col.colId];
          const r = adjustAggregate(
            col.def.aggregate,
            g.registry.aggregates,
            rec[col.colId],
            before[i],
            after,
            count,
          );
          if (!r.ok) return this.recalcAggregates();
          rec[col.colId] = r.value;
        }
      }
    }
  }

  /**
   * Tree parent totals after an edit, moved by the difference along the edited rows'
   * ancestors instead of working the whole tree out again (seconds at a million rows).
   * Returns the parents it changed, or null when only a full pass is right: a sort or
   * filter may move rows, a parent itself was edited, or a total cannot be adjusted.
   */
  updateParentTotals(snap: AggregateSnapshot<T> | null): RowNode<T>[] | null {
    const { g } = this;
    if (!snap) return [];
    const st = g.state;
    if (
      st.sort.length ||
      Object.keys(st.filter).length ||
      st.quickFilter.trim() ||
      st.advancedFilter ||
      g.opts.hideDeletedRows ||
      // rows hidden by `hideRows` and total rows are worked out by the pipeline
      this.hiddenRows.size ||
      g.opts.grandTotalRow === 'top' ||
      g.opts.grandTotalRow === 'bottom'
    )
      return null;
    const touched = new Set<RowNode<T>>();
    for (const [node, before] of snap.before) {
      if (node.state === 'deleted' || node.children?.length) return null;
      const parents: RowNode<T>[] = [];
      for (let p = node.parent; p; p = p.parent) {
        if (!p.aggregates) return null;
        parents.push(p);
      }
      const records = [g.display.totals, ...parents.map((p) => p.aggregates!)];
      for (let i = 0; i < snap.cols.length; i++) {
        const col = snap.cols[i];
        const after = col.getValue(node.data);
        if (isSame(before[i], after)) continue;
        for (const rec of records) {
          const count = avgCounts.get(rec)?.[col.colId];
          const res = adjustAggregate(
            col.def.aggregate,
            g.registry.aggregates,
            rec[col.colId],
            before[i],
            after,
            count,
          );
          if (!res.ok) return null;
          rec[col.colId] = res.value;
        }
        for (const p of parents) touched.add(p);
      }
    }
    return [...touched];
  }

  private lookups(): NonNullable<ViewService<T>['index']> {
    const display = this.g.pipeline;
    if (this.index?.display === display) return this.index;
    const groups = new Map<RowNode<T>, RowNode<T>[]>();
    for (const row of display.rows) {
      // total rows share their group's numbers: counting them would move them twice
      if (!row.group || row.total) continue;
      for (const leaf of row.group.leaves) {
        const list = groups.get(leaf);
        if (list) list.push(row);
        else groups.set(leaf, [row]);
      }
    }
    return (this.index = { display, leaves: new Set(display.leaves), groups });
  }

  /** Updates footer and group totals after edits, without re-sorting. */
  recalcAggregates(): void {
    const { g } = this;
    const aggCols = g.columns.all.filter((c) => c.def.aggregate);
    if (!aggCols.length) return;
    const totals = (nodes: RowNode<T>[], out: Record<string, unknown>): number =>
      computeAggregates(aggCols, nodes, g.registry.aggregates, out);
    totals(g.display.leaves, g.display.totals);
    for (const node of g.pipeline.rows) {
      if (node.group && !node.total)
        node.group.leafCount = totals(node.group.leaves, node.group.aggregates);
    }
  }

  // ------------------------------------------------------------ sort

  isSortable(col: Column<T>): boolean {
    // a protected sheet sorts from the header only with `allowSort`
    return col.isData && col.def.sortable !== false && this.g.protection.allows('allowSort');
  }

  /**
   * The column a group header sorts by: the first shown column under it that can sort. None
   * when the group has `sortable: false`.
   */
  groupSortColumn(group: ColumnDef<T>): Column<T> | undefined {
    if (group.sortable === false) return undefined;
    return this.g.columns.displayed.find((c) => c.groups.includes(group) && this.isSortable(c));
  }

  /** Header click: none → asc → desc → none. `multi` keeps other sorted columns. */
  cycleSort(colId: string, multi: boolean): void {
    const sort = this.g.state.sort;
    const cur = sort.find((s) => s.colId === colId);
    const next: SortItem['dir'] | null = !cur ? 'asc' : cur.dir === 'asc' ? 'desc' : null;
    let out = multi ? sort.filter((s) => s.colId !== colId) : [];
    if (next) {
      if (multi && cur) out = sort.map((s) => (s.colId === colId ? { colId, dir: next } : s));
      else out.push({ colId, dir: next });
    }
    this.setSort(out);
  }

  setSort(sort: SortItem[]): void {
    const ask = { sort: sort.map((s) => ({ ...s })) };
    if (!this.g.events.ask('beforeSort', ask)) return;
    this.g.state.sort = ask.sort.filter((s) => this.g.columns.get(s.colId));
    this.g.state.page = 0;
    this.g.renderer.resort();
    this.g.events.emit('sortChanged', { sort: this.getSort() });
  }

  getSort(): SortItem[] {
    return this.g.state.sort.map((s) => ({ ...s }));
  }

  // ------------------------------------------------------------ filter

  setFilter(filter: FilterModel): void {
    const ask = this.askFilter({ ...filter }, this.g.state.quickFilter);
    if (!ask) return;
    this.keep(ask);
    this.g.state.filterText = {};
    this.g.state.page = 0;
    this.g.renderer.refresh();
    this.emitFilter();
  }

  getFilter(): FilterModel {
    return { ...this.g.state.filter };
  }

  /** Sets or clears (`null`) one column's filter. `fromInput` keeps the filter row as typed. */
  setColumnFilter(colId: string, cond: FilterCondition | null, fromInput = false): void {
    const { g } = this;
    const next = { ...g.state.filter };
    if (cond) next[colId] = cond;
    else delete next[colId];
    const ask = this.askFilter(next, g.state.quickFilter);
    if (!ask) return;
    this.keep(ask);
    g.state.page = 0;
    if (!fromInput) delete g.state.filterText[colId];
    g.editing.commitQuietly();
    g.body.snapshot(); // animateRows
    this.compute();
    if (fromInput) g.renderer.redrawBody();
    else g.renderer.redraw();
    this.emitFilter();
  }

  setQuickFilter(text: string): void {
    const ask = this.askFilter({ ...this.g.state.filter }, text);
    if (!ask) return;
    this.keep(ask);
    this.g.state.page = 0;
    this.g.renderer.refresh();
    this.emitFilter();
  }

  /** Sets or clears (`null`) the cross-column filter. Groups left empty are dropped. */
  setAdvancedFilter(model: AdvancedFilter | null): void {
    const { g } = this;
    const next = pruneAdvanced(model ? copy(model) : null);
    const ask = this.askFilter({ ...g.state.filter }, g.state.quickFilter, next);
    if (!ask) return;
    this.keep(ask);
    g.state.page = 0;
    g.editing.commitQuietly();
    g.renderer.refresh();
    this.emitFilter();
  }

  getAdvancedFilter(): AdvancedFilter | null {
    const f = this.g.state.advancedFilter;
    return f ? copy(f) : null;
  }

  /** Lets `beforeFilter` handlers change or cancel a filter. Null when cancelled. */
  private askFilter(
    filter: FilterModel,
    quickFilter: string,
    advancedFilter = this.getAdvancedFilter(),
  ): FilterAsk | null {
    const ask: FilterAsk = { filter, quickFilter, advancedFilter };
    return this.g.events.ask('beforeFilter', ask) ? ask : null;
  }

  /** Stores what `beforeFilter` handlers let through. */
  private keep(ask: FilterAsk): void {
    const { state } = this.g;
    state.filter = ask.filter;
    state.quickFilter = ask.quickFilter;
    // a handler may have put an empty group back
    state.advancedFilter = pruneAdvanced(ask.advancedFilter);
  }

  private emitFilter(): void {
    this.g.events.emit('filterChanged', {
      filter: this.getFilter(),
      quickFilter: this.g.state.quickFilter,
      advancedFilter: this.getAdvancedFilter(),
    });
  }

  // ------------------------------------------------------------ groups and tree

  setGroupBy(groupBy: string[]): void {
    this.g.opts.groupBy = groupBy;
    this.g.viewRows.setExpanded(null);
    this.g.server.setExpanded(null);
    this.g.state.page = 0;
    this.g.selection.clear();
    this.g.renderer.refresh();
    this.g.events.emit('groupByChanged', { groupBy: [...groupBy] });
  }

  toggleNode(node: RowNode<T> | string, expanded?: boolean): void {
    const { g } = this;
    const n = typeof node === 'string' ? (g.viewRows.get(node) ?? g.server.group(node)) : node;
    if (!n || !g.canOpen(n)) return;
    n.expanded = expanded ?? !n.expanded;
    if (n.expanded && g.treeLoader.needsLoad(n)) g.treeLoader.load(n);
    const focus = g.selection.focus;
    const focusNode = focus ? g.display.rows[focus.rowIndex] : undefined;
    g.renderer.refresh();
    // keep focus on the same row after rows above it open or close
    if (focusNode && g.selection.focus) {
      const at = this.reveal(focusNode);
      if (at >= 0) g.selection.set({ rowIndex: at, colIndex: g.selection.focus.colIndex });
      g.renderer.paint();
    }
    g.events.emit('rowToggled', { node: n, expanded: n.expanded });
  }

  setAllExpanded(expanded: boolean): void {
    const { g } = this;
    const rows = g.viewRows;
    rows.setExpanded(null);
    if (g.server.active) g.server.setAllExpanded(expanded);
    if (g.opts.groupBy.length) {
      g.opts.groupDefaultExpanded = expanded;
      rows.clearGroupCache(); // groups take the new default
    }
    const lazy = g.treeLoader;
    lazy.allOpen = expanded && lazy.active;
    for (const n of rows.allNodes()) {
      if (n.children?.length) n.expanded = expanded;
      // lazy rows whose children are not there yet: open them, the next pass loads them
      else if (lazy.active && n.childrenState !== 'loaded' && g.canOpen(n)) n.expanded = expanded;
    }
    g.renderer.refresh();
    g.events.emit('allRowsToggled', { expanded });
  }
}
