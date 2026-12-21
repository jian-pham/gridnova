import type {
  AdvancedFilter,
  ColumnDef,
  DataSource,
  FilterModel,
  PivotConfig,
  PivotDrillDownParams,
  PivotResult,
  PivotRow,
  PivotSupport,
  RowNode,
  ServerPivot,
  ServerPivotDrillDown,
  ServerPivotValue,
  SortItem,
} from '../types';
import { PivotDrill } from '../ui/PivotDrill';
import type { GridCore } from '../core/GridCore';
import { ColumnModel, type Column } from '../model/ColumnModel';
import { RowModel } from '../model/RowModel';
import { PIVOT_ID, pivotMarks, pivotMetaOf, type PivotMeta, type PivotText } from '../model/pivot';
import { DEFAULT_LOCALE_TEXT, type LocaleText } from '../core/locale';
import { isDateIntervalName } from '../model/dateInterval';
import { toDate, toDateInputValue } from '../utils/value';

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
  readonly model = new RowModel<PivotRow>();
  private saved: Saved<T> | null = null;
  private source: ColumnModel<T> | null = null;
  /** `g.rows.dataVersion` the pivot was built from. */
  private version = -1;
  private columnsKey = '';
  private refreshQueued = false;

  /** The drill-down dialog, made the first time it opens. */
  private drill: PivotDrill<T> | undefined;

  /** Closes the drill-down dialog, if open. */
  closeDrill(): void {
    this.drill?.close();
  }

  constructor(private readonly g: GridCore<T>) {
    this.model.configure((r) => pivotMarks(r)[PIVOT_ID]!, false);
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
      source.intervalContext = g.columns.intervalContext;
      source.setColumns(this.saved.columns, g.opts.defaultColumn, [], g.registry.presets);
    }
    return this.source;
  }

  /** Works out a pivot of the grid's rows without showing it. */
  compute(config: PivotConfig<T>): PivotResult {
    const { g } = this;
    const source = this.sourceColumns();
    const resolve = (name: string): Column<T> | undefined => source.find(name);
    const rows = g.rows
      .allNodes()
      .filter((n) => n.state !== 'deleted' && !n.group)
      .map((n) => n.data);
    const { buildPivot } = g.need('pivot');
    return buildPivot(
      rows,
      config,
      resolve,
      g.registry.aggregates,
      this.text(),
      g.opts.locale,
      undefined,
      source.formulas,
    );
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

  /** Drill-down data of the pivot shown (client pivots only). */
  meta: PivotMeta<T> | null = null;

  /** Turns pivot mode on with `config`, or off with null. */
  set(config: PivotConfig<T> | null, render = true): void {
    const { g } = this;
    if (config) g.need('pivot'); // pivot mode, also over a data source, is the pivot module's
    if (config && g.server.active) config = serverConfig(config, g.opts.dataSource?.pivotSupport);
    this.meta = null;
    this.closeDrill();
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
    this.meta = pivotMetaOf<T>(result) ?? null;
    // new values in a `columns` field bring new columns; keep the old ones otherwise
    const key = JSON.stringify(leafIds(result.columns));
    if (key !== this.columnsKey) {
      this.columnsKey = key;
      // pivot mode shows pivot rows under the generated columns
      g.opts.columns = result.columns as ColumnDef<T>[];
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
    const support = this.g.opts.dataSource?.pivotSupport ?? {};
    return {
      rows: [...c.rows],
      columns: [...(c.columns ?? [])],
      values: c.values.map((v) => {
        const spec = typeof v === 'string' ? { field: v } : v;
        // set() kept only what the data source works out (serverConfig)
        if (typeof spec.calculate === 'string') {
          const out: ServerPivotValue = { field: '', aggregate: '', calculate: spec.calculate };
          if (spec.id !== undefined) out.id = spec.id;
          if (spec.showAs) out.showAs = spec.showAs;
          if (spec.hidden) out.hidden = true;
          return out;
        }
        const field = spec.field ?? '';
        const type = source.find(field)?.type;
        const agg = spec.aggregate ?? (type === 'number' ? 'sum' : 'count');
        const out: ServerPivotValue = { field, aggregate: typeof agg === 'string' ? agg : 'sum' };
        // only with calculate support: a request without it stays as it was
        if (support.calculate && spec.id !== undefined) out.id = spec.id;
        if (spec.showAs) out.showAs = wireShowAs(spec.showAs);
        if (spec.hidden) out.hidden = true;
        return out;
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

  /** Keys as a data source sent them, by the dates made of them (`reviveRow`). */
  private wire = new WeakMap<Date, unknown>();

  /**
   * A row from a data source in pivot mode, with the keys of its date interval fields
   * (`'orderDate:month'`) as dates: they come as text over JSON, and the grid formats, sorts
   * and exports dates. The text is kept, so the keys go back as they came (`wireKey`).
   */
  reviveRow(row: T): T {
    const config = this.config;
    if (!config || !row || typeof row !== 'object') return row;
    // in pivot mode the data source sends pivot rows
    const given = row as PivotRow;
    let out = given;
    for (const name of config.rows) {
      const v = given[name];
      if (typeof v !== 'string' || !isDateIntervalName(name)) continue;
      const d = toDate(v);
      if (!d) continue;
      this.wire.set(d, v);
      // the data source's object stays as it is: it may be one it keeps
      if (out === given) out = { ...given };
      out[name] = d;
    }
    return out as T;
  }

  /** A key as the data source sent it: the text of a date `reviveRow` made. */
  wireKey(v: unknown): unknown {
    return v instanceof Date && this.wire.has(v) ? this.wire.get(v) : v;
  }

  /** A leaf row of a server pivot: its id comes from its row field values, not getRowId. */
  serverNode(data: T, level: number): RowNode<T> {
    const keys = this.config!.rows.map((r) => (data as PivotRow)[r]);
    const id = `__pivot:${JSON.stringify(keys)}`;
    return { id, data, state: 'normal', level, expanded: false, selected: false };
  }

  private applyServerColumns(): void {
    const { g } = this;
    const config = this.config!;
    const source = this.sourceColumns();
    const { buildPivot } = g.need('pivot');
    const result = buildPivot(
      [],
      config,
      (name) => source.find(name),
      g.registry.aggregates,
      this.text(),
      g.opts.locale,
      this.serverKeys,
      source.formulas,
    );
    // which value and column keys each generated column is: for a drill-down request
    this.meta = pivotMetaOf<T>(result) ?? null;
    g.opts.columns = result.columns as ColumnDef<T>[];
    g.opts.groupBy = result.groupBy;
    g.opts.footer = config.grandTotals !== false;
    g.cols.setup();
  }

  // ------------------------------------------------------------ drill-down

  /**
   * The source rows behind a cell of the pivot shown: of a pivot row, of a group row (its
   * rows that pass the filters) or, with `node` null, of the footer total. Null for a cell
   * that is not a value (a row field) and with a data source.
   */
  drillParams(shown: RowNode<T> | null, colId: string): PivotDrillDownParams<T> | null {
    const { g } = this;
    const meta = this.meta;
    if (g.server.active) return this.serverDrillParams(shown, colId);
    // the grid shows pivot rows in pivot mode: its nodes and leaves hold them
    const node = shown as RowNode<PivotRow> | null;
    const info = meta?.cell(colId);
    if (!meta || !info) return null;
    if (node && (node.loading || (node.pinned && node.total !== 'grand'))) return null;
    const grand = !node || node.total === 'grand';
    const pivotRows = grand
      ? (g.pipeline.leaves as RowNode<PivotRow>[]).map((n) => n.data)
      : node.group
        ? node.group.leaves.map((n) => n.data)
        : [node.data];
    const rowKeys: unknown[] = [];
    if (!grand) {
      if (node.group) {
        for (
          let n: RowNode<PivotRow> | undefined = node.total ? node.parent : node;
          n;
          n = n.parent
        )
          if (n.group) rowKeys.unshift(n.group.key);
      } else for (const f of meta.rowFields) rowKeys.push(node.data[f]);
    }
    const cellValue = grand
      ? g.pipeline.totals[colId]
      : node.group
        ? node.group.aggregates[colId]
        : node.data[colId];
    return {
      rows: meta.rows(colId, pivotRows),
      colId,
      value: info.value,
      columnKeys: info.columnKeys,
      rowKeys,
      cellValue,
    };
  }

  /**
   * The drill-down of a cell of a server pivot: no rows, but a data source that asks the
   * grid's own for them with the cell's keys. Null unless it says it answers drill-downs.
   */
  private serverDrillParams(
    node: RowNode<T> | null,
    colId: string,
  ): PivotDrillDownParams<T> | null {
    const { g } = this;
    const source = g.opts.dataSource;
    const meta = this.meta;
    const info = meta?.cell(colId);
    const pivot = this.serverParams();
    if (!source?.pivotSupport?.drillDown || !meta || !info || !pivot) return null;
    if (node && (node.loading || (node.pinned && node.total !== 'grand'))) return null;
    const grand = !node || node.total === 'grand';
    const rowKeys: unknown[] = [];
    if (!grand) {
      if (node.group) {
        for (let n: RowNode<T> | undefined = node.total ? node.parent : node; n; n = n.parent)
          if (n.group) rowKeys.unshift(n.group.key);
      } else for (const f of meta.rowFields) rowKeys.push(g.columns.find(f)?.getValue(node.data));
    }
    const cellValue = grand
      ? g.server.totals[colId]
      : node.group
        ? node.group.aggregates[colId]
        : g.columns.find(colId)?.getValue(node.data);
    const cell: ServerPivotDrillDown = {
      colId,
      valueIndex: info.valueIndex,
      rowKeys: rowKeys.map((k) => this.wireKey(k)),
      columnKeys: info.columnKeys,
    };
    const dataSource: DataSource<T> = {
      getRows: (params) => source.getRows({ ...params, pivot, pivotDrillDown: cell }),
    };
    return {
      rows: [],
      colId,
      value: info.value,
      columnKeys: info.columnKeys,
      rowKeys,
      cellValue,
      dataSource,
    };
  }

  /** Opens the drill-down of a cell (`pivotDrillDown`). False when the cell has none. */
  drillDown(node: RowNode<T> | null, colId: string, force = false): boolean {
    const { g } = this;
    const opt = g.opts.pivotDrillDown;
    if (!opt && !force) return false;
    const params = this.drillParams(node, colId);
    if (!params) return false;
    if (typeof opt === 'function') opt(params);
    else (this.drill ??= new PivotDrill(g)).open(params);
    return true;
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

/**
 * A server works out plain aggregates, plus what its `pivotSupport` says: the other values
 * (calculated values, shares, running totals) are left out with a warning, and values that
 * were hidden are dropped with them. Calculated functions never go: only expressions can be
 * sent.
 */
function serverConfig<T>(config: PivotConfig<T>, support: PivotSupport = {}): PivotConfig<T> {
  const local = (v: PivotConfig<T>['values'][number]) =>
    typeof v !== 'string' &&
    ((!!v.calculate && (typeof v.calculate !== 'string' || !support.calculate)) ||
      (!!v.showAs && !support.showAs) ||
      (!!v.hidden && !support.calculate));
  if (!config.values.some(local)) return config;
  console.warn(
    '[gridnova] pivot with dataSource: calculate, showAs and hidden values are not sent to the server and are left out',
  );
  return { ...config, values: config.values.filter((v) => !local(v)) };
}

/** A `differenceFrom` item that is a date goes as its day, as the server's keys are. */
function wireShowAs(showAs: NonNullable<ServerPivotValue['showAs']>): ServerPivotValue['showAs'] {
  if (typeof showAs !== 'object' || !('differenceFrom' in showAs)) return showAs;
  const item = showAs.item;
  if (!(item instanceof Date) || !isDateIntervalName(showAs.differenceFrom)) return showAs;
  return { ...showAs, item: toDateInputValue(item) };
}

function leafIds<R>(defs: ColumnDef<R>[]): string[] {
  return defs.flatMap((d) => (d.children ? leafIds(d.children) : [d.colId ?? d.field ?? '']));
}
