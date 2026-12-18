import type {
  PivotConfig,
  ColumnStateItem,
  GridEventName,
  GridState,
  GridStatePart,
  StatePersistOptions,
} from '../types';
import type { Column } from '../model/ColumnModel';
import type { GridCore } from '../core/GridCore';
import { pruneAdvanced } from '../model/filter';

export const ALL_STATE_PARTS: GridStatePart[] = [
  'pivot',
  'columns',
  'columnGroups',
  'sort',
  'filter',
  'quickFilter',
  'advancedFilter',
  'groupBy',
  'expanded',
  'details',
  'selectedRows',
  'focusedCell',
  'scroll',
  'page',
  'pageSize',
  'merges',
];

/** The parts `persistState` keeps unless told otherwise. */
export const DEFAULT_PERSIST_PARTS: GridStatePart[] = [
  'pivot',
  'columns',
  'columnGroups',
  'sort',
  'filter',
  'quickFilter',
  'advancedFilter',
  'groupBy',
  'expanded',
  'details',
  'pageSize',
  'merges',
];

/** Events after which the state may have changed. */
const STATE_EVENTS: GridEventName[] = [
  'columnsChanged',
  'columnResized',
  'columnMoved',
  'columnPinned',
  'columnVisible',
  'columnGroupOpened',
  'sortChanged',
  'filterChanged',
  'groupByChanged',
  'rowToggled',
  'rowDetailToggled',
  'allRowsToggled',
  'selectionChanged',
  'focusChanged',
  'scroll',
  'pageChanged',
  'pivotChanged',
  'mergedCellsChanged',
];

/** Reads and applies the user-visible grid state, and keeps it in storage when asked. */
export class StateService<T> {
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly g: GridCore<T>) {}

  /** Watches state changes: emits `stateChanged` (debounced) and saves to storage. */
  attach(): void {
    const schedule = () => this.schedule();
    for (const name of STATE_EVENTS) this.g.events.on(name as 'scroll', schedule);
  }

  /** Applies `initialState` and what `persistState` saved, before the first render. */
  restoreInitial(): GridState {
    const state = { ...this.g.opts.initialState, ...this.load() };
    if (Object.keys(state).length) this.apply(state, false);
    return state;
  }

  dispose(): void {
    // save a pending change now; no event, the grid is going away
    if (!this.timer) return;
    clearTimeout(this.timer);
    this.timer = null;
    this.save(this.get());
  }

  private schedule(): void {
    if (this.g.destroyed) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), 300);
  }

  private flush(): void {
    this.timer = null;
    const state = this.get();
    this.save(state);
    if (!this.g.destroyed) this.g.events.emit('stateChanged', { state });
  }

  private get persist(): Required<StatePersistOptions> | null {
    const p = this.g.opts.persistState;
    if (!p) return null;
    const opts = typeof p === 'string' ? { key: p } : p;
    const storage =
      opts.storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
    if (!storage) return null;
    return { key: opts.key, parts: opts.parts ?? DEFAULT_PERSIST_PARTS, storage };
  }

  private load(): GridState {
    const p = this.persist;
    if (!p) return {};
    try {
      const raw = p.storage.getItem(p.key);
      const state = raw ? (JSON.parse(raw) as GridState) : {};
      return pick(state, p.parts);
    } catch {
      return {}; // unreadable or blocked storage: start fresh
    }
  }

  private save(state: GridState): void {
    const p = this.persist;
    if (!p) return;
    try {
      p.storage.setItem(p.key, JSON.stringify(pick(state, p.parts)));
    } catch {
      // full or blocked storage: keep working without saving
    }
  }

  // ------------------------------------------------------------ read

  get(parts: GridStatePart[] = ALL_STATE_PARTS): GridState {
    const { g } = this;
    const out: GridState = {};
    const want = new Set(parts);
    if (want.has('pivot'))
      out.pivot = g.pivot.config ? (plainPivot(g.pivot.config) as PivotConfig) : null;
    if (want.has('columns'))
      out.columns = g.columns.all
        .filter((c) => c.isData)
        .map((c) => ({
          colId: c.colId,
          // a column fitColumns grew is saved at the width it asked for
          width: c.def.flex || c.flexLocked ? c.width : c.baseWidth,
          hidden: c.hidden,
          pinned: c.pinned ?? null,
        }));
    if (want.has('columnGroups') && g.columns.hasCollapsibleGroups)
      out.columnGroups = g.columns.openGroups();
    if (want.has('sort')) out.sort = g.view.getSort();
    if (want.has('filter')) out.filter = structuredCopy(g.state.filter);
    if (want.has('quickFilter')) out.quickFilter = g.state.quickFilter;
    if (want.has('advancedFilter')) out.advancedFilter = g.view.getAdvancedFilter();
    if (want.has('groupBy')) out.groupBy = [...g.opts.groupBy];
    if (want.has('expanded'))
      out.expanded = g.server.active ? g.server.expandedIds() : g.viewRows.expandedIds();
    if (want.has('details') && g.details.enabled)
      out.details = g.details.openNodes().map((n) => n.id);
    if (want.has('selectedRows')) out.selectedRows = g.select.selectedNodes().map((n) => n.id);
    if (want.has('focusedCell')) {
      const f = g.select.getFocused();
      out.focusedCell = f ? { rowId: f.rowId, colId: f.colId } : null;
    }
    if (want.has('page')) out.page = g.state.page;
    if (want.has('pageSize')) out.pageSize = g.state.pageSize;
    if (want.has('merges') && (g.sheetSvc.hasMerges || g.opts.spreadsheet))
      out.merges = g.sheetSvc.getMerges();
    if (want.has('scroll')) {
      const s = g.frame.scroller;
      out.scroll = { top: s.scrollTop, left: s.scrollLeft };
    }
    return out;
  }

  // ------------------------------------------------------------ write

  /** Applies the given parts in one render. `render` is false before the grid has drawn. */
  apply(state: GridState, render = true): void {
    const { g } = this;
    g.editing.commitQuietly();
    // pivot mode first: it brings its own columns
    if (state.pivot !== undefined) g.pivot.set(state.pivot as PivotConfig<T> | null, false);
    if (state.pivot) g.pivot.sync();
    if (state.columns) this.applyColumns(state.columns);
    if (state.columnGroups)
      for (const [id, open] of Object.entries(state.columnGroups))
        g.columns.setGroupOpen(id, !!open);
    if (state.sort) g.state.sort = state.sort.filter((s) => g.columns.get(s.colId));
    if (state.filter) {
      g.state.filter = structuredCopy(state.filter);
      g.state.filterText = {};
    }
    if (state.quickFilter !== undefined) g.state.quickFilter = state.quickFilter;
    if (state.advancedFilter !== undefined)
      g.state.advancedFilter = pruneAdvanced(
        state.advancedFilter ? structuredCopy(state.advancedFilter) : null,
      );
    if (state.groupBy) {
      g.opts.groupBy = [...state.groupBy];
      g.viewRows.clearGroupCache();
      if (!state.expanded) g.viewRows.setExpanded(null);
      g.selection.clear();
    }
    if (state.expanded) {
      g.viewRows.setExpanded(new Set(state.expanded));
      g.server.setExpanded(new Set(state.expanded));
    }
    if (state.details) g.details.setOpenIds(state.details);
    if (state.merges) g.sheetSvc.setMerges(state.merges);
    if (
      state.sort ||
      state.filter ||
      state.quickFilter !== undefined ||
      state.advancedFilter !== undefined ||
      state.groupBy
    )
      g.state.page = 0;
    if (state.pageSize) g.state.pageSize = Math.max(1, Math.floor(state.pageSize));
    if (state.page !== undefined) g.state.page = Math.max(0, Math.floor(state.page));
    if (state.selectedRows) {
      const ids = new Set(state.selectedRows);
      for (const n of g.rows.allNodes()) n.selected = ids.has(n.id);
    }
    if (!render) return;
    g.renderer.refresh();
    if (state.focusedCell !== undefined) {
      const f = state.focusedCell;
      const node = f ? g.pipeline.rows.find((n) => n.id === f.rowId) : undefined;
      const row = node ? g.view.reveal(node) : -1;
      const col = f ? g.columns.displayed.findIndex((c) => c.colId === f.colId) : -1;
      if (row >= 0 && col >= 0) g.select.setFocus({ rowIndex: row, colIndex: col }, false);
      else if (!f) g.select.setRange(null);
    }
    if (state.scroll) {
      g.frame.scroller.scrollTop = state.scroll.top;
      g.frame.scroller.scrollLeft = state.scroll.left;
      g.renderer.schedule();
    }
    this.schedule();
  }

  /** After the first render: the parts that need rows on screen (focus, scroll). */
  applyAfterRender(state: GridState): void {
    if (state.focusedCell === undefined && !state.scroll) return;
    this.apply({ focusedCell: state.focusedCell, scroll: state.scroll });
  }

  private applyColumns(items: ColumnStateItem[]): void {
    const { columns } = this.g;
    const listed: Column<T>[] = [];
    for (const item of items) {
      const col = columns.get(item.colId);
      if (!col || !col.isData || listed.includes(col)) continue;
      listed.push(col);
      if (item.width !== undefined) {
        col.width = Math.max(col.minWidth, Math.min(col.maxWidth, item.width));
        col.baseWidth = col.width;
        if (col.def.flex) col.flexLocked = true; // a saved flex width stays as saved
      }
      if (item.hidden !== undefined) col.hidden = item.hidden;
      if (item.pinned !== undefined) col.pinned = item.pinned ?? undefined;
    }
    // special columns first, then the saved order, then columns the state does not know;
    // the row actions column stays last
    const special = columns.all.filter((c) => !c.isData && c.special !== 'actions');
    const rest = columns.all.filter((c) => c.isData && !listed.includes(c));
    const actions = columns.all.filter((c) => c.special === 'actions');
    columns.all = [...special, ...listed, ...rest, ...actions];
    columns.refresh();
  }
}

/**
 * A pivot config as JSON: functions (`filter`, custom aggregates, `calculate` functions)
 * cannot be kept. A `calculate` expression string is.
 */
function plainPivot<T>(config: PivotConfig<T>): PivotConfig<T> {
  return {
    rows: [...config.rows],
    columns: [...(config.columns ?? [])],
    values: config.values
      .map((v) => (typeof v === 'string' ? v : { ...v }))
      .filter(
        (v) =>
          typeof v === 'string' ||
          (typeof v.aggregate !== 'function' && typeof v.calculate !== 'function'),
      ),
    ...(config.rowTotals === false ? { rowTotals: false } : {}),
    ...(config.grandTotals === false ? { grandTotals: false } : {}),
  };
}

function pick(state: GridState, parts: GridStatePart[]): GridState {
  const out: GridState = {};
  for (const p of parts) if (state[p] !== undefined) (out as Record<string, unknown>)[p] = state[p];
  return out;
}

/** A deep copy of plain JSON-like data (filters may hold dates). */
function structuredCopy<V>(value: V): V {
  return typeof structuredClone === 'function'
    ? structuredClone(value)
    : (JSON.parse(JSON.stringify(value)) as V);
}
