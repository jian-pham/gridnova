/* eslint-disable @typescript-eslint/no-explicit-any */
import type {
  AdvancedFilter,
  ColumnDef,
  FilterModel,
  PivotConfig,
  PivotResult,
  RowNode,
  ServerPivot,
  SortItem,
} from '../types';
import type { GridCore } from '../core/GridCore';
import { ColumnModel, type Column } from '../model/ColumnModel';
import { RowModel } from '../model/RowModel';
import { PIVOT_ID, buildPivot, type PivotText } from '../model/pivot';
import { DEFAULT_LOCALE_TEXT, type LocaleText } from '../core/locale';

/** What the grid showed before pivot mode, put back when it ends. */
interface Saved<T> {
  columns: ColumnDef<T>[];
  groupBy: string[];
  sort: SortItem[];
  filter: FilterModel;
  advancedFilter: AdvancedFilter | null;
  footer: boolean | undefined;
  expanded: string[];
}

/** Events after which the source rows changed: the pivot is worked out again. */
const DATA_EVENTS = [
  'cellValueChanged',
  'cellValuesChanged',
  'rowsAdded',
  'rowsDeleted',
  'rowsRestored',
  'rowsMoved',
  'changesReverted',
  'imported',
  'rowDataChanged',
] as const;

/**
 * Pivot mode (`grid.setPivot`): the grid shows a pivot of its rows instead of the rows. The
 * rows stay as they are (edits, changes, `getRowData`); the pivot lives in its own row
 * model, with generated columns, and is worked out again when the rows change.
 */
export class PivotService<T> {
  config: PivotConfig<T> | null = null;
  /** Rows of the pivot, shown instead of the grid's rows. */
  readonly model = new RowModel<any>();
  private saved: Saved<T> | null = null;
  private source: ColumnModel<T> | null = null;
  /** `g.rows.dataVersion` the pivot was built from. */
  private version = -1;
  private columnsKey = '';
  private refreshQueued = false;

  constructor(private readonly g: GridCore<T>) {
    this.model.configure((r: any) => r[PIVOT_ID], false);
    const changed = () => this.queueRefresh();
    for (const name of DATA_EVENTS) g.events.on(name, changed);
  }

  /** The grid's own sort, filters and grouping, kept aside while the pivot shows. */
  get savedView(): Pick<Saved<T>, 'sort' | 'filter' | 'advancedFilter' | 'groupBy'> | null {
    return this.saved;
  }

  get active(): boolean {
    return !!this.config;
  }

  /** The grid's own columns: the live ones, or the ones put aside in pivot mode. */
  sourceDefs(): ColumnDef<T>[] {
    return this.saved?.columns ?? this.g.opts.columns;
  }

  /**
   * The grid's own columns. In pivot mode the column model holds the generated columns, so
   * these are rebuilt aside from the saved definitions (for the pivot and the data API).
   */
  sourceColumns(): ColumnModel<T> {
    const { g } = this;
    if (!this.saved) return g.columns;
    if (!this.source) {
      const source = (this.source = new ColumnModel<T>());
      for (const [k, f] of g.columns.formulas.functions) source.formulas.functions.set(k, f);
      source.setColumns(this.saved.columns, g.opts.defaultColumn, [], g.registry.presets);
    }
    return this.source;
  }

  /** Works out a pivot of the grid's rows without showing it. */
  compute(config: PivotConfig<T>): PivotResult {
    const { g } = this;
    const source = this.sourceColumns();
    const resolve = (name: string): Column<T> | undefined =>
      source.get(name) ?? source.all.find((c) => c.isData && c.field === name);
    const rows = g.rows
      .allNodes()
      .filter((n) => n.state !== 'deleted' && !n.group)
      .map((n) => n.data);
    return buildPivot(rows, config, resolve, g.registry.aggregates, this.text(), g.opts.locale);
  }

  private text(): PivotText {
    const { g } = this;
    return {
      value: (aggregate, column) => g.text('pivotValue', { aggregate, column }),
      total: g.text('total'),
      blank: g.text('blank'),
      aggregate: (name) => {
        const key = `agg${name.charAt(0).toUpperCase()}${name.slice(1)}`;
        return key in DEFAULT_LOCALE_TEXT
          ? g.text(key as keyof LocaleText)
          : name.charAt(0).toUpperCase() + name.slice(1);
      },
    };
  }

  /** Turns pivot mode on with `config`, or off with null. */
  set(config: PivotConfig<T> | null, render = true): void {
    const { g } = this;
    if (!config && !this.config) return;
    g.editing.commitQuietly();
    this.source = null;
    if (config && !this.saved) {
      this.saved = {
        columns: g.opts.columns,
        groupBy: g.opts.groupBy,
        sort: g.state.sort,
        filter: g.state.filter,
        advancedFilter: g.state.advancedFilter,
        footer: g.opts.footer,
        expanded: g.rows.expandedIds(),
      };
    }
    this.config = config;
    g.state.sort = [];
    g.state.filter = {};
    // its conditions name the source columns, which pivot mode replaces
    g.state.advancedFilter = null;
    g.state.filterText = {};
    g.state.page = 0;
    g.selection.clear();
    // row text depends on the columns shown (before sync, which records the data version)
    g.view.forgetText();
    if (config) {
      this.model.setExpanded(null);
      this.model.clearGroupCache();
      this.version = -1;
      this.columnsKey = '';
      if (g.server.active) {
        // the server works the pivot out; its column keys come with the first answer
        this.serverKeys = [];
        this.applyServerColumns();
      } else this.sync();
    } else {
      const s = this.saved!;
      this.saved = null;
      g.opts.columns = s.columns;
      g.opts.groupBy = s.groupBy;
      g.opts.footer = s.footer;
      g.state.sort = s.sort;
      g.state.filter = s.filter;
      g.state.advancedFilter = s.advancedFilter;
      g.cols.setup();
      g.rows.setExpanded(new Set(s.expanded));
      this.model.setData([]);
    }
    if (!render) return;
    g.renderer.refresh();
    g.events.emit('pivotChanged', { pivot: config ? { ...config } : null });
  }

  /** Builds the pivot again when the rows changed since. Runs before every pipeline pass. */
  sync(): void {
    const { g } = this;
    const config = this.config;
    if (!config || g.server.active || this.version === g.rows.dataVersion) return;
    const result = this.compute(config);
    // new values in a `columns` field bring new columns; keep the old ones otherwise
    const key = JSON.stringify(leafIds(result.columns));
    if (key !== this.columnsKey) {
      this.columnsKey = key;
      g.opts.columns = result.columns as ColumnDef<any>[];
      g.opts.groupBy = result.groupBy;
      g.opts.footer = config.grandTotals !== false;
      g.cols.setup();
      const ids = new Set(g.columns.all.map((c) => c.colId));
      g.state.sort = g.state.sort.filter((s) => ids.has(s.colId));
    }
    this.model.setData(result.rows);
    g.view.forgetText();
    // read last: setting up columns and forgetting text bump the version themselves, and
    // reading it first made every redraw, sort or expand build the whole pivot again
    this.version = g.rows.dataVersion;
  }

  // ------------------------------------------------------------ with a data source

  private serverKeys: unknown[][] = [];

  /** The pivot as sent to a data source, or undefined when off. */
  serverParams(): ServerPivot | undefined {
    const c = this.config;
    if (!c) return undefined;
    const source = this.sourceColumns();
    return {
      rows: [...c.rows],
      columns: [...(c.columns ?? [])],
      values: c.values.map((v) => {
        const spec = typeof v === 'string' ? { field: v } : v;
        const type = (source.get(spec.field) ?? source.all.find((x) => x.field === spec.field))
          ?.type;
        const agg = spec.aggregate ?? (type === 'number' ? 'sum' : 'count');
        return { field: spec.field, aggregate: typeof agg === 'string' ? agg : 'sum' };
      }),
      rowTotals: c.rowTotals !== false && !!c.columns?.length,
    };
  }

  /** Column keys from a data source's answer: new ones bring new columns. */
  receiveKeys(keys: unknown[][]): void {
    if (!this.config || JSON.stringify(keys) === JSON.stringify(this.serverKeys)) return;
    this.serverKeys = keys;
    this.applyServerColumns();
    queueMicrotask(() => !this.g.destroyed && this.g.renderer.redraw());
  }

  /** A leaf row of a server pivot: its id comes from its row field values, not getRowId. */
  serverNode(data: any, level: number): RowNode<T> {
    const id = `__pivot:${JSON.stringify(this.config!.rows.map((r) => data[r]))}`;
    return { id, data, state: 'normal', level, expanded: false, selected: false };
  }

  private applyServerColumns(): void {
    const { g } = this;
    const config = this.config!;
    const source = this.sourceColumns();
    const result = buildPivot(
      [],
      config,
      (name) => source.get(name) ?? source.all.find((c) => c.isData && c.field === name),
      g.registry.aggregates,
      this.text(),
      g.opts.locale,
      this.serverKeys,
    );
    g.opts.columns = result.columns as ColumnDef<any>[];
    g.opts.groupBy = result.groupBy;
    g.opts.footer = config.grandTotals !== false;
    g.cols.setup();
  }

  private queueRefresh(): void {
    if (!this.config || this.refreshQueued) return;
    this.refreshQueued = true;
    queueMicrotask(() => {
      this.refreshQueued = false;
      if (this.config && !this.g.destroyed) this.g.renderer.refresh();
    });
  }
}

function leafIds(defs: ColumnDef<any>[]): string[] {
  return defs.flatMap((d) => (d.children ? leafIds(d.children) : [d.colId ?? d.field ?? '']));
}
