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

/** The grid's DOM parts, for plugins that add toolbars, overlays or menus. */
export interface GridElements {
  root: HTMLElement;
  scroller: HTMLElement;
  header: HTMLElement;
  body: HTMLElement;
  footer: HTMLElement;
}

/**
 * The public API. `createGrid(container, options)` returns one.
 *
 * Every method is a thin call into the internal modules (`src/services`, `src/ui`, ...),
 * so this file is the full list of what users can do.
 */
export class Grid<T = RowData> {
  /** @internal */
  private readonly core: GridCore<T>;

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

  /** The grid's root element (focusable, receives keyboard input). */
  get root(): HTMLElement {
    return this.core.root;
  }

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

  /** Subscribes to an event. Returns a function that unsubscribes. */
  on<K extends keyof GridEvents<T>>(
    name: K,
    handler: (payload: GridEvents<T>[K]) => void,
  ): () => void {
    return this.core.events.on(name, handler);
  }

  off<K extends keyof GridEvents<T>>(name: K, handler: (payload: GridEvents<T>[K]) => void): void {
    this.core.events.off(name, handler);
  }

  // ================================================================ extension

  /** Adds a plugin after creation. Prefer the `plugins` option to have it from the first render. */
  use(plugin: GridPlugin<T>): this {
    this.core.use(plugin);
    this.redrawIfStarted();
    return this;
  }

  /**
   * Runs `handler` when one of `keys` is pressed while the grid has the keyboard, before the
   * grid's own actions (which it replaces for those keys). Keys are written like
   * `keyBindings`: `'Mod+S'`, `['F9', 'Mod+Enter']`. The key's default is prevented unless the
   * handler returns false. Returns a function that removes the shortcut.
   * `{ inEditors: true }`: the shortcut also fires while a cell editor or the find bar has the
   * keyboard, before their own keys (an open editor stays open).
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

  /** Makes an editor usable by name: `{ editor: 'color' }`. */
  registerEditor(name: string, factory: EditorFactory<T>): this {
    this.core.registry.editors.set(name, factory);
    return this;
  }

  /** Makes a cell renderer usable by name: `{ renderer: 'badge' }`. */
  registerRenderer(name: string, renderer: CellRendererFn<T>): this {
    this.core.registry.renderers.set(name, renderer);
    if (this.core.started) this.core.renderer.invalidate();
    return this;
  }

  /** Makes an aggregate usable by name: `{ aggregate: 'median' }`. */
  registerAggregate(name: string, fn: AggregateFn<T>): this {
    this.core.registry.aggregates[name] = fn;
    return this;
  }

  /**
   * Adds a function that formulas can call, by name in any case: after
   * `registerFunction('tax', (v: number) => v * 0.1)` a column may use `formula: 'TAX(total)'`.
   * Arguments arrive as values; throw to show `#VALUE!`.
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
   * would. Errors come back as their code (`#DIV/0!`, `#NAME?`, …).
   */
  evaluateFormula(formula: string, row: T): unknown {
    const text = formula.trim().replace(/^=/, '');
    return this.core.columns.evaluate(new Column<T>({}, '__formula', []), text, row);
  }

  /** Defines a column preset: `{ preset: 'money' }` starts from these properties. Applies on `setColumns`. */
  registerPreset(name: string, def: Partial<ColumnDef<T>>): this {
    this.core.registry.presets.set(name, def);
    return this;
  }

  /** Runs `fn` after every body cell ('cell') or header cell ('header') is drawn. Returns a remover. */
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

  /** Replaces all rows. Clears edit state and undo history. */
  setRowData(rows: T[]): void {
    this.core.data.setRowData(rows);
  }

  /** Current rows, including those added and edited (deleted ones only on request). */
  getRowData(options: { includeDeleted?: boolean } = {}): T[] {
    return this.core.rows.getData(options.includeDeleted ?? false);
  }

  /** Rows in display order (after filter, sort and grouping). Group rows are skipped. */
  getDisplayedRows(): T[] {
    return this.core.pipeline.rows.filter((n) => !n.group && !n.loading).map((n) => n.data);
  }

  getDisplayedRowCount(): number {
    return this.core.pipeline.rows.length;
  }

  /**
   * Hides rows by id without filtering them: they leave the view (with their tree children)
   * but stay in the data, in `getRowData()` and in the changes, and the filter state is not
   * touched. Exports leave them out unless `includeHiddenRows`. Not saved in `getState()`.
   * Unknown ids are skipped. Client-side rows only (not with a `dataSource`).
   */
  hideRows(ids: Array<string | number>): void {
    this.core.view.setRowsHidden(ids, true);
  }

  /** Shows rows hidden by `hideRows`; without ids, every hidden row. */
  showRows(ids?: Array<string | number>): void {
    this.core.view.setRowsHidden(ids, false);
  }

  /** Ids of the rows hidden by `hideRows`. */
  getHiddenRows(): string[] {
    return [...this.core.view.hiddenRows];
  }

  isRowHidden(id: string | number): boolean {
    return this.core.view.hiddenRows.has(String(id));
  }

  getNode(id: string | number): RowNode<T> | undefined {
    return this.core.rows.get(String(id));
  }

  getNodeAt(rowIndex: number): RowNode<T> | undefined {
    return this.core.display.rows[rowIndex];
  }

  /**
   * Adds rows marked `added`. Without `index` they go where `newRowPosition` says (default:
   * after the focused row, else at the top of the page shown); `index: -1` appends;
   * `parentId` adds tree children.
   */
  addRows(
    rows: T[],
    options: { index?: number; parentId?: string | number; focus?: boolean } = {},
  ): RowNode<T>[] {
    return this.core.data.addRows(rows, options);
  }

  /**
   * Marks rows deleted (struck through until `commitChanges`); unsaved new rows go away at once.
   * Without arguments: the selected rows, or the rows of the selected range.
   */
  deleteRows(target?: RowRef<T>[]): RowNode<T>[] {
    return this.core.data.deleteRows(target);
  }

  /**
   * Moves rows before or after a row, or inside it as its last children (tree data).
   * Undoable. Returns false when nothing moved: rows are sorted, grouped or come from a data
   * source, the target is one of the moved rows (or inside one), or `beforeRowMove` was canceled.
   */
  moveRows(rows: RowRef<T>[], target: RowRef<T>, position: RowDropPosition = 'after'): boolean {
    const { data } = this.core;
    const to = data.resolve([target])[0];
    return to ? data.moveRows(data.resolve(rows), to, position) : false;
  }

  /**
   * Lets rows dragged by their handle (`column.rowDrag`) be dropped on another grid (they
   * move there; with `copy` they are copied) or on any element (`onDrop` gets them).
   * Returns a function that removes the target.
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

  /** Like `deleteRows`, but asks first (`confirmDelete` option, default `window.confirm`). */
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

  /** Brings back rows marked deleted. */
  restoreRows(target?: RowRef<T>[]): void {
    this.core.data.restoreRows(target);
  }

  getValue(rowId: string | number, colId: string): unknown {
    return this.core.data.getValue(rowId, colId);
  }

  /** Sets a value as an edit (tracked, undoable). */
  setValue(rowId: string | number, colId: string, value: unknown): void {
    this.core.data.setValue(rowId, colId, value);
  }

  /** Changes several fields of a row as one undo step. */
  updateRow(rowId: string | number, values: Partial<T>): void {
    this.core.data.updateRow(rowId, values);
  }

  /**
   * Applies data pushed by the server: rows to add, partial rows to update (found by
   * `getRowId`), rows to remove. Not the user's work: row states, the undo history and the
   * changes to save stay as they were, and no `cellValueChanged` fires. Fields the user changed
   * keep the local value; when the server changed one to another value the cell is marked as
   * a conflict (`cellConflict`). Sorting, filters, groups and totals follow.
   */
  applyTransaction(tx: RowTransaction<T>, options?: TransactionOptions): TransactionResult<T> {
    return this.core.transactions.apply(tx, options);
  }

  /**
   * Applies cell values someone else changed (from your WebSocket, CRDT or BroadcastChannel)
   * like `applyTransaction` updates: not counted as the user's changes, not undoable, and the
   * user's unsaved values win and are marked as conflicts. An editor that is open stays open;
   * a value that lands under it is marked as a conflict too, or, when the user has not typed
   * yet, kept and not written back over.
   */
  applyRemoteChanges(
    changes: RemoteCellChange[],
    options?: TransactionOptions,
  ): RemoteChangeResult<T> {
    return this.core.transactions.applyCells(changes, options);
  }

  /**
   * Shows where other people are: their cell outlined in their color with their name, or
   * their row tinted. Replaces the previous list; pass `[]` to clear it.
   */
  setPresence(users: PresenceUser[]): void {
    this.core.presence.set(users);
  }

  getPresence(): PresenceUser[] {
    return this.core.presence.all.map((u) => ({ ...u }));
  }

  /** Redraws cells without recomputing rows: use after changing row objects in place. */
  refreshCells(): void {
    this.core.columns.clearFormulaResults();
    this.core.view.forgetText();
    this.core.view.recalcAggregates();
    this.core.renderer.invalidate();
  }

  // ------------------------------------------------------------ notes

  /**
   * Sets the note of a cell; null or blank text deletes it. Undoable; emits `noteChanged`.
   * Notes belong to the row id and column id, not to a position.
   */
  setNote(rowId: string | number, colId: string, text: string | null): void {
    this.core.notes.set([{ rowId: String(rowId), colId, text }], 'api');
  }

  /** The note of a cell, or null. */
  getNote(rowId: string | number, colId: string): string | null {
    return this.core.notes.get(String(rowId), colId);
  }

  /** Every note of the rows the grid has, e.g. to save them with the data. */
  getNotes(): CellNote[] {
    return this.core.notes.list();
  }

  /**
   * Opens the note editor on a cell (the focused one by default), as "Add note" in the cell
   * menu does. Returns false when the cell is not shown. Works without `notes: true`.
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

  /** The format of a cell, or null. */
  getCellFormat(rowId: string | number, colId: string): CellFormat | null {
    return this.core.formats.get(String(rowId), colId);
  }

  /** Every cell format of the rows the grid has, e.g. to save them with the data. */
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
   * Takes the protection off. False, and the sheet stays protected, when it has a password
   * and `password` is not it.
   */
  unprotectSheet(password?: string): boolean {
    return this.core.protection.unprotect(password);
  }

  /** True while the sheet is protected. */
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
   */
  openMenu(items: MenuItem[], at: { x: number; y: number }): void {
    this.core.menu.open(items, at.x, at.y);
  }

  /** Opens a column's header menu, below its header unless `at` is given. */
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

  closeMenu(): void {
    this.core.menu.close();
  }

  /** Opens a column's filter popup, under its header (or at viewport coordinates). */
  openFilterMenu(colId: string, at?: { x: number; y: number }): void {
    const col = this.core.columns.get(colId);
    if (col) this.core.feature('filterMenu').open(col, at);
  }

  closeFilterMenu(): void {
    this.core.maybe('filterMenu')?.close();
  }

  /** Recomputes filter, sort and grouping, then redraws. */
  refresh(): void {
    this.core.view.forgetText();
    this.core.renderer.refresh();
  }

  // ================================================================ forms, validation, saving

  /**
   * Opens a dialog to edit a row (or add one, without `rowId`). Resolves with the saved row,
   * or `null` when cancelled (or refused by `beforeRowForm` / `beforeRowsAdd`). Saving waits
   * for the `asyncValidator` answers and writes one undo step. `focus` names the field the
   * keyboard starts in; `layout` replaces the `form` option for this form.
   */
  openRowForm(rowId?: string | number | null, options: RowFormOptions<T> = {}): Promise<T | null> {
    const node =
      rowId === undefined || rowId === null ? null : (this.core.rows.get(String(rowId)) ?? null);
    if (rowId !== undefined && rowId !== null && !node) return Promise.resolve(null);
    return this.core.feature('rowForm').open(node, options);
  }

  /** Checks a row object (e.g. from your own form) with the grid's rules. Empty object = valid. */
  validateRow(row: T): Record<string, string> {
    return this.core.edits.validateRow(row);
  }

  /** Checks every row (or only changed ones) and marks invalid cells. */
  validate(options: { onlyChanged?: boolean; focus?: boolean } = {}): ValidationError[] {
    return this.core.edits.validateAll(options);
  }

  /**
   * Like `validate`, but waits for `asyncValidator` answers first, so the result includes
   * them. `save()` does this itself.
   */
  async validateAsync(
    options: { onlyChanged?: boolean; focus?: boolean } = {},
  ): Promise<ValidationError[]> {
    const { edits } = this.core;
    edits.validateAll({ ...options, focus: false });
    await edits.async.settle();
    return edits.validateAll(options);
  }

  /** Whether an `asyncValidator` is still waiting for its answer. */
  get isValidating(): boolean {
    return this.core.edits.async.busy;
  }

  /**
   * Validates, sends the changes to `handler` (or the `onSave` option) and commits on success.
   * Server errors returned by the handler are shown on their rows and nothing is committed.
   */
  save(handler?: SaveHandler<T>, options: { validate?: boolean } = {}): Promise<SaveResult> {
    return this.core.saver.save(handler, options);
  }

  get isSaving(): boolean {
    return this.core.saver.isSaving;
  }

  /**
   * Shows a spinner over the body, with `localeText.loading` or the text given, and marks the
   * grid `aria-busy`; `false` hides it. The header stays usable. Same as the `loading` option.
   */
  setLoading(on: boolean | string): void {
    this.core.opts.loading = on;
    this.core.frame.setLoading(on);
  }

  /** Whether the loading overlay shows. */
  get isLoading(): boolean {
    return this.core.frame.isLoading;
  }

  /** Rows added, changed and deleted since the last commit. */
  getChanges(): ChangeSet<T> {
    return this.core.rows.getChanges();
  }

  /** Changed rows as one list, each with `_status` I, U or D. */
  getSaveData(): SaveRow<T>[] {
    return this.core.rows.getSaveData();
  }

  hasChanges(): boolean {
    return this.core.rows.hasChanges();
  }

  /** Accepts all changes (call after a successful save if you don't use `save()`). */
  commitChanges(): void {
    this.core.data.commit();
  }

  /** Throws away all changes since the last commit. */
  revertChanges(): void {
    this.core.data.revert();
  }

  // ================================================================ editing

  /** Opens the editor on a cell (the focused one by default). Returns false when read-only. */
  startEditing(rowIndex?: number, colIndex?: number): boolean {
    return this.core.editing.start(rowIndex, colIndex);
  }

  /** Closes the editor. Returns false when the value is invalid (the editor stays open). */
  stopEditing(cancel = false): boolean {
    return this.core.editing.stop(cancel);
  }

  get isEditing(): boolean {
    return !!this.core.editing.current;
  }

  /**
   * Full-row editing: opens editors in every editable cell of a row, the keyboard in `colId`
   * (or the first one). Works whatever `editType` is. Another row being edited is saved
   * first. Returns false when the row is not shown, has no editable cell, or the other row
   * could not be saved.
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
   * Saves the row being edited (one undo step) after checking it, or cancels it. Returns
   * false when it is invalid: it stays open with the invalid cells marked.
   */
  stopRowEdit(cancel = false): boolean {
    return this.core.editing.stopRow(cancel);
  }

  /** True while a row is open in full-row editing. */
  get isRowEditing(): boolean {
    return !!this.core.editing.rowSession;
  }

  undo(): void {
    this.core.edits.undo();
  }

  redo(): void {
    this.core.edits.redo();
  }

  get canUndo(): boolean {
    return this.core.history.canUndo;
  }

  get canRedo(): boolean {
    return this.core.history.canRedo;
  }

  /** Clears the values in the selected range. */
  clearRange(): void {
    this.core.edits.clearRange();
  }

  /**
   * Excel's Fill Down: copies the top row of the selected range into the rows below it (with
   * one row selected, the row above into it). Typed formulas move their relative references.
   * One undo step; false when there is nothing to copy. Ctrl+D in spreadsheet mode.
   */
  fillDown(): boolean {
    return this.core.edits.fillAlong('down');
  }

  /** Excel's Fill Right, as `fillDown` from the left column. Ctrl+R in spreadsheet mode. */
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

  /**
   * Moves the focused row (with the selected rows when it is one of them) one place up or
   * down among its siblings, or to the top or bottom of them, as a row drag would: one undo step, `beforeRowMove` and
   * `rowsMoved` fire, and the move is read out. Alt+Shift+Up / Down when a column has
   * `rowDrag`. False when the rows cannot move (sorted, grouped, server rows, already first
   * or last).
   */
  moveFocusedRows(direction: 'up' | 'down' | 'top' | 'bottom'): boolean {
    return this.core.data.moveFocusedRows(direction);
  }

  /**
   * Pastes tab-separated text at the selection. A single value fills the whole range. `html`,
   * the clipboard's HTML, when its cells hold the same texts, gives the cells its formats (and
   * runs of rich text to columns with `richText`) when `pasteFormats` is on, and its merged
   * areas when `pasteMerges` is on.
   */
  pasteText(text: string, html?: string | null): void {
    this.core.clipboard.paste(text, html ?? null);
  }

  /** The selected range as tab-separated text. */
  getSelectionText(): string {
    return this.core.clipboard.getSelectionText();
  }

  /**
   * The selected range as the HTML table a copy puts beside the text: cell formats, number
   * formats as Excel reads them, merged areas as `colspan` / `rowspan`.
   */
  getSelectionHtml(): string {
    return this.core.clipboard.getSelectionHtml();
  }

  /**
   * Copies the selected range to the system clipboard, as Ctrl+C does: for a cell context menu.
   * With `cut` the range is cleared too. Resolves to the copied text ('' when nothing is selected).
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
   * column headers, ids or fields. The rows are tracked as changes; see `ImportOptions`.
   */
  importFile(file: Blob & { name?: string }, options: ImportOptions = {}): Promise<ImportResult> {
    return this.core.feature('import').file(file, options);
  }

  /** Imports rows of cells (e.g. from `parseDelimited` or your own reader). */
  importRows(table: unknown[][], options: ImportOptions = {}): ImportResult {
    return this.core.feature('import').table(table as never, options);
  }

  /** Opens the browser's file picker and imports the chosen file. Null when none was chosen. */
  openImportDialog(options: ImportOptions = {}): Promise<ImportResult | null> {
    return this.core.feature('import').pick(options);
  }

  // ================================================================ find and replace

  /** Opens the find bar (Ctrl+F), or find and replace (Ctrl+H) with `replace`. */
  openFind(query?: string, options: { replace?: boolean } = {}): void {
    this.core.feature('find').open(!!options.replace, query);
  }

  closeFind(): void {
    this.core.maybe('find')?.close();
  }

  /**
   * Highlights the cells whose text contains `query` and focuses the first one. Returns them,
   * in order. An empty query clears the highlight.
   */
  find(query: string, options: FindOptions = {}): FindMatch[] {
    return this.core.feature('find').search(query, options);
  }

  /** Moves to the next (1) or previous (-1) match. */
  findNext(dir: 1 | -1 = 1): void {
    this.core.feature('find').step(dir);
  }

  /** Replaces the current match, or every match with `all`. Returns the number of cells changed. */
  replace(replacement: string, options: { all?: boolean } = {}): number {
    const f = this.core.feature('find');
    return options.all ? f.replaceAll(replacement) : f.replaceCurrent(replacement) ? 1 : 0;
  }

  // ================================================================ data source

  /**
   * Loads the rows of the `dataSource` again, keeping the scroll position and open groups.
   * `purge: false` keeps the loaded rows on screen until their new answers come (default:
   * placeholders). `route` (group keys) or `parentId` (tree) reloads one level only.
   * False when that level has not loaded.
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
   */
  applyServerTransaction(
    tx: ServerTransaction<T>,
    options?: TransactionOptions,
  ): ServerTransactionResult<T> {
    return this.core.server.applyTransaction(tx, options);
  }

  /**
   * Loads a row's children again: lazy tree children (`treeData.getChildren`), or with a
   * `dataSource` the children of an open tree or group row (by id). Opens the row.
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

  /** Shows a page (from 0), with `pagination: true`. */
  setPage(page: number): void {
    this.core.view.setPage(page);
  }

  /** The current page, from 0. */
  getPage(): number {
    return this.core.state.page;
  }

  /** Number of pages (1 without `pagination`). */
  getPageCount(): number {
    return this.core.view.pageCount();
  }

  setPageSize(size: number): void {
    this.core.view.setPageSize(size);
  }

  getPageSize(): number {
    return this.core.state.pageSize;
  }

  // ================================================================ state

  /**
   * The state the user changed (column order, widths, visibility, pinning, sort, filters,
   * grouping, open rows, selection, focus, scroll) as plain JSON. Pass `parts` to get fewer.
   */
  getState(parts?: GridStatePart[]): GridState {
    return this.core.stateSvc.get(parts);
  }

  /** Applies a state from `getState`, in one render. Only the parts given change. */
  setState(state: GridState): void {
    this.core.stateSvc.apply(state);
  }

  // ================================================================ columns

  /** Replaces the column definitions. User-changed widths stay for columns with the same id. */
  setColumns(columns: ColumnDef<T>[]): void {
    for (const name of modulesFor({ columns }))
      if (!this.core.modules.has(name)) throw missingModule(name);
    this.core.cols.setColumns(columns);
  }

  /** Data columns: visible ones in display order, then hidden ones. */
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

  setColumnVisible(colId: string, visible: boolean): void {
    this.core.cols.setVisible(colId, visible);
  }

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

  /** Moves a column to a position in display order. */
  moveColumn(colId: string, toIndex: number): void {
    this.core.cols.move(colId, toIndex);
  }

  /**
   * Fits columns (all when `colIds` is left out) to their content. `fill` overrides the
   * `autoSizeFill` option for this call.
   */
  autoSizeColumns(colIds?: string[], options?: { fill?: boolean }): void {
    this.core.cols.autoSize(colIds, options?.fill);
  }

  /**
   * Opens or closes a collapsible header group (one whose children have `columnGroupShow`),
   * by its `groupId` (default: its header).
   */
  setColumnGroupOpened(groupId: string, open: boolean): void {
    this.core.cols.setGroupOpened(groupId, open);
  }

  /** Whether a collapsible header group is open; undefined when there is no such group. */
  isColumnGroupOpened(groupId: string): boolean | undefined {
    return this.core.columns.isGroupOpen(groupId);
  }

  /**
   * Inserts a column to the left or right of `colId`, as a sheet's Insert Column: later
   * columns move one letter on and formulas pointing at them follow (in this grid and in
   * linked workbook sheets). Without `def.field` the column gets a free field (`col1`…) and
   * `spreadsheet.newColumn`'s definition. Returns the new column's id, or null.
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
   * `#REF!`, later ones move one letter back. The values stay in the row objects.
   */
  removeColumn(colId: string): boolean {
    return this.core.feature('sheet').removeColumn(colId);
  }

  /**
   * Inserts a row above or below another, as a sheet's Insert Row: a new row (`I`, as
   * `addRows`) whose object is `data`, else `spreadsheet.newRow()`, else `{}`. References to
   * the rows after it move one row on; a merged area across the place takes it in. One undo
   * step. Returns the new row node, or null.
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
   * (each `spreadsheet.newRow()`, else `{}`) or their objects. One undo step. Returns the new
   * row nodes (none when the row is unknown or a group row, or `beforeRowsAdd` cancelled).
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
   * `'0.1'`); null removes it. Throws for a name that is not valid.
   */
  defineName(name: string, formula: string | null): void {
    this.core.sheetSvc.defineName(name, formula);
  }

  /** The named ranges and constants of this grid. */
  getNames(): Record<string, string> {
    return { ...this.core.opts.names };
  }

  /**
   * Merges a range (default: the selected one) into one cell; merged areas it touches are
   * taken in. Returns false for a single cell, a range across a pinned edge or over group rows.
   */
  mergeCells(range: CellRange | null = this.core.selection.range): boolean {
    return range ? this.core.sheetSvc.merge(range) : false;
  }

  /** Unmerges the merged areas a range (default: the selected one) touches. */
  unmergeCells(range: CellRange | null = this.core.selection.range): boolean {
    return range ? this.core.sheetSvc.unmerge(range) : false;
  }

  /** The merged areas (`mergeCells` option, plus what users merged). */
  getMergedCells(): MergeArea[] {
    return this.core.sheetSvc.getMerges();
  }

  /** Replaces every merged area. */
  setMergedCells(merges: MergeArea[]): void {
    this.core.sheetSvc.setMerges(merges);
  }

  /**
   * Freezes the first `rows` rows and `columns` data columns; null unfreezes. With a cell
   * (`{ rowIndex, colIndex }` in display order), freezes the rows above and the columns to its
   * left, as Excel's Freeze Panes.
   */
  freezePanes(freeze: FreezePanes | { rowIndex: number; colIndex: number } | null): void {
    if (freeze && 'rowIndex' in freeze)
      this.core.sheetSvc.freezeAt(freeze.rowIndex, freeze.colIndex);
    else this.core.sheetSvc.setFreeze(freeze);
  }

  /** The frozen rows and columns. */
  getFreeze(): Required<FreezePanes> {
    return this.core.sheetSvc.freeze;
  }

  // ================================================================ sort and filter

  setSortModel(sort: SortItem[]): void {
    this.core.view.setSort(sort);
  }

  getSortModel(): SortItem[] {
    return this.core.view.getSort();
  }

  setFilterModel(filter: FilterModel): void {
    this.core.view.setFilter(filter);
  }

  getFilterModel(): FilterModel {
    return this.core.view.getFilter();
  }

  /** Sets or clears (`null`) one column's filter. */
  setColumnFilter(colId: string, cond: FilterCondition | null): void {
    this.core.view.setColumnFilter(colId, cond);
  }

  /** Filters on any visible column. Space-separated words must all match. */
  setQuickFilter(text: string): void {
    this.core.view.setQuickFilter(text);
  }

  /**
   * Sets or clears (`null`) the cross-column filter: conditions on any columns joined by
   * `and` / `or`, with nested groups. Rows must pass it and the column filters.
   */
  setAdvancedFilter(model: AdvancedFilter | null): void {
    this.core.view.setAdvancedFilter(model);
  }

  /** The cross-column filter, or null. A copy: change it and pass it to `setAdvancedFilter`. */
  getAdvancedFilter(): AdvancedFilter | null {
    return this.core.view.getAdvancedFilter();
  }

  /** Opens the filter builder: a dialog to edit the cross-column filter. */
  openFilterBuilder(): void {
    this.core.feature('filterBuilder').open();
  }

  closeFilterBuilder(): void {
    this.core.maybe('filterBuilder')?.close();
  }

  /**
   * Lights cells up for a moment, as `flashChanges` does after a change: every cell of the
   * given rows and columns (all rows or all columns when left out). Rows by id.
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

  /**
   * Charts a range (default the selected cells): a first text column names the rows, number
   * columns become series. Opens a panel over the grid, or draws into `container`. The chart
   * follows edits of its cells; `close()` removes it. Null when there is no range.
   */
  openChart(options: RangeChartOptions = {}): RangeChartHandle | null {
    return this.core.need('charts').openRangeChart(this.core, options);
  }

  /**
   * Charts a pivot: `options.pivot`, or the grid's own pivot mode (followed as it changes).
   * Categories are the pivot rows, series its value columns (without the Total columns when
   * there are column fields). Null when there is no pivot to chart.
   */
  openPivotChart(options: PivotChartOptions<T> = {}): PivotChartHandle<T> | null {
    return this.core.need('charts').openPivotChart(this.core, options);
  }

  /** The numbers a chart of the range would show, to draw with a chart library of your own. */
  getChartData(range?: CellRange): RangeChartData | null {
    const r = range ?? this.core.selection.range;
    return r ? this.core.need('charts').rangeChartData(this.core, r) : null;
  }

  // ================================================================ pivot

  /**
   * Pivot mode: the grid shows a pivot of its rows (one row per value of `rows`, one column
   * per value of `columns`, `values` combined in the cells) instead of the rows. It is
   * read-only and follows changes to the rows. `null` shows the rows again, with the sort,
   * filters and grouping they had.
   */
  setPivot(config: PivotConfig<T> | null): void {
    this.core.pivot.set(config);
  }

  /** The pivot mode settings, or null when the grid shows its rows. */
  getPivot(): PivotConfig<T> | null {
    const c = this.core.pivot.config;
    return c ? { ...c } : null;
  }

  /**
   * Works out a pivot of the grid's rows without showing it: columns and rows ready for
   * another grid (`createGrid(el, { columns, rowData: rows, groupBy })`), plus the totals.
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
   * is off). False when the cell has no source rows to show.
   */
  openPivotDrillDown(rowId: string | null, colId: string): boolean {
    const c = this.core;
    if (!c.pivot.active) return false;
    const node = rowId === null ? null : c.pipeline.rows.find((n) => n.id === rowId);
    if (node === undefined) return false;
    return c.pivot.drillDown(node, colId, true);
  }

  /** Closes the built-in pivot drill-down dialog. */
  closePivotDrillDown(): void {
    this.core.pivot.closeDrill();
  }

  // ================================================================ groups and tree

  /** Groups rows by column ids or fields. An empty list removes grouping. */
  setGroupBy(groupBy: string[]): void {
    this.core.view.setGroupBy(groupBy);
  }

  getGroupBy(): string[] {
    return [...this.core.opts.groupBy];
  }

  toggleNode(node: RowNode<T> | string, expanded?: boolean): void {
    this.core.view.toggleNode(node, expanded);
  }

  expandAll(): void {
    this.core.view.setAllExpanded(true);
  }

  collapseAll(): void {
    this.core.view.setAllExpanded(false);
  }

  // ================================================================ selection

  getSelectedRows(): T[] {
    return this.core.select.selectedNodes().map((n) => n.data);
  }

  getSelectedNodes(): RowNode<T>[] {
    return this.core.select.selectedNodes();
  }

  /** Selects rows by id or row object. */
  selectRows(target: Array<string | number | T>, selected = true): void {
    this.core.select.selectNodes(this.core.data.resolve(target), selected, true);
  }

  /** Selects every row that passes the filter. */
  selectAll(): void {
    this.core.select.selectAll();
  }

  deselectAll(): void {
    this.core.select.deselectAll();
  }

  getFocusedCell(): (CellPosition & { colId: string; rowId: string }) | null {
    return this.core.select.getFocused();
  }

  /** Focuses a cell by row index and column id or index. */
  setFocusedCell(rowIndex: number, col: string | number): void {
    this.core.select.setFocused(rowIndex, col);
  }

  /**
   * The address formulas use for a cell (`B12`): columns lettered in definition order, rows
   * numbered in data order. Null for group rows and special columns.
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
   */
  goToCell(address: string): boolean {
    return this.core.sheetBar.goTo(address);
  }

  getSelectedRange(): CellRange | null {
    return this.core.select.getRange();
  }

  /**
   * Count, sum, average, min and max of a range of the current page (default: the selected
   * range), as the status bar shows them.
   */
  getRangeSummary(range: CellRange | null = this.core.selection.range): RangeSummary {
    return summarize(this.core, range);
  }

  setSelectedRange(range: CellRange | null): void {
    this.core.select.setRange(range);
  }

  // ================================================================ export

  /** CSV text of the displayed data. */
  getCsv(options: ExportOptions = {}): string {
    return this.core.feature('export').csv(options);
  }

  exportCsv(options: ExportOptions = {}): void {
    this.core.feature('export').downloadCsv(options);
  }

  /**
   * .xlsx bytes of the displayed data, with cell notes and formats. `includeImages` needs
   * pictures loaded: see `getExcelBytesAsync`; here image cells keep their address.
   */
  getExcelBytes(options: ExportOptions = {}): Uint8Array {
    return this.core.feature('export').excel(options);
  }

  /** `getExcelBytes`, with the pictures of `includeImages` loaded and placed in their cells. */
  getExcelBytesAsync(options: ExportOptions = {}): Promise<Uint8Array> {
    return this.core.feature('export').excelAsync(options);
  }

  /**
   * The sheet `exportExcel` would write, as data: to put several grids (or sheets of your own)
   * in one file with `buildWorkbook`. `exportWorkbook` does it for grids.
   */
  getExcelSheet(options: ExportOptions = {}): XlsxSheet {
    return this.core.feature('export').sheet(options);
  }

  /** `getExcelSheet`, with the pictures of `includeImages` loaded. */
  getExcelSheetAsync(options: ExportOptions = {}): Promise<XlsxSheet> {
    return this.core.feature('export').sheetAsync(options);
  }

  /**
   * Prints the displayed rows (all pages) as a table whose header repeats on every page.
   * Resolves when the print dialog closes.
   */
  print(options: PrintOptions = {}): Promise<void> {
    return this.core.feature('export').print(options);
  }

  /** The page `print()` prints, as HTML. */
  getPrintHtml(options: PrintOptions = {}): string {
    return this.core.feature('export').printHtml(options);
  }

  /**
   * Downloads the .xlsx. Without `includeImages` the download starts before this returns;
   * with it, once the pictures are loaded. The promise settles when the download started.
   */
  exportExcel(options: ExportOptions = {}): Promise<void> {
    return this.core.feature('export').downloadExcel(options);
  }

  /**
   * PDF bytes of the table `print()` prints: header repeated on each page, columns scaled to
   * the page width, group and total rows, page numbers. See `PdfOptions` for fonts.
   */
  getPdfBytes(options: PdfOptions = {}): Uint8Array {
    return this.core.feature('export').pdf(options);
  }

  /** `getPdfBytes`, with `options.charts` drawn on pages after the table. */
  getPdfBytesAsync(options: PdfOptions = {}): Promise<Uint8Array> {
    return this.core.feature('export').pdfAsync(options);
  }

  /**
   * Downloads `getPdfBytes(options)` as `options.fileName` (default `export.pdf`); with
   * `charts`, once they are drawn.
   */
  exportPdf(options: PdfOptions = {}): Promise<void> {
    return this.core.feature('export').downloadPdf(options);
  }

  /**
   * Word (.docx) bytes of the table `print()` prints: header rows repeated on each page,
   * header groups, group and total rows, cell formats, page numbers in the footer.
   */
  getWordBytes(options: WordOptions = {}): Uint8Array {
    return this.core.feature('export').word(options);
  }

  // ================================================================ natural-language queries

  /**
   * Asks `queryAssistant` a question and shows its answer: the sort, filters, grouping and
   * pivot it returns are checked (unknown columns or operators reject the whole answer) and
   * applied as one undo step. Resolves with what happened; emits `queryAnswered`.
   */
  ask(question: string): Promise<AskResult> {
    return this.core.query.ask(question, 'api');
  }

  // ------------------------------------------------------------ AI hooks

  /**
   * Asks an AI column's hook again: for the rows given (ids), else for every row. Values stay
   * shown until the new ones come; rows in view are asked first.
   */
  refillAiColumn(colId: string, rowIds?: Array<string | number>): void {
    this.core.ai.refill(colId, rowIds?.map(String), !!rowIds);
  }

  /** Fills every row of an AI column that has no value, in view or not (before an export). */
  fillAiColumn(colId: string): Promise<void> {
    return this.core.ai.fill(colId);
  }

  /**
   * Stops what an AI column is filling, a fill of every server row included: the hook's
   * `signal` aborts, the header's progress bar goes, and rows that were waiting stay blank
   * until `fillAiColumn` or a refill. False when the column was not filling.
   */
  cancelAiFill(colId: string): boolean {
    return this.core.ai.cancel(colId);
  }

  /** Changes an AI column's prompt and fills the column again. */
  setAiPrompt(colId: string, prompt: string): void {
    this.core.ai.setPrompt(colId, prompt);
  }

  /**
   * Smart paste: sends free text (default the clipboard) to the `smartPaste` hook and adds the
   * rows it returns (`into: 'rows'`: writes them from the focused row down), parsed and checked
   * as a paste. Emits `smartPasted`.
   */
  smartPaste(options: SmartPasteOptions = {}): Promise<SmartPasteResult> {
    return this.core.smartPaste.run(options);
  }

  /**
   * The grid's actions as tool definitions for an agent (MCP `tools/list` shape; see
   * `agentToolsAs` for the Anthropic and OpenAI shapes): describe the grid, read rows,
   * summarize a column, set and reset the view, and with `edits` update cells, add and delete
   * rows. Run a call with `runAgentTool`.
   */
  getAgentTools(options: AgentToolOptions = {}): AgentTool[] {
    return this.core.agentTools.list(options);
  }

  /** Runs an agent's tool call against the grid; pass the same options as `getAgentTools`. */
  runAgentTool(
    name: string,
    input: unknown,
    options: AgentToolOptions = {},
  ): Promise<AgentToolResult> {
    return this.core.agentTools.run(name, input, options);
  }

  /**
   * Checks and applies a view in the shape `queryAssistant` returns, without asking: for an
   * answer obtained elsewhere. Returns the problems found; nothing is applied when there are any.
   */
  applyQuery(query: GridQuery): string[] {
    const errors = this.core.query.validate(query);
    if (!errors.length) this.core.query.apply(this.core.query.normalize(query));
    return errors;
  }

  /** The current view in the shape `queryAssistant` returns (what the assistant gets). */
  getQuery(): Required<Omit<GridQuery, 'message'>> {
    return this.core.query.current();
  }

  /** Downloads `getWordBytes(options)` as `options.fileName` (default `export.docx`). */
  exportWord(options: WordOptions = {}): void {
    this.core.feature('export').downloadWord(options);
  }

  // ================================================================ options and lifecycle

  /** Changes options after creation. Columns and rows have their own methods. */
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
   * Lines this grid's columns up with other grids, both ways (replacing the grids it was aligned
   * with; `[]` unlinks it): horizontal scroll, column widths, order, visibility and pinning
   * follow each other for the columns they share by `colId`. This grid first takes the layout
   * and scroll position of the first grid listed.
   */
  setAlignedGrids(grids: AnyGrid[]): void {
    this.core.align.set(grids as Grid<RowData>[]);
  }

  /** The grids this one is aligned with (`alignedGrids`, `setAlignedGrids`). */
  getAlignedGrids(): AnyGrid[] {
    return this.core.align.grids;
  }

  getOptions(): Readonly<GridOptions<T>> {
    return this.core.opts;
  }

  /**
   * Row and header height: `compact` (0.75 times `rowHeight` / `headerHeight`), `standard`
   * or `comfortable` (1.3 times). Fires `densityChanged`.
   */
  setDensity(density: Density): void {
    this.core.setDensity(density);
  }

  getDensity(): Density {
    return this.core.opts.density ?? 'standard';
  }

  /** With `listView`: true while rows show as cards. */
  isListView(): boolean {
    return this.core.columns.listMode;
  }

  /** With `responsive`: ids of the columns hidden because they do not fit, in display order. */
  getResponsiveHidden(): string[] {
    return this.core.adaptive.hidden.map((c) => c.colId);
  }

  /**
   * Gives a row its own height in pixels, or with null takes it back to `getRowHeight` /
   * `rowHeight`.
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

  /** Opens or closes a row's detail panel (master–detail); toggles it without `open`. */
  setDetailOpen(rowId: string | number, open?: boolean): boolean {
    const node = this.core.rows.get(String(rowId));
    return node ? this.core.details.set(node, open) : false;
  }

  isDetailOpen(rowId: string | number): boolean {
    const node = this.core.rows.get(String(rowId));
    return !!node && this.core.details.isOpen(node);
  }

  /** Opens or closes every row's detail panel. */
  setAllDetailsOpen(open: boolean): void {
    this.core.details.setAll(open);
  }

  /** The element of a row's detail panel while it is open and in view. */
  getDetailElement(rowId: string | number): HTMLElement | undefined {
    const node = this.core.rows.get(String(rowId));
    return node && this.core.body.detailElement(node);
  }

  /** Replaces the rows pinned under the header and / or above the footer. */
  setPinnedRows(rows: { top?: T[]; bottom?: T[] }): void {
    const { core } = this;
    if ('top' in rows) core.pinned.set('top', (core.opts.pinnedTopRowData = rows.top));
    if ('bottom' in rows) core.pinned.set('bottom', (core.opts.pinnedBottomRowData = rows.bottom));
    core.renderer.redrawBody();
  }

  getPinnedRows(): { top: T[]; bottom: T[] } {
    const { pinned } = this.core;
    return {
      top: pinned.rows('top').map((n) => n.data),
      bottom: pinned.rows('bottom').map((n) => n.data),
    };
  }

  /** Opens a side panel (`sidePanel` option): `'columns'` or `'filters'`. */
  openSidePanel(name: SidePanelName = 'columns'): void {
    this.core.feature('sidePanel').toggle(name, true);
  }

  closeSidePanel(): void {
    this.core.maybe('sidePanel')?.toggle(null);
  }

  /** The open side panel, or null. */
  getOpenSidePanel(): SidePanelName | null {
    return this.core.maybe('sidePanel')?.open ?? null;
  }

  /** Scrolls so a cell is in view. */
  ensureVisible(rowIndex: number, colIndex?: number): void {
    this.core.frame.ensureVisible(rowIndex, colIndex);
    this.core.body.render();
  }

  scrollToRow(rowIndex: number): void {
    this.ensureVisible(rowIndex);
  }

  focus(): void {
    this.core.grid.focus({ preventScroll: true });
  }

  destroy(): void {
    this.core.destroy();
  }
}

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
