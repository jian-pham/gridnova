import { resolveHeaderMenu } from '../ui/headerMenu';
import { cssEscape } from '../utils/value';
import type {
  FindMatch,
  FindOptions,
  ImportOptions,
  ImportResult,
  PdfOptions,
  PrintOptions,
  RangeSummary,
  WordOptions,
  AskResult,
  AgentTool,
  AgentToolOptions,
  AgentToolResult,
  SmartPasteOptions,
  SmartPasteResult,
  GridQuery,
  RowDropPosition,
  RowDropTargetOptions,
  SidePanelName,
  CellNote,
  CellFormat,
  CellFormatEntry,
  CellFormatPatch,
  CellRef,
  Density,
  SheetProtection,
  SchedulerEvent,
  SchedulerOptions,
} from '../types';
import { summarize } from '../ui/rangeSummary';
import type {
  AggregateFn,
  MenuItem,
  CellPosition,
  CellRange,
  ChangeSet,
  ColumnDef,
  ColumnState,
  ColumnType,
  EditorFactory,
  ExportOptions,
  AdvancedFilter,
  FilterCondition,
  FilterModel,
  GridEvents,
  GridOptions,
  PinSide,
  RowData,
  RowNode,
  RowTransaction,
  RemoteCellChange,
  RemoteChangeResult,
  PresenceUser,
  ServerTransaction,
  ServerTransactionResult,
  TransactionOptions,
  TransactionResult,
  PivotConfig,
  PivotResult,
  SaveHandler,
  SaveResult,
  SaveRow,
  GridState,
  GridStatePart,
  KeyCombo,
  ShortcutHandler,
  ShortcutOptions,
  SortItem,
  CellError,
  ValidationError,
  MergeArea,
  FreezePanes,
} from '../types';
import { GridCore, modulesFor } from '../core/GridCore';
import { assignOptions } from '../core/options';
import type { XlsxSheet } from '../export/xlsx';
import { parseCombo } from '../interaction/keys';
import { Column } from '../model/ColumnModel';
import type {
  PivotChartHandle,
  PivotChartOptions,
  RangeChartData,
  RangeChartHandle,
  RangeChartOptions,
} from '../ui/RangeChart';
import { missingModule, setupModule } from '../core/modules';
import type { FormulaFunction } from '../formula/formula';
import type { GridPlugin } from '../core/plugin';
import type { CellHook, CellRendererFn, HeaderHook } from '../core/Registry';
import type { RowFormOptions } from '../types';
import type { RowRef } from '../services/DataService';

/**
 * The grid's DOM parts, for plugins that add toolbars, overlays or menus. Read them from
 * `grid.elements`.
 */
export interface GridElements {
  /**
   * The grid's outer element (the same as `grid.root`): it holds the grid and the bars and
   * pop-ups around it. Focusing it passes the focus on to `scroller`.
   */
  root: HTMLElement;
  /**
   * The element that scrolls, both ways, with role `grid`: it has the keyboard focus while the
   * grid has it. Header, pinned rows, body and footer are inside it.
   */
  scroller: HTMLElement;
  /** The sticky header: a row per header group level, the column headers and the filter row. */
  header: HTMLElement;
  /** The body, which holds the rows in view (rows are drawn as they scroll in). */
  body: HTMLElement;
  /** The sticky footer row under the body (column totals), split into pinned panes. */
  footer: HTMLElement;
}

/**
 * The public API. `createGrid(container, options)` returns one.
 *
 * Every method is a thin call into the internal modules (`src/services`, `src/ui`, ...),
 * so this file is the full list of what users can do. Events that a method causes carry
 * `origin: 'api'`. A method that names a module needs it registered (`modules` option, or the
 * `gridnova` entry, which registers every module); without it the call throws an error that
 * names the import to add.
 */
export class Grid<T = RowData> {
  /** @internal */
  private readonly core: GridCore<T>;

  /**
   * Builds the grid in `container` and draws it; `createGrid(container, options)` does the
   * same. Throws when an option needs a module the grid does not have.
   */
  constructor(container: HTMLElement, options: GridOptions<T>) {
    // before the core: the formula module fills the function library its models copy
    options.modules?.forEach(setupModule);
    const core = (this.core = new GridCore<T>(this, container, options));
    // events emitted while a method of this API runs get origin 'api'
    for (const key of Object.getOwnPropertyNames(Grid.prototype)) {
      const fn = Object.getOwnPropertyDescriptor(Grid.prototype, key)?.value;
      if (key === 'constructor' || key === 'on' || key === 'off' || typeof fn !== 'function')
        continue;
      Object.defineProperty(this, key, {
        configurable: true,
        writable: true,
        value: (...args: unknown[]) => {
          core.apiDepth++;
          try {
            return fn.apply(this, args);
          } finally {
            core.apiDepth--;
          }
        },
      });
    }
    core.start();
  }

  // ================================================================ elements

  /**
   * The grid's root element, the one created in the container. It holds the grid and its bars
   * and pop-ups; focusing it gives the grid the keyboard. Removed by `destroy()`.
   */
  get root(): HTMLElement {
    return this.core.root;
  }

  /**
   * The grid's DOM parts (root, scroller, header, body, footer), for plugins that add
   * toolbars, overlays or menus. A new object on each read; the elements stay the same for the
   * grid's life.
   */
  get elements(): GridElements {
    const f = this.core.frame;
    return {
      root: f.root,
      scroller: f.scroller,
      header: f.header.el,
      body: f.body.el,
      footer: f.footer.el,
    };
  }

  // ================================================================ events

  /**
   * Subscribes `handler` to the event `name` (`'cellValueChanged'`, `'sortChanged'`, …). The
   * payload has the event's fields plus `type`, `origin` (`'user'` or `'api'`) and `api`;
   * cancelable `before…` events also have `cancel()`. Returns a function that unsubscribes.
   */
  on<K extends keyof GridEvents<T>>(
    name: K,
    handler: (payload: GridEvents<T>[K]) => void,
  ): () => void {
    return this.core.events.on(name, handler);
  }

  /** Unsubscribes a handler given to `on` for the same event name. Unknown handlers are ignored. */
  off<K extends keyof GridEvents<T>>(name: K, handler: (payload: GridEvents<T>[K]) => void): void {
    this.core.events.off(name, handler);
  }

  // ================================================================ extension

  /**
   * Adds a plugin after creation and redraws. Prefer the `plugins` option to have it from the
   * first render. Returns the grid, for chaining.
   */
  use(plugin: GridPlugin<T>): this {
    this.core.use(plugin);
    this.redrawIfStarted();
    return this;
  }

  /**
   * Runs `handler` when one of `keys` is pressed while the grid has the keyboard, before the
   * grid's own actions (which it replaces for those keys). Keys are written like
   * `keyBindings`: `'Mod+S'`, `['F9', 'Mod+Enter']`. The key's default is prevented unless the
   * handler returns false. The shortcut registered last wins. Returns a function that removes
   * the shortcut. `{ inEditors: true }`: the shortcut also fires while a cell editor or the
   * find bar has the keyboard, before their own keys (an open editor stays open); without it,
   * only while the cells have the keyboard.
   */
  registerShortcut(
    keys: KeyCombo | KeyCombo[],
    handler: ShortcutHandler,
    options: ShortcutOptions = {},
  ): () => void {
    const list = this.core.registry.shortcuts;
    const entry = {
      keys: typeof keys === 'string' ? [keys] : [...keys],
      handler,
      inEditors: !!options.inEditors,
    };
    entry.keys.forEach(parseCombo); // warn about a combo that cannot be read now, not on a key press
    list.unshift(entry);
    return () => {
      const i = list.indexOf(entry);
      if (i >= 0) list.splice(i, 1);
    };
  }

  /**
   * Makes an editor usable by name in column definitions: after
   * `registerEditor('color', factory)` a column may say `{ editor: 'color' }`. A name already
   * registered is replaced. Returns the grid, for chaining.
   */
  registerEditor(name: string, factory: EditorFactory<T>): this {
    this.core.registry.editors.set(name, factory);
    return this;
  }

  /**
   * Makes a cell renderer usable by name: `{ renderer: 'badge' }`. A name already registered
   * is replaced, and the cells are drawn again. Returns the grid, for chaining.
   */
  registerRenderer(name: string, renderer: CellRendererFn<T>): this {
    this.core.registry.renderers.set(name, renderer);
    if (this.core.started) this.core.renderer.invalidate();
    return this;
  }

  /**
   * Makes an aggregate usable by name in group rows and totals: `{ aggregate: 'median' }`.
   * Returns the grid, for chaining.
   */
  registerAggregate(name: string, fn: AggregateFn<T>): this {
    this.core.registry.aggregates[name] = fn;
    return this;
  }

  /**
   * Adds a function that formulas can call, by name in any case: after
   * `registerFunction('tax', (v: number) => v * 0.1)` a column may use `formula: 'TAX(total)'`.
   * Arguments arrive as values; throw to show `#VALUE!`. Cached formula results are dropped
   * and the cells drawn again. Returns the grid, for chaining.
   */
  registerFunction(name: string, fn: FormulaFunction): this {
    this.core.columns.formulas.functions.set(name.toUpperCase(), fn);
    this.core.columns.clearFormulaResults();
    if (this.core.started) {
      this.core.view.forgetText();
      this.core.renderer.refresh();
    }
    return this;
  }

  /**
   * Works out a formula (with or without a leading `=`) against a row, the way a column
   * would, and returns the result. Errors come back as their code (`#DIV/0!`, `#NAME?`, …).
   * Built-in functions such as `SUM` come from the `formulas` module.
   */
  evaluateFormula(formula: string, row: T): unknown {
    const text = formula.trim().replace(/^=/, '');
    return this.core.columns.evaluate(new Column<T>({}, '__formula', []), text, row);
  }

  /**
   * Defines a column preset: a column with `{ preset: 'money' }` starts from these properties,
   * and its own properties win. Columns already made keep theirs: it applies from the next
   * `setColumns`. Returns the grid, for chaining.
   */
  registerPreset(name: string, def: Partial<ColumnDef<T>>): this {
    this.core.registry.presets.set(name, def);
    return this;
  }

  /**
   * Runs `fn` after every body cell (`'cell'`) or header cell (`'header'`) is drawn, to add
   * classes, attributes or elements. The grid redraws so the hook sees every cell. Returns a
   * function that removes the hook (and redraws).
   */
  addHook(kind: 'cell', fn: CellHook<T>): () => void;
  addHook(kind: 'header', fn: HeaderHook<T>): () => void;
  addHook(kind: 'cell' | 'header', fn: CellHook<T> | HeaderHook<T>): () => void {
    const list = (
      kind === 'cell' ? this.core.registry.cellHooks : this.core.registry.headerHooks
    ) as Array<CellHook<T> | HeaderHook<T>>;
    list.push(fn);
    this.redrawIfStarted();
    return () => {
      const i = list.indexOf(fn);
      if (i >= 0) list.splice(i, 1);
      this.redrawIfStarted();
    };
  }

  private redrawIfStarted(): void {
    if (this.core.started && !this.core.destroyed) this.core.renderer.redraw();
  }

  // ================================================================ rows

  /**
   * Replaces all rows with `rows`. Closes the editor, clears the edit state (changes to save),
   * the undo history and the selection, and scrolls to the top; notes and formats of rows whose
   * ids are still there stay. Fires `rowDataChanged` and `historyChanged`.
   */
  setRowData(rows: T[]): void {
    this.core.data.setRowData(rows);
  }

  /**
   * The current row objects, in data order, including those added and edited.
   * `options.includeDeleted` (false when left out) keeps the rows marked deleted too.
   */
  getRowData(options: { includeDeleted?: boolean } = {}): T[] {
    return this.core.rows.getData(options.includeDeleted ?? false);
  }

  /**
   * The row objects in display order (after filter, sort and grouping), every page. Group rows
   * and rows still loading are skipped; rows in closed groups are not displayed.
   */
  getDisplayedRows(): T[] {
    return this.core.pipeline.rows.filter((n) => !n.group && !n.loading).map((n) => n.data);
  }

  /**
   * The number of rows displayed after filter, sort and grouping, on every page: group rows
   * count, rows in closed groups do not.
   */
  getDisplayedRowCount(): number {
    return this.core.pipeline.rows.length;
  }

  /**
   * The row node of an id (data rows, deleted ones included), or undefined. The node holds the
   * row object (`data`), its state (`added`, `changed`, `deleted`) and its tree links.
   */
  getNode(id: string | number): RowNode<T> | undefined {
    return this.core.rows.get(String(id));
  }

  /**
   * The row node at a display index of the rows on screen (the current page with
   * `pagination`), group rows included, or undefined past the end.
   */
  getNodeAt(rowIndex: number): RowNode<T> | undefined {
    return this.core.display.rows[rowIndex];
  }

  // ------------------------------------------------------------ hidden rows

  /**
   * Hides rows by id without filtering them: they leave the view (with their tree children)
   * but stay in the data, in `getRowData()` and in the changes, and the filter state is not
   * touched. Exports leave them out unless `includeHiddenRows`. Not saved in `getState()`.
   * Unknown ids are skipped. Client-side rows only (not with a `dataSource`). Fires
   * `hiddenRowsChanged` when something changed.
   */
  hideRows(ids: Array<string | number>): void {
    this.core.view.setRowsHidden(ids, true);
  }

  /**
   * Shows rows hidden by `hideRows`; without ids, every hidden row. Fires `hiddenRowsChanged`
   * when something changed.
   */
  showRows(ids?: Array<string | number>): void {
    this.core.view.setRowsHidden(ids, false);
  }

  /** Ids of the rows hidden by `hideRows`, as strings. */
  getHiddenRows(): string[] {
    return [...this.core.view.hiddenRows];
  }

  /** Whether `hideRows` hid the row with this id (rows filtered out do not count). */
  isRowHidden(id: string | number): boolean {
    return this.core.view.hiddenRows.has(String(id));
  }

  // ------------------------------------------------------------ adding, deleting and moving rows

  /**
   * Adds rows marked `added` and returns their nodes. Without `index` they go where
   * `newRowPosition` says (after the focused row when left out, else at the top of the page
   * shown); `index: -1` appends; `parentId` adds tree children. `focus` (true when left out)
   * focuses the first new row. Undoable. Fires `beforeRowsAdd` (cancelable: no rows are added)
   * and `rowsAdded`.
   */
  addRows(
    rows: T[],
    options: { index?: number; parentId?: string | number; focus?: boolean } = {},
  ): RowNode<T>[] {
    return this.core.data.addRows(rows, options);
  }

  /**
   * Marks rows deleted (struck through until `commitChanges`); unsaved new rows go away at once.
   * `target` takes ids, row objects or nodes; without it, the selected rows, or the rows of the
   * selected range. Undoable. Returns the nodes deleted. Fires `beforeRowsDelete` (cancelable)
   * and `rowsDeleted`.
   */
  deleteRows(target?: RowRef<T>[]): RowNode<T>[] {
    return this.core.data.deleteRows(target);
  }

  /**
   * Moves rows (ids, row objects or nodes) before or after a target row, or inside it as its
   * last children (tree data); `position` defaults to `'after'`. Undoable. Fires
   * `beforeRowMove` (cancelable) and `rowsMoved`. Returns false when nothing moved: rows are
   * sorted, grouped or come from a data source, the target is one of the moved rows (or inside
   * one), or `beforeRowMove` was canceled.
   */
  moveRows(rows: RowRef<T>[], target: RowRef<T>, position: RowDropPosition = 'after'): boolean {
    const { data } = this.core;
    const to = data.resolve([target])[0];
    return to ? data.moveRows(data.resolve(rows), to, position) : false;
  }

  /**
   * Moves the focused row (with the selected rows when it is one of them) one place up or
   * down among its siblings, or to the top or bottom of them, as a row drag would: one undo
   * step, `beforeRowMove` and `rowsMoved` fire, and the move is read out. Alt+Shift+Up / Down
   * when a column has `rowDrag`. False when the rows cannot move (sorted, grouped, server rows,
   * already first or last).
   */
  moveFocusedRows(direction: 'up' | 'down' | 'top' | 'bottom'): boolean {
    return this.core.data.moveFocusedRows(direction);
  }

  /**
   * Lets rows dragged by their handle (`column.rowDrag`) be dropped on another grid (they
   * move there; with `copy` they are copied) or on any element (`onDrop` gets them).
   * Returns a function that removes the target. On the other grid, `beforeRowsAdd` and
   * `rowsAdded` fire for the rows it takes.
   */
  addRowDropTarget(
    target: AnyGrid | HTMLElement,
    options: RowDropTargetOptions<T> = {},
  ): () => void {
    const other = target instanceof Grid ? target.core : undefined;
    return this.core.rowDrag.addTarget({
      el: other ? other.root : (target as HTMLElement),
      grid: other,
      options,
    });
  }

  /**
   * Like `deleteRows`, but asks first: the `confirmDelete` option when set, else
   * `window.confirm` with `localeText.confirmDelete`. Resolves to the nodes deleted (`[]` when
   * there was nothing to delete or the answer was no).
   */
  async confirmDeleteRows(target?: RowRef<T>[]): Promise<RowNode<T>[]> {
    const { core } = this;
    const nodes = target ? core.data.resolve(target) : this.targetForDelete();
    if (!nodes.length) return [];
    const rows = nodes.map((n) => n.data);
    const ok = core.opts.confirmDelete
      ? await core.opts.confirmDelete(rows)
      : window.confirm(core.text('confirmDelete', { count: rows.length }));
    return ok ? core.data.deleteRows(nodes) : [];
  }

  private targetForDelete(): RowNode<T>[] {
    const selected = this.core.select.selectedNodes();
    if (selected.length) return selected;
    const r = this.core.selection.range;
    if (!r) return [];
    return this.core.display.rows.slice(r.startRow, r.endRow + 1).filter((n) => !n.group);
  }

  /**
   * Brings back rows marked deleted: `target` (ids, row objects or nodes), else the selected
   * rows or the rows of the selected range. Rows not marked deleted are skipped. Fires
   * `rowsRestored`.
   */
  restoreRows(target?: RowRef<T>[]): void {
    this.core.data.restoreRows(target);
  }

  // ------------------------------------------------------------ cell values

  /**
   * The value of a cell, as the column reads it: `valueGetter`, `field` or the result of its
   * formula. Undefined for an unknown row or column.
   */
  getValue(rowId: string | number, colId: string): unknown {
    return this.core.data.getValue(rowId, colId);
  }

  /**
   * Sets a cell's value as an edit: tracked as a change, undoable, checked by the column's
   * rules. Unknown rows or columns are skipped. Fires `beforeCellValueChange` (cancelable),
   * `cellValueChanged` and `cellValuesChanged` with `source: 'api'`.
   */
  setValue(rowId: string | number, colId: string, value: unknown): void {
    this.core.data.setValue(rowId, colId, value);
  }

  /**
   * Changes several fields of a row (`values`, by field name) as one undo step. Fires
   * `beforeCellValueChange` and `cellValuesChanged` once, and `cellValueChanged` per field.
   */
  updateRow(rowId: string | number, values: Partial<T>): void {
    this.core.data.updateRow(rowId, values);
  }

  // ------------------------------------------------------------ server pushes and collaboration

  /**
   * Applies data pushed by the server: rows to add (`add`, at `addIndex`), partial rows to
   * update (found by `getRowId`), rows to remove. Not the user's work: row states, the undo
   * history and the changes to save stay as they were, and no `cellValueChanged` fires. Fields
   * the user changed keep the local value; when the server changed one to another value the
   * cell is marked as a conflict (`cellConflict`). Sorting, filters, groups and totals follow.
   * `options.flash` lights up the changed cells and added rows (when left out, as
   * `flashChanges` and the columns' `flash` say). Returns `{ added, updated, removed, notFound }`.
   * Fires `rowsRemoved`, `cellConflict` and `transactionApplied`. Client-side rows; with a
   * `dataSource`, use `applyServerTransaction`.
   */
  applyTransaction(tx: RowTransaction<T>, options?: TransactionOptions): TransactionResult<T> {
    return this.core.transactions.apply(tx, options);
  }

  /**
   * Applies cell values someone else changed (from your WebSocket, CRDT or BroadcastChannel)
   * like `applyTransaction` updates: not counted as the user's changes, not undoable, and the
   * user's unsaved values win and are marked as conflicts. An editor that is open stays open;
   * a value that lands under it is marked as a conflict too, or, when the user has not typed
   * yet, kept and not written back over. Each change names `rowId`, `colId` (a column with a
   * top-level `field`) and `value`. Returns `{ updated, conflicts, skipped }`. Fires
   * `cellConflict` and `transactionApplied`.
   */
  applyRemoteChanges(
    changes: RemoteCellChange[],
    options?: TransactionOptions,
  ): RemoteChangeResult<T> {
    return this.core.transactions.applyCells(changes, options);
  }

  /**
   * Shows where other people are: their cell outlined in their color with their name, or
   * their row tinted (`editing: true` draws it dashed). A user without `color` gets one
   * picked from their `id`. Replaces the previous list; pass `[]` to clear it.
   */
  setPresence(users: PresenceUser[]): void {
    this.core.presence.set(users);
  }

  /** The users given to `setPresence`, as copies, each with the color it was drawn in. */
  getPresence(): PresenceUser[] {
    return this.core.presence.all.map((u) => ({ ...u }));
  }

  // ------------------------------------------------------------ refreshing

  /**
   * Redraws cells without recomputing rows: formula results, cell texts and group totals are
   * worked out again. Use after changing row objects in place. Sort, filter and grouping stay
   * as they were: call `refresh()` for those.
   */
  refreshCells(): void {
    this.core.columns.clearFormulaResults();
    this.core.view.forgetText();
    this.core.view.recalcAggregates();
    this.core.renderer.invalidate();
  }

  /**
   * Recomputes filter, sort and grouping, then redraws. Use after changing row objects in
   * place when the change may move rows.
   */
  refresh(): void {
    this.core.view.forgetText();
    this.core.renderer.refresh();
  }

  /**
   * Lights cells up for a moment, as `flashChanges` does after a change: every cell of the
   * given rows (by id) and columns (by id); every row of the page shown, or every data column
   * shown, when left out. Needs the `flash` module.
   */
  flashCells(options: { rows?: Array<string | number>; columns?: string[] } = {}): void {
    const { core } = this;
    const nodes = options.rows
      ? options.rows.map((id) => core.viewRows.get(String(id))).filter((n) => !!n)
      : core.display.rows.filter((n) => !n.group);
    const cols =
      options.columns ?? core.columns.displayed.filter((c) => c.isData).map((c) => c.colId);
    for (const node of nodes) for (const colId of cols) core.flash.mark(node!, colId);
  }

  // ------------------------------------------------------------ notes

  /**
   * Sets the note of a cell; null or blank text deletes it. Undoable; emits `noteChanged`.
   * Notes belong to the row id and column id, not to a position.
   */
  setNote(rowId: string | number, colId: string, text: string | null): void {
    this.core.notes.set([{ rowId: String(rowId), colId, text }], 'api');
  }

  /** The note of a cell (by row id and column id), or null when it has none. */
  getNote(rowId: string | number, colId: string): string | null {
    return this.core.notes.get(String(rowId), colId);
  }

  /**
   * Every note of the rows the grid has, as `{ rowId, colId, text }`, e.g. to save them with
   * the data and give them back with `setNote`.
   */
  getNotes(): CellNote[] {
    return this.core.notes.list();
  }

  /**
   * Opens the note editor on a cell (the focused one by default), as "Add note" in the cell
   * menu does. Returns false when the cell is not shown. Works without `notes: true`. Needs
   * the `noteEditor` module.
   */
  openNoteEditor(rowId?: string | number, colId?: string): boolean {
    const { core } = this;
    const f = core.selection.focus;
    const id = rowId !== undefined ? String(rowId) : f ? core.display.rows[f.rowIndex]?.id : '';
    const col = colId ?? (f ? core.columns.displayed[f.colIndex]?.colId : '');
    return !!id && !!col && core.feature('noteEditor').open(id, col);
  }

  // ------------------------------------------------------------ cell formats

  /**
   * Formats cells: a list of `{ rowId, colId }`, or a range of display positions. In the
   * format a value sets that part, null removes it and a missing key keeps it; `null` for the
   * whole format clears it. One undo step; emits `cellFormatChanged`.
   */
  setCellFormat(cells: CellRef[] | CellRange, format: CellFormatPatch | null): void {
    const { formats } = this.core;
    const list = Array.isArray(cells)
      ? cells.map((c) => ({ rowId: String(c.rowId), colId: c.colId }))
      : formats.cellsIn(cells);
    formats.set(list, format, 'api');
  }

  /** The format of a cell (by row id and column id), or null when it has none. */
  getCellFormat(rowId: string | number, colId: string): CellFormat | null {
    return this.core.formats.get(String(rowId), colId);
  }

  /**
   * Every cell format of the rows the grid has, as `{ rowId, colId, format }`, e.g. to save
   * them with the data.
   */
  getCellFormats(): CellFormatEntry[] {
    return this.core.formats.list();
  }

  // ------------------------------------------------------------ protection

  /**
   * Protects the sheet, as Excel's Protect Sheet: the user can then change only cells whose
   * format has `locked: false`, and do what the `allow…` flags allow. A `password` is kept
   * as a salted SHA-512 hash only (about half a second to work out). Starts a new undo list.
   * Emits `protectionChanged`.
   */
  protectSheet(protection?: SheetProtection): void {
    this.core.protection.protect(protection ?? {});
  }

  /**
   * Takes the protection off and returns true. False, and the sheet stays protected, when it
   * has a password and `password` is not it. Emits `protectionChanged`.
   */
  unprotectSheet(password?: string): boolean {
    return this.core.protection.unprotect(password);
  }

  /** True while the sheet is protected (`protectSheet`, or the `protection` option). */
  isSheetProtected(): boolean {
    return this.core.protection.active;
  }

  /** The protection's flags and password hash (never the password), or null when off. */
  getSheetProtection(): SheetProtection | null {
    return this.core.protection.get();
  }

  // ------------------------------------------------------------ menus

  /**
   * Opens a menu in the grid's style at viewport coordinates, e.g. from a
   * `cellContextMenu` handler: `grid.openMenu(items, { x: e.event.clientX, y: e.event.clientY })`.
   * A menu already open closes first. Choosing an item fires `menuItemClick`, then runs its
   * action.
   */
  openMenu(items: MenuItem[], at: { x: number; y: number }): void {
    this.core.menu.open(items, at.x, at.y);
  }

  /**
   * Opens a column's header menu (its items as `headerMenu` sets them), below its header
   * unless `at` (viewport coordinates) is given. Unknown columns are skipped.
   */
  openHeaderMenu(colId: string, at?: { x: number; y: number }): void {
    const col = this.core.columns.get(colId);
    if (!col) return;
    let pos = at;
    if (!pos) {
      const cell = this.core.frame.header.el.querySelector<HTMLElement>(
        `.gn-header-leaf[data-col-id="${cssEscape(colId)}"]`,
      );
      const r = cell?.getBoundingClientRect();
      pos = r ? { x: r.left, y: r.bottom } : { x: 0, y: 0 };
    }
    this.core.menu.open(resolveHeaderMenu(this.core, col), pos.x, pos.y);
  }

  /** Closes the menu that is open (`openMenu`, a header menu or the cell menu), if any. */
  closeMenu(): void {
    this.core.menu.close();
  }

  /**
   * Opens a column's filter popup, under its header, or at `at` (viewport coordinates).
   * Unknown columns are skipped. Needs the `filterMenu` module.
   */
  openFilterMenu(colId: string, at?: { x: number; y: number }): void {
    const col = this.core.columns.get(colId);
    if (col) this.core.feature('filterMenu').open(col, at);
  }

  /** Closes the filter popup, if one is open. Does nothing without the `filterMenu` module. */
  closeFilterMenu(): void {
    this.core.maybe('filterMenu')?.close();
  }

  // ================================================================ forms, validation, saving

  /**
   * Opens a dialog to edit a row (or add one, without `rowId`). Resolves with the saved row,
   * or `null` when cancelled (or refused by `beforeRowForm` / `beforeRowsAdd`). Saving waits
   * for the `asyncValidator` answers and writes one undo step. `focus` names the field the
   * keyboard starts in; `layout` replaces the `form` option for this form. An unknown `rowId`
   * resolves to `null` at once. Fires `beforeRowForm` (cancelable), `rowFormOpen`,
   * `rowFormSaved` and `rowFormClose`. Needs the `rowForm` module.
   */
  openRowForm(rowId?: string | number | null, options: RowFormOptions<T> = {}): Promise<T | null> {
    const node =
      rowId === undefined || rowId === null ? null : (this.core.rows.get(String(rowId)) ?? null);
    if (rowId !== undefined && rowId !== null && !node) return Promise.resolve(null);
    return this.core.feature('rowForm').open(node, options);
  }

  /**
   * Checks a row object (e.g. from your own form) with the columns' rules (`required`,
   * `validator`, …), without touching the grid. Returns the messages by column id: an empty
   * object means valid.
   */
  validateRow(row: T): Record<string, string> {
    return this.core.edits.validateRow(row);
  }

  /**
   * Checks every row, or with `onlyChanged` only the rows added or changed, marks the invalid
   * cells and returns the errors. `focus` (true when left out) moves the focus to the first
   * invalid cell. Answers of `asyncValidator` still pending are not in the result: see
   * `validateAsync`.
   */
  validate(options: { onlyChanged?: boolean; focus?: boolean } = {}): ValidationError[] {
    return this.core.edits.validateAll(options);
  }

  /**
   * Like `validate`, but waits for `asyncValidator` answers first, so the result includes
   * them. Resolves with the errors. `save()` does this itself.
   */
  async validateAsync(
    options: { onlyChanged?: boolean; focus?: boolean } = {},
  ): Promise<ValidationError[]> {
    const { edits } = this.core;
    edits.validateAll({ ...options, focus: false });
    await edits.async.settle();
    return edits.validateAll(options);
  }

  /** True while an `asyncValidator` is still waiting for its answer. */
  get isValidating(): boolean {
    return this.core.edits.async.busy;
  }

  /**
   * Validates the changed rows (waiting for `asyncValidator` answers), sends the changes to
   * `handler` (or the `onSave` option) and commits on success. Server errors returned by the
   * handler mark their cells and nothing is committed. The focus goes to the first cell that
   * stopped the save, with its message in a tooltip, and on to the next one each time the user
   * corrects one (not with `options.focus: false`).
   * `options.validate: false` skips the checks. Resolves with `{ ok, saved, errors, reason }`; a save while one is running
   * resolves `ok: false` at once. Throws without a handler or `onSave`. Fires `beforeSave`
   * (cancelable), `saveStart` and `saveEnd`, and `changesCommitted` on success.
   */
  save(
    handler?: SaveHandler<T>,
    options: { validate?: boolean; focus?: boolean } = {},
  ): Promise<SaveResult> {
    return this.core.saver.save(handler, options);
  }

  /**
   * Shows the errors of a save that does not go through `save()`: marks the cells until they
   * are edited or checked again, and (unless `focus` is false) moves the focus and the keyboard
   * to the first one whose row is displayed, with its message in a tooltip, and on to the next
   * one each time the user corrects one. An error without
   * `colId` is about the whole row and shows on its first cell.
   */
  showErrors(errors: readonly CellError[], options: { focus?: boolean } = {}): void {
    if (this.core.edits.showErrors(errors, options.focus !== false)) this.focus();
  }

  /**
   * Shakes the grid for a moment, as it does itself when an action is refused
   * (`shakeOnRefusal`): for an action that your own code refuses, such as one stopped in a
   * `before…` event.
   */
  shake(): void {
    this.core.frame.shake();
  }

  /** True while `save()` waits for its handler (or for `asyncValidator` answers before it). */
  get isSaving(): boolean {
    return this.core.saver.isSaving;
  }

  // ------------------------------------------------------------ loading overlay

  /**
   * Shows a spinner over the body, with `localeText.loading` or the text given, and marks the
   * grid `aria-busy`; `false` hides it. The header stays usable. Same as the `loading` option.
   */
  setLoading(on: boolean | string): void {
    this.core.opts.loading = on;
    this.core.frame.setLoading(on);
  }

  /** True while the loading overlay shows (`setLoading`, or the `loading` option). */
  get isLoading(): boolean {
    return this.core.frame.isLoading;
  }

  // ------------------------------------------------------------ change tracking

  /**
   * The rows added, changed and deleted since the last commit, as `{ added, changed, deleted }`
   * lists of row objects.
   */
  getChanges(): ChangeSet<T> {
    return this.core.rows.getChanges();
  }

  /**
   * The changed rows as one list for a save request, each row object with `_status` `I`
   * (added), `U` (changed) or `D` (deleted).
   */
  getSaveData(): SaveRow<T>[] {
    return this.core.rows.getSaveData();
  }

  /** True when rows were added, changed or deleted since the last commit. */
  hasChanges(): boolean {
    return this.core.rows.hasChanges();
  }

  /**
   * Accepts all changes: added and changed rows become plain rows, deleted ones go, and the
   * undo history is cleared. Call it after a successful save if you don't use `save()`. With
   * a `dataSource` the rows load again. Fires `changesCommitted` and `historyChanged`.
   */
  commitChanges(): void {
    this.core.data.commit();
  }

  /**
   * Throws away all changes since the last commit: edited values go back, added rows go,
   * deleted rows come back, and the undo history is cleared. Fires `changesReverted` and
   * `historyChanged`.
   */
  revertChanges(): void {
    this.core.data.revert();
  }

  // ================================================================ editing

  /**
   * Opens the editor on a cell, by display row index and column index (the focused cell when
   * left out). Returns false when the cell cannot be edited (read-only, locked, or
   * `beforeEdit` was canceled). Fires `beforeEdit` (cancelable) and `editStart`.
   */
  startEditing(rowIndex?: number, colIndex?: number): boolean {
    return this.core.editing.start(rowIndex, colIndex);
  }

  /**
   * Closes the editor, writing its value, or with `cancel` (false when left out) dropping it.
   * Returns false when the value is invalid (the editor stays open). Fires `editStop`, and the
   * value events of `setValue` with `source: 'edit'` when a value is written.
   */
  stopEditing(cancel = false): boolean {
    return this.core.editing.stop(cancel);
  }

  /** True while a cell editor is open. */
  get isEditing(): boolean {
    return !!this.core.editing.current;
  }

  /**
   * Full-row editing: opens editors in every editable cell of a row, the keyboard in `colId`
   * (or the first one). Works whatever `editType` is. Another row being edited is saved
   * first. Returns false when the row is not shown, has no editable cell, or the other row
   * could not be saved. Fires `rowEditStart`.
   */
  startRowEdit(rowId: string | number, colId?: string): boolean {
    const { core } = this;
    const node = core.rows.get(String(rowId));
    const ri = node ? core.view.reveal(node) : -1;
    if (ri < 0) return false;
    const ci = colId ? core.columns.displayed.findIndex((c) => c.colId === colId) : -1;
    return core.editing.startRow(ri, ci);
  }

  /**
   * Saves the row being edited (one undo step) after checking it, or with `cancel` (false
   * when left out) drops its values. Returns false when it is invalid: it stays open with the
   * invalid cells marked. Fires `rowEditStop`.
   */
  stopRowEdit(cancel = false): boolean {
    return this.core.editing.stopRow(cancel);
  }

  /** True while a row is open in full-row editing. */
  get isRowEditing(): boolean {
    return !!this.core.editing.rowSession;
  }

  // ------------------------------------------------------------ undo

  /**
   * Undoes the last change (an edit, paste, fill, row add, delete or move, note, format, or
   * view change from `ask`), after closing an open editor. Nothing happens when there is
   * nothing to undo. Fires the events of the change it reverses (values with
   * `source: 'undo'`) and `historyChanged`.
   */
  undo(): void {
    this.core.edits.undo();
  }

  /**
   * Does again the last change undone. Fires the events of that change (values with
   * `source: 'redo'`) and `historyChanged`.
   */
  redo(): void {
    this.core.edits.redo();
  }

  /** True when there is a change to undo. `historyChanged` fires when it changes. */
  get canUndo(): boolean {
    return this.core.history.canUndo;
  }

  /** True when there is an undone change to do again. `historyChanged` fires when it changes. */
  get canRedo(): boolean {
    return this.core.history.canRedo;
  }

  // ------------------------------------------------------------ clearing and filling

  /**
   * Clears the values in the selected range, as the Delete key does: one undo step, read-only
   * and locked cells are skipped. Fires the value events with `source: 'clear'`, and
   * `protectionBlocked` when a locked cell was in the range.
   */
  clearRange(): void {
    this.core.edits.clearRange();
  }

  /**
   * Excel's Fill Down: copies the top row of the selected range into the rows below it (with
   * one row selected, the row above into it). Typed formulas move their relative references.
   * One undo step; false when there is nothing to copy. Ctrl+D in spreadsheet mode. Fires
   * `beforeFill` (cancelable) and `fill`.
   */
  fillDown(): boolean {
    return this.core.edits.fillAlong('down');
  }

  /**
   * Excel's Fill Right, as `fillDown` from the left column. Ctrl+R in spreadsheet mode. False
   * when there is nothing to copy.
   */
  fillRight(): boolean {
    return this.core.edits.fillAlong('right');
  }

  /**
   * Fill Series, the fill handle's work without a drag: the leading rows of the selected range
   * that hold values continue their series (numbers, dates, "Item 1") or formulas into the
   * rest of the range. `'right'` fills from the leading columns; by default down when the
   * range is at least as tall as it is wide. One undo step (`beforeFill` and `fill` fire);
   * false when there is nothing to fill. The `fillSeries` key action (no keys by default) and
   * the cell menu's "Fill series" item run it.
   */
  fillSeries(direction?: 'down' | 'right'): boolean {
    return this.core.edits.fillSeries(direction);
  }

  // ------------------------------------------------------------ clipboard

  /**
   * Pastes tab-separated text at the selection. A single value fills the whole range. `html`,
   * the clipboard's HTML, when its cells hold the same texts, gives the cells its formats (and
   * runs of rich text to columns with `richText`) when `pasteFormats` is on, and its merged
   * areas when `pasteMerges` is on; reading it needs the `clipboardHtml` module (without it
   * the text alone is pasted). One undo step. Fires `beforePaste` (cancelable), `paste` and the
   * value events with `source: 'paste'`.
   */
  pasteText(text: string, html?: string | null): void {
    this.core.clipboard.paste(text, html ?? null);
  }

  /**
   * The selected range as tab-separated text, as a copy puts it on the clipboard ('' without
   * a selection).
   */
  getSelectionText(): string {
    return this.core.clipboard.getSelectionText();
  }

  /**
   * The selected range as the HTML table a copy puts beside the text: cell formats, number
   * formats as Excel reads them, merged areas as `colspan` / `rowspan`. '' without a
   * selection. Needs the `clipboardHtml` module.
   */
  getSelectionHtml(): string {
    return this.core.clipboard.getSelectionHtml();
  }

  /**
   * Copies the selected range to the system clipboard, as Ctrl+C does: for a cell context menu.
   * With `cut` (false when left out) the range is cleared too. The HTML table goes along when
   * the grid has the `clipboardHtml` module. Resolves to the copied text ('' when nothing is
   * selected). Fires `copy`.
   */
  async copySelection(cut = false): Promise<string> {
    return this.core.clipboard.copySelection(cut);
  }

  /**
   * Pastes the system clipboard at the selection, as Ctrl+V does. The browser may ask the user
   * first; when it refuses (or has no clipboard access, e.g. on plain http), the grid's own last
   * copy is pasted. Resolves to false when there was nothing to paste.
   */
  async pasteFromClipboard(): Promise<boolean> {
    return this.core.clipboard.pasteFromSystem();
  }

  // ================================================================ import

  /**
   * Reads a CSV / TSV / .xlsx file (first sheet) and adds its rows, matching file headers to
   * column headers, ids or fields. The rows are tracked as changes; `options.mode` appends
   * (when left out), replaces or updates rows: see `ImportOptions`. Resolves with what was
   * imported. Fires `beforeImport` (cancelable), `imported`, and the events of the rows added
   * or changed. Needs the `import` module, and the `excel` module for .xlsx files.
   */
  importFile(file: Blob & { name?: string }, options: ImportOptions = {}): Promise<ImportResult> {
    return this.core.feature('import').file(file, options);
  }

  /**
   * Imports rows of cells (e.g. from `parseDelimited` or your own reader), the first row as
   * headers unless `header: false`, as `importFile` does. Returns what was imported. Fires
   * `beforeImport` (cancelable) and `imported`. Needs the `import` module.
   */
  importRows(table: unknown[][], options: ImportOptions = {}): ImportResult {
    return this.core.feature('import').table(table as never, options);
  }

  /**
   * Opens the browser's file picker (CSV, TSV, text and .xlsx files) and imports the chosen
   * file as `importFile` does. Resolves to null when none was chosen. Needs the `import` module.
   */
  openImportDialog(options: ImportOptions = {}): Promise<ImportResult | null> {
    return this.core.feature('import').pick(options);
  }

  // ================================================================ find and replace

  /**
   * Opens the find bar (Ctrl+F), or find and replace (Ctrl+H) with `options.replace`, and
   * searches for `query` when given. Needs the `find` module.
   */
  openFind(query?: string, options: { replace?: boolean } = {}): void {
    this.core.feature('find').open(!!options.replace, query);
  }

  /**
   * Closes the find bar and clears its highlight. Does nothing without the `find` module.
   */
  closeFind(): void {
    this.core.maybe('find')?.close();
  }

  /**
   * Highlights the cells whose text contains `query` and focuses the first one. Returns them
   * as `{ rowId, colId }`, in order. `options.matchCase` and `options.wholeCell` narrow the
   * search. An empty query clears the highlight. Needs the `find` module.
   */
  find(query: string, options: FindOptions = {}): FindMatch[] {
    return this.core.feature('find').search(query, options);
  }

  /**
   * Moves to the next (`1`, when left out) or previous (`-1`) match of the last search,
   * wrapping round at the ends. Needs the `find` module.
   */
  findNext(dir: 1 | -1 = 1): void {
    this.core.feature('find').step(dir);
  }

  /**
   * Replaces the text of the current match with `replacement`, or of every match with
   * `options.all`. One undo step. Returns the number of cells changed. Fires the value events
   * with `source: 'replace'`, and `protectionBlocked` for a locked cell. Needs the `find`
   * module.
   */
  replace(replacement: string, options: { all?: boolean } = {}): number {
    const f = this.core.feature('find');
    return options.all ? f.replaceAll(replacement) : f.replaceCurrent(replacement) ? 1 : 0;
  }

  // ================================================================ data source

  /**
   * Loads the rows of the `dataSource` again, keeping the scroll position and open groups.
   * `purge: false` keeps the loaded rows on screen until their new answers come (default:
   * placeholders). `route` (group keys) or `parentId` (tree) reloads one level only.
   * False when that level has not loaded, or the grid has no `dataSource`. Fires `rowsLoaded`
   * (or `rowsLoadError`) as the answers come.
   */
  refreshServerRows(
    options: { purge?: boolean; route?: unknown[]; parentId?: string | number } = {},
  ): boolean {
    const { parentId, ...rest } = options;
    return this.core.server.refresh(
      parentId === undefined ? rest : { ...rest, parentId: String(parentId) },
    );
  }

  /**
   * Applies rows the server added, changed or removed to a `dataSource` grid's loaded rows,
   * without loading them again: `add` (at `addIndex`, default the end) and `remove` change
   * the level named by `route` (group keys) or `parentId` (tree), and the rows after them
   * move; `update` works as in `applyTransaction`. Not the user's changes, not undoable.
   * `options.flash` lights the changed cells up. Needs the `serverRows` module.
   */
  applyServerTransaction(
    tx: ServerTransaction<T>,
    options?: TransactionOptions,
  ): ServerTransactionResult<T> {
    return this.core.server.applyTransaction(tx, options);
  }

  /**
   * Loads a row's children again: lazy tree children (`treeData.getChildren`), or with a
   * `dataSource` the children of an open tree or group row (by id). Opens the row when it is
   * closed. Unknown rows are skipped. Fires `childrenLoaded` (or `childrenLoadError`) for lazy
   * tree children, `rowsLoaded` with a `dataSource`.
   */
  refreshChildren(id: string | number): void {
    const { core } = this;
    const key = String(id);
    if (core.server.active) {
      const node = core.rows.get(key) ?? core.server.group(key);
      if (node && !node.expanded && core.canOpen(node)) core.view.toggleNode(node, true);
      else core.server.refreshChildren(key);
      return;
    }
    const node = core.rows.get(key);
    if (!node || node.group) return;
    if (!core.treeLoader.active) return;
    if (!node.children?.length && !node.childrenState && !core.canOpen(node)) return;
    core.treeLoader.refresh(node);
    core.renderer.refresh();
  }

  // ================================================================ pages

  /**
   * Shows a page (from 0), with `pagination: true`; a page past either end shows the first or
   * last one; does nothing without `pagination`. Closes the editor and clears the range
   * selection. Fires `pageChanged`.
   */
  setPage(page: number): void {
    this.core.view.setPage(page);
  }

  /** The current page, from 0 (0 without `pagination`). */
  getPage(): number {
    return this.core.state.page;
  }

  /** The number of pages of displayed rows (1 without `pagination`). */
  getPageCount(): number {
    return this.core.view.pageCount();
  }

  /**
   * Sets the rows per page (whole numbers, at least 1), keeping the first row of the page in
   * view: the page number changes to the one that holds it. Fires `pageChanged`.
   */
  setPageSize(size: number): void {
    this.core.view.setPageSize(size);
  }

  /** The rows per page: the `pageSize` option (100 when not set) or the last `setPageSize`. */
  getPageSize(): number {
    return this.core.state.pageSize;
  }

  // ================================================================ state

  /**
   * The state the user changed (column order, widths, visibility, pinning, sort, filters,
   * grouping, open rows, selection, focus, scroll) as plain JSON, to store and give back to
   * `setState` or the `initialState` option. Pass `parts` (keys of `GridState`) to get fewer.
   * Rows hidden by `hideRows` are not in it.
   */
  getState(parts?: GridStatePart[]): GridState {
    return this.core.stateSvc.get(parts);
  }

  /**
   * Applies a state from `getState`, in one render. Only the parts given change; unknown
   * columns are skipped. Closes the editor first. The events of each part (`sortChanged`,
   * `filterChanged`, …) do not fire; `stateChanged` does, 300 ms later.
   */
  setState(state: GridState): void {
    this.core.stateSvc.apply(state);
  }

  // ================================================================ columns

  /**
   * Replaces the column definitions. User-changed widths stay for columns with the same id.
   * Closes the editor first. Throws when a column needs a module the grid does not have (a
   * `timeline` renderer, formulas worked out by `formulaEngine`). Fires `columnsChanged`.
   */
  setColumns(columns: ColumnDef<T>[]): void {
    for (const name of modulesFor({ columns }))
      if (!this.core.modules.has(name)) throw missingModule(name);
    this.core.cols.setColumns(columns);
  }

  /**
   * A summary of each data column (`colId`, `header`, `width`, `pinned`, `hidden`, `def`):
   * visible ones in display order, then hidden ones and those of closed header groups.
   * Special columns (checkbox, row numbers) are left out.
   */
  getColumns(): ColumnState<T>[] {
    return this.core.cols.getColumns();
  }

  /**
   * The type a column works with: its `type`, else the one `inferTypes` found, else
   * `'text'`. Undefined for an unknown column.
   */
  getColumnType(colId: string): ColumnType | undefined {
    return this.core.columns.get(colId)?.type;
  }

  /**
   * Shows or hides a column. Unknown columns and columns already in that state are skipped.
   * Closes the editor first. Fires `columnVisible`.
   */
  setColumnVisible(colId: string, visible: boolean): void {
    this.core.cols.setVisible(colId, visible);
  }

  /**
   * Pins a column to the `'left'` or `'right'` edge, or unpins it with `null` or undefined.
   * Unknown columns are skipped. Closes the editor first. Fires `columnPinned`.
   */
  setColumnPinned(colId: string, pinned: PinSide | undefined | null): void {
    this.core.cols.setPinned(colId, pinned);
  }

  /**
   * Sets a column's width, brought within its `minWidth` and `maxWidth`. The column then counts
   * as sized by hand: `fitColumns` and `flex` leave it alone. Fires `columnResized`.
   */
  setColumnWidth(colId: string, width: number): void {
    this.core.cols.setWidth(colId, width);
  }

  /**
   * Moves a column to a position in display order (from 0). Fires `beforeColumnMove`
   * (cancelable) and `columnMoved`, whose `toIndex` is where the column ended up.
   */
  moveColumn(colId: string, toIndex: number): void {
    this.core.cols.move(colId, toIndex);
  }

  /**
   * Fits columns (all when `colIds` is left out) to their content: header, footer and the
   * first 200 rows displayed. `options.fill` overrides the `autoSizeFill` option for this
   * call. Fires `columnResized` for each column that changed.
   */
  autoSizeColumns(colIds?: string[], options?: { fill?: boolean }): void {
    this.core.cols.autoSize(colIds, options?.fill);
  }

  // ------------------------------------------------------------ header groups

  /**
   * Opens or closes a collapsible header group (one whose children have `columnGroupShow`),
   * by its `groupId` (its header when it has no `groupId`). Unknown groups, and groups
   * already in that state, are skipped. Fires `columnGroupOpened`.
   */
  setColumnGroupOpened(groupId: string, open: boolean): void {
    this.core.cols.setGroupOpened(groupId, open);
  }

  /** Whether a collapsible header group is open; undefined when there is no such group. */
  isColumnGroupOpened(groupId: string): boolean | undefined {
    return this.core.columns.isGroupOpen(groupId);
  }

  // ------------------------------------------------------------ inserting and removing

  /**
   * Inserts a column to the left or right of `colId` (`side` defaults to `'right'`), as a
   * sheet's Insert Column: later columns move one letter on and formulas pointing at them
   * follow (in this grid and in linked workbook sheets). Without `def.field` the column gets a
   * free field (`col1`…) and `spreadsheet.newColumn`'s definition. Returns the new column's
   * id, or null. Fires `columnInserted` and `columnsChanged`. Needs the `sheet` module.
   */
  insertColumn(
    colId: string,
    side: 'left' | 'right' = 'right',
    def: Partial<ColumnDef<T>> = {},
  ): string | null {
    return this.core.feature('sheet').insertColumn(colId, side, def);
  }

  /**
   * Deletes a column definition, as a sheet's Delete Column: formulas pointing at it give
   * `#REF!`, later ones move one letter back. The values stay in the row objects. Returns
   * false for an unknown column. Fires `columnRemoved` and `columnsChanged`. Needs the `sheet`
   * module.
   */
  removeColumn(colId: string): boolean {
    return this.core.feature('sheet').removeColumn(colId);
  }

  /**
   * Inserts a row above or below another (`side` defaults to `'below'`), as a sheet's Insert
   * Row: a new row (`I`, as `addRows`) whose object is `data`, else `spreadsheet.newRow()`,
   * else `{}`. References to the rows after it move one row on; a merged area across the place
   * takes it in. One undo step. Returns the new row node, or null. Fires `beforeRowsAdd`
   * (cancelable) and `rowsAdded`. Needs the `sheet` module.
   */
  insertRow(
    rowId: string | number,
    side: 'above' | 'below' = 'below',
    data?: T,
  ): RowNode<T> | null {
    return this.core.feature('sheet').insertRow(rowId, side, data);
  }

  /**
   * Inserts several rows above or below another, as `insertRow` does one: `rows` is how many
   * (1 when left out; each `spreadsheet.newRow()`, else `{}`) or their objects. One undo
   * step. Returns the new row nodes (none when the row is unknown or a group row, or
   * `beforeRowsAdd` cancelled). Fires `beforeRowsAdd` and `rowsAdded`. Needs the `sheet` module.
   */
  insertRows(
    rowId: string | number,
    side: 'above' | 'below' = 'below',
    rows: number | T[] = 1,
  ): RowNode<T>[] {
    return this.core.feature('sheet').insertRows(rowId, side, rows);
  }

  // ================================================================ spreadsheet

  /**
   * Defines a named range or constant for formulas (`'C1:C20'`, `'Sheet2!$A$1:$B$5'`,
   * `'0.1'`); null removes it. Names are matched in any case; the formulas that use it are
   * worked out again. Throws for a name that is not valid. Same as the `names` option.
   */
  defineName(name: string, formula: string | null): void {
    this.core.sheetSvc.defineName(name, formula);
  }

  /**
   * The named ranges and constants of this grid (`names` option and `defineName`), by name.
   * A copy. Names of a workbook the grid is a sheet of are not in it.
   */
  getNames(): Record<string, string> {
    return { ...this.core.opts.names };
  }

  /**
   * Merges a range (default: the selected one) into one cell; merged areas it touches are
   * taken in. One undo step. Returns false for a single cell, a range across a pinned edge or
   * over group rows. Fires `mergedCellsChanged`.
   */
  mergeCells(range: CellRange | null = this.core.selection.range): boolean {
    return range ? this.core.sheetSvc.merge(range) : false;
  }

  /**
   * Unmerges the merged areas a range (default: the selected one) touches. One undo step.
   * Returns false when it touched none. Fires `mergedCellsChanged`.
   */
  unmergeCells(range: CellRange | null = this.core.selection.range): boolean {
    return range ? this.core.sheetSvc.unmerge(range) : false;
  }

  /**
   * The merged areas (`mergeCells` option, plus what users merged), each as its top-left
   * cell's `rowId` and `colId` with `rowSpan`, `colSpan` and the ids of the rows covered.
   */
  getMergedCells(): MergeArea[] {
    return this.core.sheetSvc.getMerges();
  }

  /** Replaces every merged area (`[]` removes them all). Fires `mergedCellsChanged`. */
  setMergedCells(merges: MergeArea[]): void {
    this.core.sheetSvc.setMerges(merges);
  }

  /**
   * Freezes the first `rows` rows and `columns` data columns; null unfreezes. With a cell
   * (`{ rowIndex, colIndex }` in display order), freezes the rows above and the columns to its
   * left, as Excel's Freeze Panes. Same as the `freeze` option. Fires `freezeChanged`.
   */
  freezePanes(freeze: FreezePanes | { rowIndex: number; colIndex: number } | null): void {
    if (freeze && 'rowIndex' in freeze)
      this.core.sheetSvc.freezeAt(freeze.rowIndex, freeze.colIndex);
    else this.core.sheetSvc.setFreeze(freeze);
  }

  /** The frozen rows and columns, as `{ rows, columns }` (both 0 when nothing is frozen). */
  getFreeze(): Required<FreezePanes> {
    return this.core.sheetSvc.freeze;
  }

  // ================================================================ sort and filter

  /**
   * Sorts by a list of `{ colId, dir }` (`'asc'` or `'desc'`), the first item first; `[]`
   * removes the sort. Unknown columns are dropped. Goes back to the first page. Fires
   * `beforeSort` (cancelable; it may change the list) and `sortChanged`.
   */
  setSortModel(sort: SortItem[]): void {
    this.core.view.setSort(sort);
  }

  /** The current sort, as a copy of the `{ colId, dir }` list. */
  getSortModel(): SortItem[] {
    return this.core.view.getSort();
  }

  /**
   * Replaces every column filter with `filter`, a condition per column id (`{ op, value }`,
   * or `and` / `or` with `conditions`); `{}` clears them. The quick filter and the advanced
   * filter stay. Goes back to the first page. Fires `beforeFilter` (cancelable) and
   * `filterChanged`.
   */
  setFilterModel(filter: FilterModel): void {
    this.core.view.setFilter(filter);
  }

  /** The column filters, as a copy: a condition per column id. */
  getFilterModel(): FilterModel {
    return this.core.view.getFilter();
  }

  /**
   * Sets or clears (`null`) one column's filter; the other columns' filters stay. Fires
   * `beforeFilter` (cancelable) and `filterChanged`.
   */
  setColumnFilter(colId: string, cond: FilterCondition | null): void {
    this.core.view.setColumnFilter(colId, cond);
  }

  /**
   * Filters on any visible column: a row passes when each space-separated word is in one of
   * its cells' texts. `''` clears it. Fires `beforeFilter` (cancelable) and `filterChanged`.
   */
  setQuickFilter(text: string): void {
    this.core.view.setQuickFilter(text);
  }

  /**
   * Sets or clears (`null`) the cross-column filter: conditions on any columns joined by
   * `and` / `or`, with nested groups. Rows must pass it and the column filters. Fires
   * `beforeFilter` (cancelable) and `filterChanged`.
   */
  setAdvancedFilter(model: AdvancedFilter | null): void {
    this.core.view.setAdvancedFilter(model);
  }

  /** The cross-column filter, or null. A copy: change it and pass it to `setAdvancedFilter`. */
  getAdvancedFilter(): AdvancedFilter | null {
    return this.core.view.getAdvancedFilter();
  }

  /**
   * Opens the filter builder: a dialog to edit the cross-column filter (`setAdvancedFilter`).
   * Needs the `filterBuilder` module.
   */
  openFilterBuilder(): void {
    this.core.feature('filterBuilder').open();
  }

  /** Closes the filter builder without applying it. Does nothing without its module. */
  closeFilterBuilder(): void {
    this.core.maybe('filterBuilder')?.close();
  }

  // ================================================================ charts

  /**
   * Charts a range (`options.range`, else the selected cells): a first text column names the
   * rows, number columns become series. Opens a panel over the grid, or draws into
   * `container`. The chart follows edits of its cells. Returns a handle (`setType`,
   * `setRange`, `setSeries`, `toSvg`, `toPng`, `close`, …), or null when there is no range.
   * Needs the `charts` module.
   */
  openChart(options: RangeChartOptions = {}): RangeChartHandle | null {
    return this.core.need('charts').openRangeChart(this.core, options);
  }

  /**
   * Charts a pivot: `options.pivot`, or the grid's own pivot mode (followed as it changes).
   * Categories are the pivot rows, series its value columns (without the Total columns when
   * there are column fields). Returns a handle as `openChart` does, or null when there is no
   * pivot to chart. Needs the `charts` module.
   */
  openPivotChart(options: PivotChartOptions<T> = {}): PivotChartHandle<T> | null {
    return this.core.need('charts').openPivotChart(this.core, options);
  }

  /**
   * The numbers a chart of the range (default: the selected one) would show, to draw with a
   * chart library of your own. Null without a range. Needs the `charts` module.
   */
  getChartData(range?: CellRange): RangeChartData | null {
    const r = range ?? this.core.selection.range;
    return r ? this.core.need('charts').rangeChartData(this.core, r) : null;
  }

  // ================================================================ pivot

  /**
   * Pivot mode: the grid shows a pivot of its rows (one row per value of `rows`, one column
   * per value of `columns`, `values` combined in the cells) instead of the rows. It is
   * read-only and follows changes to the rows. `null` shows the rows again, with the sort,
   * filters and grouping they had. Fires `pivotChanged`. Needs the `pivot` module (`null`
   * works without it).
   */
  setPivot(config: PivotConfig<T> | null): void {
    this.core.pivot.set(config);
  }

  /** The pivot mode settings (a copy), or null when the grid shows its rows. */
  getPivot(): PivotConfig<T> | null {
    const c = this.core.pivot.config;
    return c ? { ...c } : null;
  }

  /**
   * Works out a pivot of the grid's rows without showing it: columns and rows ready for
   * another grid (`createGrid(el, { columns, rowData: rows, groupBy })`), plus the totals.
   * Needs the `pivot` module.
   */
  computePivot(config: PivotConfig<T>): PivotResult {
    return this.core.pivot.compute(config);
  }

  /**
   * The source rows behind a cell of the pivot shown: of the pivot row or group row `rowId`
   * (a group gives the rows of its pivot rows that pass the filters), or with `rowId` null
   * of the grand total. Null when `colId` is not a value column, outside pivot mode and with
   * a data source (its drill-down asks the server: see `pivotSupport`).
   */
  getPivotCellRows(rowId: string | null, colId: string): T[] | null {
    const c = this.core;
    if (!c.pivot.active || c.server.active) return null;
    const node = rowId === null ? null : c.pipeline.rows.find((n) => n.id === rowId);
    if (node === undefined) return null;
    return c.pivot.drillParams(node, colId)?.rows ?? null;
  }

  /**
   * Opens the drill-down of a pivot cell, as a double-click does: `pivotDrillDown` as a
   * function gets the rows, otherwise the built-in dialog shows them (also when the option
   * is off). False when the cell has no source rows to show, or outside pivot mode.
   */
  openPivotDrillDown(rowId: string | null, colId: string): boolean {
    const c = this.core;
    if (!c.pivot.active) return false;
    const node = rowId === null ? null : c.pipeline.rows.find((n) => n.id === rowId);
    if (node === undefined) return false;
    return c.pivot.drillDown(node, colId, true);
  }

  /** Closes the built-in pivot drill-down dialog, if it is open. */
  closePivotDrillDown(): void {
    this.core.pivot.closeDrill();
  }

  // ================================================================ groups and tree

  /**
   * Groups rows by column ids or fields, outermost first. An empty list removes grouping.
   * Open groups close, the range selection clears and the first page shows. Fires
   * `groupByChanged`.
   */
  setGroupBy(groupBy: string[]): void {
    this.core.view.setGroupBy(groupBy);
  }

  /** The column ids or fields the rows are grouped by (a copy); `[]` when not grouped. */
  getGroupBy(): string[] {
    return [...this.core.opts.groupBy];
  }

  /**
   * Opens or closes a group row or tree row, given as its node or its id; without `expanded`
   * it toggles. Lazy tree children load when the row opens. Rows that cannot open are
   * skipped. Fires `rowToggled`.
   */
  toggleNode(node: RowNode<T> | string, expanded?: boolean): void {
    this.core.view.toggleNode(node, expanded);
  }

  /**
   * Opens every group row and tree row (groups made later open too). With lazy tree children
   * or a `dataSource`, the children of the rows opened load. Fires `allRowsToggled`.
   */
  expandAll(): void {
    this.core.view.setAllExpanded(true);
  }

  /**
   * Closes every group row and tree row (groups made later stay closed). Fires
   * `allRowsToggled`.
   */
  collapseAll(): void {
    this.core.view.setAllExpanded(false);
  }

  // ================================================================ selection

  /** The row objects of the selected rows (row selection, not the cell range), in data order. */
  getSelectedRows(): T[] {
    return this.core.select.selectedNodes().map((n) => n.data);
  }

  /** The nodes of the selected rows, in data order. */
  getSelectedNodes(): RowNode<T>[] {
    return this.core.select.selectedNodes();
  }

  /**
   * Selects rows by id, row object or node, keeping the rows already selected; with
   * `selected: false` (true when left out) deselects them. Group rows are skipped. Does nothing
   * with `rowSelection: 'none'`. Fires `selectionChanged`.
   */
  selectRows(target: Array<string | number | T>, selected = true): void {
    this.core.select.selectNodes(this.core.data.resolve(target), selected, true);
  }

  /**
   * Selects every row that passes the filter. Only with `rowSelection: 'multiple'`. Fires
   * `selectionChanged`.
   */
  selectAll(): void {
    this.core.select.selectAll();
  }

  /** Deselects every row, filtered out or not. Fires `selectionChanged`. */
  deselectAll(): void {
    this.core.select.deselectAll();
  }

  /**
   * The focused cell: its display `rowIndex` and `colIndex`, with its `rowId` and `colId`.
   * Null when no cell has the focus.
   */
  getFocusedCell(): (CellPosition & { colId: string; rowId: string }) | null {
    return this.core.select.getFocused();
  }

  /**
   * Focuses a cell by display row index and column id or display column index, and scrolls it
   * into view. Positions outside the grid are skipped. Fires `focusChanged`.
   */
  setFocusedCell(rowIndex: number, col: string | number): void {
    this.core.select.setFocused(rowIndex, col);
  }

  /**
  // ------------------------------------------------------------ cell addresses

  /**
   * The address formulas use for a cell (`B12`): columns lettered in definition order, rows
   * numbered in data order. Null for group rows, special columns and unknown cells.
   */
  getCellAddress(rowId: string | number, colId: string): string | null {
    const node = this.core.rows.get(String(rowId));
    return this.core.sheetBar.address(node, this.core.dataColumn(colId));
  }

  /** The row and column at an address (`B12`), shown or not; null when there is none. */
  getCellAt(address: string): { rowId: string; colId: string } | null {
    const cell = this.core.sheetBar.cellAt(address);
    return cell ? { rowId: cell.node.id, colId: cell.col.colId } : null;
  }

  /**
   * Focuses the cell at an address (`B12`), or selects a range (`A1:C4`), and scrolls to it.
   * False when the address is wrong or the cell is not shown (filtered out, hidden, collapsed).
   * Fires `focusChanged` and `rangeChanged` when they change.
   */
  goToCell(address: string): boolean {
    return this.core.sheetBar.goTo(address);
  }

  // ------------------------------------------------------------ cell ranges

  /**
   * The selected cell range, as display positions (`startRow`, `endRow`, `startCol`,
   * `endCol`, inclusive), or null when no range is selected. A copy.
   */
  getSelectedRange(): CellRange | null {
    return this.core.select.getRange();
  }

  /**
   * Count, sum, average, min and max of a range of the current page (default: the selected
   * range), as the status bar shows them: `{ cells, count, numbers, sum, avg, min, max }`.
   */
  getRangeSummary(range: CellRange | null = this.core.selection.range): RangeSummary {
    return summarize(this.core, range);
  }

  /**
   * Selects a cell range by display positions (a range that touches a merged area takes all
   * of it), or clears the range and focus with null. Fires `rangeChanged` (and
   * `focusChanged`) when they change.
   */
  setSelectedRange(range: CellRange | null): void {
    this.core.select.setRange(range);
  }

  // ================================================================ csv export

  /**
   * CSV text of the displayed rows (every page, after filter and sort), with the visible
   * columns. `options` choose rows (`onlySelected`, `includeGroupRows`, `includeHiddenRows`),
   * `columns`, `separator` and `formatted` values. Needs the `export` module.
   */
  getCsv(options: ExportOptions = {}): string {
    return this.core.feature('export').csv(options);
  }

  /**
   * Downloads `getCsv(options)` as `options.fileName` with `.csv` added (`export.csv` when
   * left out). Needs the `export` module.
   */
  exportCsv(options: ExportOptions = {}): void {
    this.core.feature('export').downloadCsv(options);
  }

  // ------------------------------------------------------------ excel export

  /**
   * .xlsx bytes of the displayed data, with cell notes and formats. `includeImages` needs
   * pictures loaded: see `getExcelBytesAsync`; here image cells keep their address. Needs the
   * `export` and `excel` modules.
   */
  getExcelBytes(options: ExportOptions = {}): Uint8Array {
    return this.core.feature('export').excel(options);
  }

  /**
   * `getExcelBytes`, with the pictures of `includeImages` loaded and placed in their cells.
   * Needs the `export` and `excel` modules.
   */
  getExcelBytesAsync(options: ExportOptions = {}): Promise<Uint8Array> {
    return this.core.feature('export').excelAsync(options);
  }

  /**
   * The sheet `exportExcel` would write, as data: to put several grids (or sheets of your own)
   * in one file with `buildWorkbook`. `exportWorkbook` does it for grids. Needs the `export`
   * and `excel` modules.
   */
  getExcelSheet(options: ExportOptions = {}): XlsxSheet {
    return this.core.feature('export').sheet(options);
  }

  /**
   * `getExcelSheet`, with the pictures of `includeImages` loaded. Needs the `export` and
   * `excel` modules.
   */
  getExcelSheetAsync(options: ExportOptions = {}): Promise<XlsxSheet> {
    return this.core.feature('export').sheetAsync(options);
  }

  /**
   * Downloads the .xlsx as `options.fileName` with `.xlsx` added (`export.xlsx` when left out).
   * Without `includeImages` the download starts before this returns; with it, once the
   * pictures are loaded. The promise settles when the download started. Needs the `export`
   * and `excel` modules.
   */
  exportExcel(options: ExportOptions = {}): Promise<void> {
    return this.core.feature('export').downloadExcel(options);
  }

  // ------------------------------------------------------------ printing

  /**
   * Prints the displayed rows (all pages) as a table whose header repeats on every page, from
   * a hidden frame. `options` set the `title`, `orientation`, `fontSize`, `columns` and which
   * rows. Resolves when the print dialog closes. Needs the `export` module.
   */
  print(options: PrintOptions = {}): Promise<void> {
    return this.core.feature('export').print(options);
  }

  /** The page `print()` prints, as HTML. Needs the `export` module. */
  getPrintHtml(options: PrintOptions = {}): string {
    return this.core.feature('export').printHtml(options);
  }

  // ------------------------------------------------------------ pdf export

  /**
   * PDF bytes of the table `print()` prints: header repeated on each page, columns scaled to
   * the page width, group and total rows, page numbers. See `PdfOptions` for fonts. Needs the
   * `export` and `pdf` modules.
   */
  getPdfBytes(options: PdfOptions = {}): Uint8Array {
    return this.core.feature('export').pdf(options);
  }

  /**
   * `getPdfBytes`, with `options.charts` drawn on pages after the table. Needs the `export`
   * and `pdf` modules.
   */
  getPdfBytesAsync(options: PdfOptions = {}): Promise<Uint8Array> {
    return this.core.feature('export').pdfAsync(options);
  }

  /**
   * Downloads `getPdfBytes(options)` as `options.fileName` with `.pdf` added (`export.pdf`
   * when left out); with `charts`, once they are drawn. Needs the `export` and `pdf` modules.
   */
  exportPdf(options: PdfOptions = {}): Promise<void> {
    return this.core.feature('export').downloadPdf(options);
  }

  // ------------------------------------------------------------ word export

  /**
   * Word (.docx) bytes of the table `print()` prints: header rows repeated on each page,
   * header groups, group and total rows, cell formats, page numbers in the footer. Needs the
   * `export` and `word` modules.
   */
  getWordBytes(options: WordOptions = {}): Uint8Array {
    return this.core.feature('export').word(options);
  }

  /**
   * Downloads `getWordBytes(options)` as `options.fileName` with `.docx` added
   * (`export.docx` when left out). Needs the `export` and `word` modules.
   */
  exportWord(options: WordOptions = {}): void {
    this.core.feature('export').downloadWord(options);
  }

  // ================================================================ natural-language queries

  /**
   * Asks `queryAssistant` a question and shows its answer: the sort, filters, grouping and
   * pivot it returns are checked (unknown columns or operators reject the whole answer) and
   * applied as one undo step. Resolves with what happened; emits `queryAnswered`. Needs the
   * `ai` module.
   */
  ask(question: string): Promise<AskResult> {
    return this.core.query.ask(question, 'api');
  }

  /**
   * Checks and applies a view in the shape `queryAssistant` returns, without asking: for an
   * answer obtained elsewhere. Returns the problems found; nothing is applied when there are
   * any. Applied as one undo step. Needs the `ai` module.
   */
  applyQuery(query: GridQuery): string[] {
    const errors = this.core.query.validate(query);
    if (!errors.length) this.core.query.apply(this.core.query.normalize(query));
    return errors;
  }

  /**
   * The current view (sort, filters, grouping, pivot) in the shape `queryAssistant` returns:
   * what the assistant gets with the question. Needs the `ai` module.
   */
  getQuery(): Required<Omit<GridQuery, 'message'>> {
    return this.core.query.current();
  }

  // ------------------------------------------------------------ AI hooks

  /**
   * Asks an AI column's hook again: for the rows given (ids), else for every row. Values stay
   * shown until the new ones come; rows in view are asked first. Columns without `ai` are
   * skipped. Fires `aiColumnFilled` as answers come. Needs the `ai` module.
   */
  refillAiColumn(colId: string, rowIds?: Array<string | number>): void {
    this.core.ai.refill(colId, rowIds?.map(String), !!rowIds);
  }

  /**
   * Fills every row of an AI column that has no value, in view or not (before an export).
   * Resolves when they are filled. Fires `aiColumnFilled` as answers come. Needs the `ai`
   * module.
   */
  fillAiColumn(colId: string): Promise<void> {
    return this.core.ai.fill(colId);
  }

  /**
   * Stops what an AI column is filling, a fill of every server row included: the hook's
   * `signal` aborts, the header's progress bar goes, and rows that were waiting stay blank
   * until `fillAiColumn` or a refill. False when the column was not filling. Needs the `ai`
   * module.
   */
  cancelAiFill(colId: string): boolean {
    return this.core.ai.cancel(colId);
  }

  /**
   * Changes an AI column's prompt and asks the hook again for every row, as `refillAiColumn`
   * does. Needs the `ai` module.
   */
  setAiPrompt(colId: string, prompt: string): void {
    this.core.ai.setPrompt(colId, prompt);
  }

  /**
   * Smart paste: sends free text (default the clipboard) to the `smartPaste` hook and adds the
   * rows it returns (`into: 'rows'`: writes them from the focused row down), parsed and checked
   * as a paste. Resolves with the rows added or changed. Emits `smartPasted`. Needs the `ai`
   * module.
   */
  smartPaste(options: SmartPasteOptions = {}): Promise<SmartPasteResult> {
    return this.core.smartPaste.run(options);
  }

  /**
   * The grid's actions as tool definitions for an agent (MCP `tools/list` shape; see
   * `agentToolsAs` for the Anthropic and OpenAI shapes): describe the grid, read rows,
   * summarize a column, set and reset the view, and with `edits` update cells, add and delete
   * rows. `options.prefix` names the tools, `options.maxRows` caps the rows a tool returns.
   * Run a call with `runAgentTool`. Needs the `ai` module.
   */
  getAgentTools(options: AgentToolOptions = {}): AgentTool[] {
    return this.core.agentTools.list(options);
  }

  /**
   * Runs an agent's tool call (`name` and `input` as the agent sent them) against the grid;
   * pass the same options as `getAgentTools`. Resolves with the result to send back to the
   * agent. Needs the `ai` module.
   */
  runAgentTool(
    name: string,
    input: unknown,
    options: AgentToolOptions = {},
  ): Promise<AgentToolResult> {
    return this.core.agentTools.run(name, input, options);
  }

  // ================================================================ options

  /**
   * Changes options after creation: only the options given change, and the grid redraws.
   * Columns, rows, plugins and modules have their own methods (`setColumns`, `setRowData`,
   * `use`). Closes the editor first. Throws when an option needs a module the grid does not
   * have (`dataSource` needs `serverRows`, `responsive` needs `responsive`, …).
   */
  setOptions(
    options: Partial<Omit<GridOptions<T>, 'columns' | 'rowData' | 'plugins' | 'modules'>>,
  ): void {
    const { core } = this;
    for (const name of modulesFor(options)) if (!core.modules.has(name)) throw missingModule(name);
    core.editing.commitQuietly();
    const structural = [
      'checkboxColumn',
      'rowNumbers',
      'spreadsheet',
      'statusColumn',
      'rowEditActions',
      'defaultColumn',
      'responsive',
      'listView',
    ].some((k) => k in options);
    const rowsChanged = 'treeData' in options || 'getRowId' in options;
    assignOptions(core.opts, options);
    core.frame.applyRootStyle();
    if ('getRowHeight' in options || 'detailHeight' in options || 'detailRenderer' in options)
      core.heights.invalidate();
    if (rowsChanged) {
      const data = core.rows.getData(true);
      core.rows.configure(core.opts.getRowId, core.opts.treeData);
      core.rows.setData(data);
    }
    if (structural) core.cols.setup();
    else if ('inferTypes' in options || rowsChanged) core.cols.inferTypes();
    if ('pinnedTopRowData' in options) core.pinned.set('top', options.pinnedTopRowData);
    if ('pinnedBottomRowData' in options) core.pinned.set('bottom', options.pinnedBottomRowData);
    if (options.pageSize) core.state.pageSize = Math.max(1, Math.floor(options.pageSize));
    if ('dataSource' in options) {
      core.rows.setData(options.dataSource ? [] : (core.opts.rowData ?? []));
      core.server.forget();
    }
    if ('loading' in options) core.frame.setLoading(core.opts.loading);
    if ('names' in options || 'dateSerials' in options) {
      core.sheetSvc.applyFormulaOptions();
      core.view.forgetText();
    }
    if ('mergeCells' in options) core.sheetSvc.setMerges(core.opts.mergeCells ?? []);
    if ('freeze' in options) core.sheetSvc.setFreeze(core.opts.freeze);
    if ('protection' in options) core.protection.read(options.protection);
    core.notify('optionsChanging', options);
    core.renderer.refresh();
    core.notify('optionsChanged', options);
    if ('alignedGrids' in options) core.align.set((options.alignedGrids ?? []) as Grid<RowData>[]);
  }

  /**
   * The grid's options as they are now (after `setOptions`, and what the grid changed itself,
   * such as `groupBy` and `density`). The object the grid reads: do not change it, call
   * `setOptions`.
   */
  getOptions(): Readonly<GridOptions<T>> {
    return this.core.opts;
  }

  // ------------------------------------------------------------ aligned grids

  /**
   * Lines this grid's columns up with other grids, both ways (replacing the grids it was aligned
   * with; `[]` unlinks it): horizontal scroll, column widths, order, visibility and pinning
   * follow each other for the columns they share by `colId`. This grid first takes the layout
   * and scroll position of the first grid listed. Needs the `alignedGrids` module (`[]` works
   * without it).
   */
  setAlignedGrids(grids: AnyGrid[]): void {
    this.core.align.set(grids as Grid<RowData>[]);
  }

  /** The grids this one is aligned with (`alignedGrids`, `setAlignedGrids`); `[]` when none. */
  getAlignedGrids(): AnyGrid[] {
    return this.core.align.grids;
  }

  // ------------------------------------------------------------ layout

  /**
   * Row and header height: `compact` (0.75 times `rowHeight` / `headerHeight`), `standard`
   * or `comfortable` (1.3 times). Same as the `density` option and the toolbar's Density menu.
   * Fires `densityChanged`.
   */
  setDensity(density: Density): void {
    this.core.setDensity(density);
  }

  /** The row density: the `density` option or the last `setDensity` (`'standard'` when not set). */
  getDensity(): Density {
    return this.core.opts.density ?? 'standard';
  }

  /**
   * With `listView`: true while rows show as cards (the grid is narrower than
   * `listView.breakpoint`, or always without one). False without `listView`.
   * `listViewChanged` fires when it changes.
   */
  isListView(): boolean {
    return this.core.columns.listMode;
  }

  /**
   * With `responsive`: ids of the columns hidden because they do not fit, in display order
   * (`[]` without it). `responsiveColumnsChanged` fires when the list changes.
   */
  getResponsiveHidden(): string[] {
    return this.core.adaptive.hidden.map((c) => c.colId);
  }

  // ------------------------------------------------------------ row heights

  /**
   * Gives a row its own height in pixels, or with null takes it back to `getRowHeight` /
   * `rowHeight`. Unknown rows are skipped.
   */
  setRowHeight(rowId: string | number, height: number | null): void {
    const node = this.core.rows.get(String(rowId));
    if (!node) return;
    this.core.heights.set(node, height);
    this.core.renderer.redrawBody();
  }

  /**
   * Forgets heights set with `setRowHeight` and heights measured from `autoHeight` cells,
   * and measures again. Call after something outside the grid changed how tall content is.
   */
  resetRowHeights(): void {
    this.core.heights.reset();
    this.core.renderer.redrawBody();
  }

  // ------------------------------------------------------------ scheduler

  /**
   * The events of a scheduler column (`renderer: 'scheduler'`, the scheduler module): its
   * array, with the events added and removed since, or what its function returns. Empty for
   * an unknown column.
   */
  getSchedulerEvents(colId: string): readonly SchedulerEvent[] {
    return this.core.feature('scheduler').getEvents(colId);
  }

  /**
   * Gives a scheduler column a new list of events (an array, or a function that returns
   * them). Called with the list it has, it draws the events again: do that after changing
   * events in place. Row heights and the axis follow.
   */
  setSchedulerEvents(colId: string, events: SchedulerOptions['events']): void {
    this.core.feature('scheduler').setEvents(colId, events);
  }

  /**
   * Moves an event of a scheduler column, changes its length or puts it on another row, as a
   * drag would: `onEventChange` is asked (source `'api'`), the event's fields are written in
   * the form they were read, and it is one undo step. Times are `Date` objects, timestamps or
   * text. Returns whether the event changed.
   */
  updateSchedulerEvent(
    colId: string,
    event: SchedulerEvent,
    changes: {
      start?: Date | string | number;
      end?: Date | string | number;
      resourceId?: string | number;
    },
  ): boolean {
    return this.core.feature('scheduler').update(colId, event, changes);
  }

  // ------------------------------------------------------------ master–detail

  /**
   * Opens or closes a row's detail panel (master–detail); toggles it without `open`. Returns
   * whether the panel is open now: false for an unknown row or a row that has no detail
   * (`isRowMaster` said no, or the detail has no content). Fires `rowDetailToggled` when it
   * changed.
   */
  setDetailOpen(rowId: string | number, open?: boolean): boolean {
    const node = this.core.rows.get(String(rowId));
    return node ? this.core.details.set(node, open) : false;
  }

  /** Whether a row's detail panel is open (false for an unknown row or one without detail). */
  isDetailOpen(rowId: string | number): boolean {
    const node = this.core.rows.get(String(rowId));
    return !!node && this.core.details.isOpen(node);
  }

  /** Opens or closes the detail panel of every row that has one. */
  setAllDetailsOpen(open: boolean): void {
    this.core.details.setAll(open);
  }

  /**
   * The element of a row's detail panel while it is open and in view; undefined otherwise
   * (panels are drawn as their rows scroll in).
   */
  getDetailElement(rowId: string | number): HTMLElement | undefined {
    const node = this.core.rows.get(String(rowId));
    return node && this.core.body.detailElement(node);
  }

  // ------------------------------------------------------------ pinned rows

  /**
   * Replaces the rows pinned under the header (`top`) and / or above the footer (`bottom`); a
   * side left out stays as it is. Same as the `pinnedTopRowData` / `pinnedBottomRowData`
   * options.
   */
  setPinnedRows(rows: { top?: T[]; bottom?: T[] }): void {
    const { core } = this;
    if ('top' in rows) core.pinned.set('top', (core.opts.pinnedTopRowData = rows.top));
    if ('bottom' in rows) core.pinned.set('bottom', (core.opts.pinnedBottomRowData = rows.bottom));
    core.renderer.redrawBody();
  }

  /** The row objects pinned under the header (`top`) and above the footer (`bottom`). */
  getPinnedRows(): { top: T[]; bottom: T[] } {
    const { pinned } = this.core;
    return {
      top: pinned.rows('top').map((n) => n.data),
      bottom: pinned.rows('bottom').map((n) => n.data),
    };
  }

  // ------------------------------------------------------------ side panel

  /**
   * Opens a side panel (`sidePanel` option): `'columns'`, `'filters'` or `'pivot'`; `name`
   * defaults to `'columns'`. Needs the `sidePanel` module.
   */
  openSidePanel(name: SidePanelName = 'columns'): void {
    this.core.feature('sidePanel').toggle(name, true);
  }

  /** Closes the side panel that is open. Does nothing without the `sidePanel` module. */
  closeSidePanel(): void {
    this.core.maybe('sidePanel')?.toggle(null);
  }

  /** The open side panel (`'columns'` or `'filters'`), or null (also without its module). */
  getOpenSidePanel(): SidePanelName | null {
    return this.core.maybe('sidePanel')?.open ?? null;
  }

  // ------------------------------------------------------------ scrolling and focus

  /**
   * Scrolls the least needed so a cell is in view: the row at a display index (of the page
   * shown) and, when given, the column at a display index. Fires `scroll` when the position
   * changed.
   */
  ensureVisible(rowIndex: number, colIndex?: number): void {
    this.core.frame.ensureVisible(rowIndex, colIndex);
    this.core.body.render();
  }

  /** Scrolls so the row at a display index (of the page shown) is in view: `ensureVisible`. */
  scrollToRow(rowIndex: number): void {
    this.ensureVisible(rowIndex);
  }

  /** Gives the grid the keyboard focus, without scrolling the page. */
  focus(): void {
    this.core.grid.focus({ preventScroll: true });
  }

  // ================================================================ lifecycle

  /**
   * Destroys the grid: closes the editor (keeping its value), menus and pop-ups, stops
   * loading and AI requests, runs the plugins' cleanups and removes the grid's elements from
   * the container. Fires `destroy`, then drops every handler. Calling it again does nothing.
   */
  destroy(): void {
    this.core.destroy();
  }
}

/** Another name for {@link Grid}, the type `createGrid` returns. */
export type GridApi<T = RowData> = Grid<T>;

/**
 * A grid of any row type, where grids meet (aligned grids, drop targets, workbook sheets).
 * `Grid<T>` is invariant in `T`, as its options hold callbacks on rows, so no single
 * `Grid<X>` takes every grid: this is a grid without the members whose types depend on `T`
 * that way.
 */
export type AnyGrid = Omit<
  Grid<RowData>,
  | 'use'
  | 'registerEditor'
  | 'registerRenderer'
  | 'registerAggregate'
  | 'registerFunction'
  | 'registerPreset'
  | 'addHook'
  | 'setColumns'
  | 'getColumns'
  | 'insertColumn'
  | 'getPivot'
  | 'setOptions'
  | 'getOptions'
>;
