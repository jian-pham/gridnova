import type {
  CheckboxControl,
  CheckboxParams,
  DateControl,
  DateFactory,
  DateParams,
  InputControl,
  InputParams,
  NumberControl,
  NumberParams,
  EditorFactory,
  CellParams,
  AdvancedFilter,
  CellRange,
  Density,
  FilterModel,
  GridEventPayloads,
  GridEvents,
  ColumnDef,
  GridOptions,
  RowData,
  RowNode,
  SortItem,
} from '../types';
import type { Grid } from '../api/Grid';
import { createDate } from '../ui/dateControl';
import { createNumber } from '../ui/numberControl';
import { createCheckbox } from '../ui/checkboxControl';
import { createInput } from '../ui/inputControl';
import { Column, ColumnModel } from '../model/ColumnModel';
import { RowModel } from '../model/RowModel';
import type { PipelineResult } from '../model/rowPipeline/types';
import { History } from '../model/History';
import { Selection } from '../model/Selection';
import { Emitter } from '../utils/emitter';
import { Listeners } from '../utils/listeners';
import { resolveOptions, type ResolvedOptions } from './options';
import { Registry } from './Registry';
import type { IntervalContext } from '../model/dateInterval';
import { DEFAULT_LOCALE_TEXT, fillText, type LocaleText } from './locale';
import type { GridPlugin } from './plugin';
import { Frame } from '../ui/Frame';
import { BodyView } from '../ui/BodyView';
import { HeaderView } from '../ui/HeaderView';
import { Announcer } from '../ui/Announcer';
import { FooterView } from '../ui/FooterView';
import { Renderer } from '../ui/Renderer';
import { CellEditing } from '../editing/CellEditing';
import { ViewService } from '../services/ViewService';
import { SelectionService } from '../services/SelectionService';
import { EditService } from '../services/EditService';
import { DataService } from '../services/DataService';
import { TransactionService } from '../services/TransactionService';
import { PresenceService } from '../services/PresenceService';
import { SheetService } from '../services/SheetService';
import { ColumnService } from '../services/ColumnService';
import { ClipboardService } from '../services/ClipboardService';
import { SaveService } from '../services/SaveService';
import { Menu } from '../ui/Menu';
import { Mounts } from '../ui/mounts';
import { MouseHandler } from '../interaction/MouseHandler';
import { RowHeights } from '../ui/RowHeights';
import { DetailService } from '../services/DetailService';
import { RowDragHandler } from '../interaction/RowDragHandler';
import { TouchHandler } from '../interaction/TouchHandler';
import { HeaderHandler } from '../interaction/HeaderHandler';
import { KeyboardHandler } from '../interaction/KeyboardHandler';
import { ClipboardHandler } from '../interaction/ClipboardHandler';
import { StateService } from '../services/StateService';
import { Pager } from '../ui/Pager';
import { PinnedRows } from '../ui/PinnedRows';
import { StickyGroupRows } from '../ui/StickyGroupRows';
import { HeaderKeyboard } from '../interaction/HeaderKeyboard';
import { Tooltip } from '../ui/Tooltip';
import type { ServerRows } from '../services/ServerRows';
import type { TreeLoader } from '../services/TreeLoader';
import type { PivotService } from '../services/PivotService';
import type { CellFlash } from '../ui/CellFlash';
import { NoteService } from '../services/NoteService';
import { FormatService } from '../services/FormatService';
import { ProtectionService } from '../services/ProtectionService';
import type { AlignService } from '../services/AlignService';
import { SheetBar, sheetOptions } from '../ui/SheetBar';
import type { Adaptive } from '../ui/Adaptive';

/** How much `density` scales row and header heights. */
const DENSITY_SCALE: Record<Density, number> = { compact: 0.75, standard: 1, comfortable: 1.3 };
import type { QueryService } from '../services/QueryService';
import type { AiColumnService } from '../services/AiColumnService';
import type { SmartPasteService } from '../services/SmartPasteService';
import type { AgentTools } from '../services/AgentTools';
import {
  absentService,
  missingModule,
  resolveModules,
  type GridModule,
  type GridModuleName,
  type GridModuleParts,
  type AiServices,
  type FeatureHook,
  type FeatureService,
  type FeatureServices,
  type NamedHeader,
  type NamedExportCell,
  type NamedRowHeight,
} from './modules';
import { FUNCTIONS as FORMULA_LIBRARY } from '../formula/library';
import { BUILTIN_RENDERERS, type NamedRenderer } from '../ui/sparkline';

/** Sort, filter and quick filter currently applied. */
export interface ViewState {
  sort: SortItem[];
  filter: FilterModel;
  /** Raw text typed in filter-row inputs, kept while the header redraws. */
  filterText: Record<string, string>;
  quickFilter: string;
  /** Cross-column filter (`setAdvancedFilter`), applied with the column filters. */
  advancedFilter: AdvancedFilter | null;
  /** Current page, from 0, and rows per page (`pagination`). */
  page: number;
  pageSize: number;
}

/** A stand-in method that does nothing (the services of modules a grid does not have). */
const none = (): undefined => undefined;

/**
 * Internal engine shared by every module: state, models and the modules themselves.
 * Modules get the core in their constructor and talk to each other through it.
 * Users never see this class: they get the `Grid` facade.
 */
export class GridCore<T = RowData> {
  readonly api: Grid<T>;
  opts: ResolvedOptions<T>;

  // models (no DOM)
  readonly columns = new ColumnModel<T>();
  readonly rows = new RowModel<T>();
  readonly selection = new Selection();
  history: History;
  /** Depth of public API calls in progress: events emitted meanwhile get `origin: 'api'`. */
  apiDepth = 0;
  readonly events = new Emitter<GridEvents<T>, GridEventPayloads<T>>((type, payload) => {
    payload.type = type;
    payload.origin = this.apiDepth > 0 ? 'api' : 'user';
    payload.api = this.api;
  });
  readonly listeners = new Listeners();
  readonly registry = new Registry<T>();
  /** Rows on screen: the current page with `pagination`, else all of `pipeline`. */
  display: PipelineResult<T> = { rows: [], rowNumbers: [], leaves: [], totals: {} };
  /** Every row that passed filter, sort and grouping (all pages). */
  pipeline: PipelineResult<T> = this.display;
  readonly state: ViewState = {
    sort: [],
    filter: {},
    filterText: {},
    quickFilter: '',
    advancedFilter: null,
    page: 0,
    pageSize: 100,
  };
  destroyed = false;
  /** True once the first render happened. */
  started = false;
  private container: HTMLElement;

  // ui
  readonly frame: Frame<T>;
  readonly body: BodyView<T>;
  /** Row heights and positions. */
  readonly heights: RowHeights<T>;
  /** Master–detail panels. */
  readonly details: DetailService<T>;
  readonly header: HeaderView<T>;
  readonly footer: FooterView<T>;
  readonly renderer: Renderer<T>;
  readonly menu: Menu<T>;
  /** Cleanups of content that renderers mounted into cells and headers. */
  readonly mounts = new Mounts();

  // logic
  readonly editing: CellEditing<T>;
  readonly view: ViewService<T>;
  readonly select: SelectionService<T>;
  readonly edits: EditService<T>;
  readonly data: DataService<T>;
  /** Server data pushed with `applyTransaction`. */
  readonly transactions: TransactionService<T>;
  /** Where other people are (`setPresence`). */
  readonly presence: PresenceService<T>;
  readonly cols: ColumnService<T>;
  readonly clipboard: ClipboardService<T>;
  readonly saver: SaveService<T>;
  readonly stateSvc: StateService<T>;
  readonly pager: Pager<T>;
  readonly pinned: PinnedRows<T>;
  /** Open group rows kept under the header while their rows scroll (`stickyGroupRows`). */
  readonly stickyRows: StickyGroupRows<T>;
  /** The keyboard in the header (↑ from the first row). */
  readonly headerKeys: HeaderKeyboard<T>;
  /** The polite live region that reads sort, filter, grouping and resize changes out. */
  readonly announcer: Announcer<T>;
  /** Row dragging, also across grids. */
  rowDrag!: RowDragHandler<T>;
  readonly tooltip: Tooltip<T>;
  readonly server: ServerRows<T>;
  /** Lazy tree children (`treeData.getChildren`). */
  readonly treeLoader: TreeLoader<T>;
  readonly pivot: PivotService<T>;
  /** Spreadsheet mode's name box and formula bar (`spreadsheet`). */
  readonly sheetBar: SheetBar<T>;
  readonly flash: CellFlash<T>;
  /** Cell notes and their editor. */
  readonly notes: NoteService<T>;
  /** Cell formats set by the user or by code. */
  readonly formats: FormatService<T>;
  /** Sheet protection and locked cells (`protection`). */
  readonly protection: ProtectionService<T>;
  /** Grids whose columns follow this one's (`alignedGrids`). */
  readonly align: AlignService<T>;
  /** Columns hidden for lack of room (`responsive`). */
  readonly adaptive: Adaptive<T>;
  // the AI module's services: stand-ins that throw `missingModule` without it
  readonly query: QueryService<T>;
  readonly ai: AiColumnService<T>;
  readonly smartPaste: SmartPasteService<T>;
  readonly agentTools: AgentTools<T>;
  /** Feature modules this grid has: registered ones and its `modules` option. */
  readonly modules: Map<GridModuleName, GridModule>;
  /** Renderers known by name: the core's and the modules' (`renderer: 'rating'`). */
  readonly namedRenderers = new Map<string, NamedRenderer>(Object.entries(BUILTIN_RENDERERS));
  /** Headers the modules draw for the columns of their renderers (the timeline's scale). */
  readonly namedHeaders = new Map<string, NamedHeader>();
  /** Row heights the modules ask for the columns of their renderers (the scheduler's lanes). */
  readonly namedRowHeights = new Map<string, NamedRowHeight>();
  /** What the modules write to files for the columns of their renderers (dates, bars). */
  readonly namedExportCells = new Map<string, NamedExportCell>();
  /** The grid's own controls that modules bring (the calendar date box): see `ui/controls.ts`. */
  readonly controls: { date?: DateFactory } = {};
  /** The services of the feature modules that have one (`feature(name)`). */
  private readonly features = new Map<GridModuleName, FeatureService>();
  /** Named ranges, serial dates, inserting columns, merged cells and freeze panes. */
  readonly sheetSvc: SheetService<T>;

  private pluginCleanups: Array<() => void> = [];

  constructor(api: Grid<T>, container: HTMLElement, options: GridOptions<T>) {
    this.api = api;
    this.container = container;
    this.opts = resolveOptions(options);
    this.modules = resolveModules(options.modules);
    for (const name of modulesFor(options)) if (!this.modules.has(name)) throw missingModule(name);
    for (const m of this.modules.values()) {
      for (const [name, f] of Object.entries(m.contributes?.editors ?? {}))
        this.registry.editors.set(name, f as EditorFactory<T>);
      for (const [name, r] of Object.entries(m.contributes?.renderers ?? {}))
        this.namedRenderers.set(name, r);
      for (const [name, h] of Object.entries(m.contributes?.headers ?? {}))
        this.namedHeaders.set(name, h);
      for (const [name, h] of Object.entries(m.contributes?.rowHeights ?? {}))
        this.namedRowHeights.set(name, h);
      for (const [name, c] of Object.entries(m.contributes?.exportCells ?? {}))
        this.namedExportCells.set(name, c);
      Object.assign(this.controls, m.contributes?.controls);
    }
    this.history = new History(this.opts.undoLimit);
    // cell addresses in formulas (`B3`) read the rows in source order
    this.columns.sheet = {
      rows: () => this.rows.allNodes().map((n) => n.data),
      version: () => this.rows.dataVersion,
    };
    // date interval fields of grouping and pivots (`'orderDate:month'`) speak the grid's language
    this.columns.intervalContext = () => this.intervalContext();
    this.state.pageSize = Math.max(1, this.opts.pageSize ?? 100);

    this.frame = new Frame(this);
    this.body = new BodyView(this);
    this.heights = new RowHeights(this);
    this.details = new DetailService(this);
    this.header = new HeaderView(this);
    this.footer = new FooterView(this);
    this.renderer = new Renderer(this);
    this.editing = new CellEditing(this);
    this.view = new ViewService(this);
    this.select = new SelectionService(this);
    this.edits = new EditService(this);
    this.data = new DataService(this);
    this.transactions = new TransactionService(this);
    this.presence = new PresenceService(this);
    this.cols = new ColumnService(this);
    this.sheetSvc = new SheetService(this);
    this.clipboard = new ClipboardService(this);
    this.saver = new SaveService(this);
    this.stateSvc = new StateService(this);
    this.pager = new Pager(this);
    this.pinned = new PinnedRows(this);
    this.pinned.set('top', this.opts.pinnedTopRowData);
    this.pinned.set('bottom', this.opts.pinnedBottomRowData);
    this.stickyRows = new StickyGroupRows(this);
    this.headerKeys = new HeaderKeyboard(this);
    this.announcer = new Announcer(this);
    this.tooltip = new Tooltip(this);
    this.server = this.modules.has('serverRows')
      ? this.need('serverRows').create(this)
      : absentServer<T>(options);
    this.treeLoader = this.modules.has('lazyTree')
      ? this.need('lazyTree').create(this)
      : absentService<TreeLoader<T>>('lazyTree', {
          active: false,
          needsLoad: () => false,
          standIn: none,
          load: none,
          loadOpen: none,
          reset: none,
          dispose: none,
        });
    this.pivot = this.modules.has('pivot') ? this.need('pivot').create(this) : absentPivot(this);
    this.flash = this.modules.has('flash')
      ? this.need('flash').create(this)
      : absentService<CellFlash<T>>('flash', { decorate: none, destroy: none });
    this.notes = new NoteService(this);
    this.formats = new FormatService(this);
    this.protection = new ProtectionService(this);
    this.align = this.modules.has('alignedGrids')
      ? this.need('alignedGrids').create(this)
      : absentService<AlignService<T>>('alignedGrids', {
          attach: none,
          afterLayout: none,
          mark: none,
          dispose: none,
          grids: [],
          set: (grids: readonly unknown[]) => {
            if (grids.length) throw missingModule('alignedGrids');
          },
        });
    this.adaptive = this.modules.has('responsive')
      ? this.need('responsive').create(this)
      : absentService<Adaptive<T>>('responsive', {
          hidden: [],
          active: false,
          update: () => false,
          listMode: false,
        });
    const ai = this.modules.has('ai') ? this.need('ai').create(this) : absentAi<T>(options);
    this.query = ai.query;
    this.ai = ai.ai;
    this.smartPaste = ai.smartPaste;
    this.agentTools = ai.agentTools;
    if (
      !this.modules.has('formulas') &&
      !Object.keys(FORMULA_LIBRARY).length &&
      usesFormulas(options)
    )
      console.warn(missingModule('formulas').message);
    this.sheetBar = new SheetBar(this);
    this.frame.mount(this.pager.el, 'bottom', 10);
    this.frame.mount(this.announcer.el, 'bottom', 30);
    this.menu = new Menu(this);
    // the services of the feature modules this grid has, last: they may read any of the above
    for (const m of this.modules.values())
      if (m.create) this.features.set(m.name, m.create(this) as FeatureService);
    // the question input (`queryAssistant`) lives in the status bar
    if (this.query.barEnabled && !this.features.has('statusBar')) throw missingModule('statusBar');
  }

  /** Mounts, sets up plugins, loads data and renders. Called by `Grid` once it holds the core. */
  start(): void {
    const { container } = this;
    container.appendChild(this.frame.root);
    this.frame.applyRootStyle();
    // plugins first, so their presets, editors and hooks apply to the first render
    for (const plugin of this.opts.plugins ?? []) this.use(plugin);
    this.rows.configure(this.opts.getRowId, this.opts.treeData);
    this.sheetSvc.setup();
    this.cols.setup();
    this.announcer.setup();
    this.rows.setData(this.opts.dataSource ? [] : (this.opts.rowData ?? []));
    this.cols.inferTypes();
    if (this.opts.pivot) this.pivot.set(this.opts.pivot, false);
    const initial = this.stateSvc.restoreInitial();

    const rowDrag = (this.rowDrag = new RowDragHandler(this));
    const mouse = new MouseHandler(this);
    const header = new HeaderHandler(this);
    rowDrag.attach(); // before the mouse handler: it takes handle presses
    mouse.attach();
    header.attach();
    new TouchHandler(this, mouse, rowDrag, header).attach();
    new KeyboardHandler(this).attach();
    new ClipboardHandler(this).attach();
    this.tooltip.attach();
    this.align.attach();
    this.stickyRows.attach();
    this.frame.observeResize();
    this.notify('attach');

    if (this.opts.loading) this.frame.setLoading(this.opts.loading);
    this.started = true;
    this.renderer.refresh();
    this.stateSvc.applyAfterRender(initial);
    this.stateSvc.attach();
    if (this.opts.alignedGrids?.length) this.align.set(this.opts.alignedGrids as Grid<RowData>[]);
    this.notify('ready');
    queueMicrotask(() => !this.destroyed && this.events.emit('ready', {}));
  }

  get root(): HTMLElement {
    return this.frame.root;
  }

  /** The element with role grid inside the root; it has the keyboard focus. */
  get grid(): HTMLElement {
    return this.frame.grid;
  }

  /** The code of a feature module; throws an error naming its import when it is missing. */
  need<N extends keyof GridModuleParts>(name: N): GridModuleParts[N] {
    const module = this.modules.get(name);
    if (!module) throw missingModule(name);
    return module.parts as GridModuleParts[N];
  }

  /** A feature module's service; throws an error naming its import when the module is missing. */
  feature<N extends keyof FeatureServices<T> & GridModuleName>(name: N): FeatureServices<T>[N] {
    const service = this.features.get(name);
    if (!service) throw missingModule(name);
    return service as FeatureServices<T>[N];
  }

  /** A feature module's service, or undefined when the grid does not have the module. */
  maybe<N extends keyof FeatureServices<T> & GridModuleName>(
    name: N,
  ): FeatureServices<T>[N] | undefined {
    return this.features.get(name) as FeatureServices<T>[N] | undefined;
  }

  /** Runs a lifecycle hook on the service of every feature module that has it. */
  notify(hook: FeatureHook, options?: Readonly<Record<string, unknown>>): void {
    for (const service of this.features.values()) service[hook]?.(options as never);
  }

  /** Sets up a plugin. Its cleanup runs on destroy. */
  use(plugin: GridPlugin<T>): void {
    const cleanup = plugin.init(this.api);
    if (typeof cleanup === 'function') this.pluginCleanups.push(cleanup);
  }

  // ------------------------------------------------------------ shared helpers

  /** A UI text, from `localeText` or the default, with `{placeholders}` filled. */
  /** Texts and locale of date interval columns. */
  intervalContext(): IntervalContext {
    return {
      locale: this.opts.locale,
      header: (column, interval) =>
        this.text('intervalHeader', {
          column,
          interval: this.text(
            `interval${interval.charAt(0).toUpperCase()}${interval.slice(1)}` as keyof LocaleText,
          ),
        }),
      quarter: (quarter, year) =>
        year === undefined
          ? this.text('intervalQuarterLabel', { quarter })
          : this.text('intervalQuarterYearLabel', { quarter, year }),
      week: (week, year) => this.text('intervalWeekLabel', { week, year }),
    };
  }

  /**
   * A date box for the grid's own panels: the app's (`components.date`), the browser's
   * (`nativeControls`, or no editors module), else the grid's with its calendar.
   */
  dateControl(p: Omit<DateParams, 'container'> & { container?: HTMLElement }): DateControl {
    // `container: undefined` (a caller passing its own optional one on) still means the root
    return createDate(this.opts, this.controls.date, { ...p, container: p.container ?? this.root });
  }

  /** A number box for the grid's own panels: the app's (`components.number`), the browser's, or the grid's. */
  numberControl(p: NumberParams): NumberControl {
    return createNumber(this.opts, p);
  }

  /** A check box for the grid's own panels: the app's (`components.checkbox`), or the grid's. */
  checkboxControl(p: CheckboxParams): CheckboxControl {
    return createCheckbox(this.opts, p);
  }

  /** A text box for the grid's own panels: the app's (`components.input`), or the grid's. */
  inputControl(p: InputParams): InputControl {
    return createInput(this.opts, p);
  }

  text(key: keyof LocaleText, vars?: Record<string, string | number>): string {
    return fillText(this.opts.localeText?.[key] ?? DEFAULT_LOCALE_TEXT[key], vars);
  }

  /** A column of the data by id: in pivot mode, one of the grid's own (not the pivot's). */
  dataColumn(colId: string): Column<T> | undefined {
    return this.pivot.active ? this.pivot.sourceColumns().get(colId) : this.columns.get(colId);
  }

  /** Rows the view is built from: the grid's rows, or the pivot's in pivot mode. */
  get viewRows(): RowModel<T> {
    return this.pivot.active ? (this.pivot.model as RowModel<T>) : this.rows;
  }

  /** Column that shows tree / group toggles: in list view, the cards' column. */
  get treeColumn(): Column<T> | undefined {
    if (this.columns.listMode) return this.columns.displayed.find((c) => c.special === 'list');
    return this.dataTreeColumn;
  }

  /** The data column that holds the tree / group labels, also in list view (exports). */
  get dataTreeColumn(): Column<T> | undefined {
    const shown = this.columns.shown;
    return shown.find((c) => c.def.tree) ?? shown.find((c) => c.isData);
  }

  /** Height of a row in pixels: `rowHeight` scaled by `density`. */
  get rowHeight(): number {
    return Math.round(this.opts.rowHeight * DENSITY_SCALE[this.opts.density ?? 'standard']);
  }

  /** Height of a header row in pixels: `headerHeight` scaled by `density`. */
  get headerHeight(): number {
    return Math.round(this.opts.headerHeight * DENSITY_SCALE[this.opts.density ?? 'standard']);
  }

  /** Changes `density` and redraws at the new row and header heights. */
  setDensity(density: Density): void {
    if ((this.opts.density ?? 'standard') === density) return;
    this.editing.commitQuietly();
    this.opts.density = density;
    this.frame.applyRootStyle();
    this.heights.invalidate();
    this.renderer.redraw();
    this.events.emit('densityChanged', { density });
  }

  /** Where a totals row puts its label: the tree column, else the first column without a total. */
  get totalLabelColumn(): Column<T> | undefined {
    const treeCol = this.treeColumn;
    return treeCol && !treeCol.def.aggregate
      ? treeCol
      : this.columns.displayed.find((c) => c.isData && !c.def.aggregate);
  }

  /** True when rows have levels (tree data or grouping). */
  /** Right-to-left layout (`rtl`). */
  get rtl(): boolean {
    return !!this.opts.rtl;
  }

  /** True when rows have levels (tree data or grouping). */
  get hierarchical(): boolean {
    // a data source groups on the server, and opens tree rows level by level (`isParent`)
    if (this.server.active) return this.server.groupCols.length > 0 || this.server.isTree;
    return this.rows.isTree || this.opts.groupBy.length > 0;
  }

  /**
   * The row can open: a group, a tree row with children, or one `treeData.isParent` says has
   * children to load. Total rows and placeholders cannot.
   */
  canOpen(node: RowNode<T>): boolean {
    if (node.total || node.loading) return false;
    if (node.group || node.children?.length) return true;
    if (node.childrenState === 'loaded') return false;
    const tree = this.opts.treeData;
    if (!tree || typeof tree !== 'object' || !tree.isParent) return false;
    if (this.server.active) return this.server.isTree && !!tree.isParent(node.data);
    return !!tree.getChildren && !!tree.isParent(node.data);
  }

  /** Rows can be reordered only in the data's own order: not sorted, grouped or from a data source. */
  get canMoveRows(): boolean {
    return !this.server.active && !this.opts.groupBy.length && !this.state.sort.length;
  }

  /** Row handles show: rows can move here, or be dragged to another grid or element. */
  get canDragRows(): boolean {
    return this.canMoveRows || !!this.rowDrag?.hasTargets;
  }

  get showFooter(): boolean {
    if (this.columns.listMode) return false;
    const grand = this.opts.grandTotalRow;
    if (this.opts.footer !== undefined) return this.opts.footer;
    if (grand) return grand === 'pinnedBottom';
    return this.columns.all.some((c) => !!c.def.aggregate);
  }

  cellParams(node: RowNode<T>, col: Column<T>, rowIndex: number): CellParams<T> {
    return {
      value: col.valueOf(node),
      row: node.data,
      node,
      column: col,
      rowIndex,
      api: this.api,
    };
  }

  /**
   * Whether the user may change the cell. `ignoreProtection`: as if the sheet were not
   * protected (to tell a locked cell from a read-only one).
   */
  isEditable(
    node: RowNode<T>,
    col: Column<T>,
    rowIndex: number,
    ignoreProtection = false,
  ): boolean {
    if (!col.isData || node.group || node.loading || node.pinned || node.state === 'deleted')
      return false;
    if (this.pivot.active) return false;
    if (node.aggregates && col.colId in node.aggregates) return false;
    if (col.computed || (!col.def.field && !col.def.valueSetter)) return false;
    // a cell under a row span or a merged area is not shown: the first cell holds the value
    if (
      rowIndex >= 0 &&
      this.display.rows[rowIndex] === node &&
      this.isCovered(rowIndex, this.columns.displayed.indexOf(col))
    )
      return false;
    const e = col.def.editable ?? this.opts.editable;
    const editable = typeof e === 'function' ? e(this.cellParams(node, col, rowIndex)) : !!e;
    // a protected sheet: locked cells (the default) refuse the user
    return (
      editable &&
      (ignoreProtection || !this.protection.active || !this.protection.isLocked(node, col.colId))
    );
  }

  /**
   * True for a cell that is not drawn because a row span (`column.rowSpan`) or a merged area
   * (`mergeCells`) starting elsewhere covers it. Such cells are read-only and copy blank.
   */
  isCovered(rowIndex: number, colIndex: number): boolean {
    const col = this.columns.displayed[colIndex];
    if (col?.def.rowSpan && this.body.rowSpanCovered(rowIndex, colIndex)) return true;
    const box = this.sheetSvc.boxAt(rowIndex, colIndex);
    return !!box && (box.r0 !== rowIndex || box.c0 !== colIndex);
  }

  /**
   * True when an event target belongs to this grid itself: not to a detail panel's content
   * (which may be another grid).
   */
  owns(target: EventTarget | null): boolean {
    const node = target as Element | null;
    if (!node?.closest) return false;
    const detail = node.closest('.gn-detail');
    if (detail && detail.closest('.gn-root') === this.root) return false;
    return node.closest('.gn-root') === this.root;
  }

  /** Drops the notes and formats of rows that no longer exist. */
  forgetGoneRows(): void {
    this.notes.prune();
    this.formats.prune();
  }

  /** Display index of the first non-special column. */
  firstDataCol(): number {
    const i = this.columns.displayed.findIndex((c) => c.isData);
    return i < 0 ? 0 : i;
  }

  /**
   * The selected range as it is painted: a range over whole rows also covers the special
   * columns (checkbox, row number, status) before the data. The range itself never holds
   * them, so copy, paste and fill only ever touch data cells.
   */
  paintedRange(): CellRange | null {
    const r = this.selection.range;
    if (!r) return null;
    const first = this.firstDataCol();
    const whole =
      first > 0 && r.startCol === first && r.endCol === this.columns.displayed.length - 1;
    return whole ? { ...r, startCol: 0 } : r;
  }

  destroy(): void {
    if (this.destroyed) return;
    this.rowDrag?.finish(false); // its label is outside the grid's element
    this.editing.commitQuietly();
    this.stateSvc.dispose();
    this.edits.async.dispose();
    this.clipboard.dispose();
    this.destroyed = true;
    this.pluginCleanups.forEach((f) => f());
    this.align.dispose();
    for (const service of this.features.values()) service.destroy?.();
    this.menu.close();
    this.pivot.closeDrill();
    this.tooltip.hide();
    this.server.dispose();
    this.treeLoader.dispose();
    this.editing.ring.hide();
    this.body.disposeDetails();
    this.mounts.disposeAll();
    this.renderer.dispose();
    this.announcer.dispose();
    this.query.dispose();
    this.ai.dispose();
    this.smartPaste.dispose();
    this.flash.destroy();
    this.header.dispose();
    this.frame.dispose();
    this.listeners.dispose();
    this.events.emit('destroy', {});
    this.events.clear();
  }
}

/** The modules a grid's options need: a grid without one throws `missingModule`. */
export function modulesFor<T>(options: Partial<GridOptions<T>>): GridModuleName[] {
  const out: GridModuleName[] = [];
  if (options.dataSource) out.push('serverRows');
  if (sheetOptions(options.spreadsheet)) out.push('sheet');
  if (worksOutFormulas(options)) out.push('formulaEngine');
  if (options.responsive) out.push('responsive');
  if (options.flashChanges) out.push('flash');
  if (options.alignedGrids?.length) out.push('alignedGrids');
  const tree = options.treeData;
  if (tree && typeof tree === 'object' && tree.getChildren) out.push('lazyTree');
  if (hasColumn(options.columns, (c) => c.renderer === 'timeline')) out.push('timeline');
  if (hasColumn(options.columns, (c) => c.renderer === 'scheduler')) out.push('scheduler');
  return out;
}

/**
 * The server row model without its module: off (no `dataSource`), with nothing loaded;
 * `applyServerTransaction` throws `missingModule('serverRows')`. A `dataSource` throws now.
 */
function absentServer<T>(options: GridOptions<T>): ServerRows<T> {
  if (options.dataSource) throw missingModule('serverRows');

  return absentService('serverRows', {
    active: false,
    rows: [],
    leaves: [],
    totals: {},
    rowNumbers: [],
    groupCols: [],
    isTree: false,
    sync: none,
    refresh: () => false,
    want: none,
    group: none,
    expandedIds: () => [],
    refreshChildren: () => false,
    setExpanded: none,
    setAllExpanded: none,
    forget: none,
    dispose: none,
  });
}

/**
 * Pivot mode without its module: off. Setting a pivot throws `missingModule('pivot')`.
 */
function absentPivot<T>(g: GridCore<T>): PivotService<T> {
  const same = <V>(v: V) => v;
  return absentService('pivot', {
    active: false,
    config: null,
    meta: null,
    savedView: null,
    sourceColumns: () => g.columns,
    sourceDefs: () => g.opts.columns,
    set: (config: unknown) => {
      if (config) throw missingModule('pivot');
    },
    sync: none,
    serverParams: none,
    wireKey: same,
    reviveRow: same,
    receiveKeys: none,
    drillParams: () => null,
    drillDown: () => false,
    closeDrill: none,
  });
}

/**
 * The AI services without the AI module: what the core reads on every render answers
 * "off", anything else throws `missingModule('ai')`. Options that need the module throw now.
 */
function absentAi<T>(options: GridOptions<T>): AiServices<T> {
  if (options.smartPaste || options.queryAssistant || hasColumn(options.columns, (c) => !!c.ai))
    throw missingModule('ai');
  const off = () => false;

  return {
    ai: absentService('ai', { dispose: none, busy: off }),
    smartPaste: absentService('ai', { enabled: false, takeArmed: off, dispose: none }),
    agentTools: absentService('ai'),
    query: absentService('ai', { barEnabled: false, render: none, dispose: none }),
  };
}

/** Some column, nested ones included, matches. */
function hasColumn<T>(
  columns: ColumnDef<T>[] | undefined,
  test: (c: ColumnDef<T>) => boolean,
): boolean {
  return (columns ?? []).some((c) => test(c) || hasColumn(c.children, test));
}

/** The options ask for formulas: spreadsheet mode, a formula column or one that takes typed formulas. */
function usesFormulas<T>(options: Partial<GridOptions<T>>): boolean {
  return (
    !!options.spreadsheet ||
    hasColumn(options.columns, (c) => c.formula !== undefined || !!c.formulas)
  );
}

/** Whether the options work out formulas: `usesFormulas`, conditional rules with a formula, names. */
function worksOutFormulas<T>(options: Partial<GridOptions<T>>): boolean {
  return (
    usesFormulas(options) ||
    !!(options.names && Object.keys(options.names).length) ||
    hasColumn(options.columns, (c) => !!c.conditionalFormats?.some((r) => r.formula))
  );
}
