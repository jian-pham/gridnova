import type { GridApi } from '../api/Grid';
import type { CellPosition, CellRange, PinSide, RowData } from './common';
import type { CellParams, ColumnDef } from './column';
import type { AdvancedFilter, FilterModel, SortItem } from './filter';
import type { MenuEntry } from './menu';
import type { RowNode } from './row';
import type { Column } from '../model/ColumnModel';
import type { Density, FreezePanes, MergeArea, SavePayload, SaveResult } from './options';
import type { GridState } from './state';
import type { ImportResult } from './import';
import type { AskResult } from './query';
import type { SmartPasteResult } from './ai';
import type { PivotConfig } from './pivot';
import type { CellFormat, CellMetaSource, RichTextRun } from './cells';

/** One cell write, as `beforeCellValueChange` and `cellValuesChanged` report it. */
export interface CellValueChange<T = RowData> {
  /** The row written. */
  node: RowNode<T>;
  /** Id of the column written. */
  colId: string;
  /** The value before the write. */
  oldValue: unknown;
  /** The value written. In `beforeCellValueChange`, set it to write another value. */
  newValue: unknown;
}

/**
 * What wrote a value: `edit` (in the cell), `paste`, `fill`, `clear` (Delete key or cut),
 * `form` (row form), `api` (`setValue` / `updateRow`), `undo`, `redo`, `replace` (find and
 * replace), `import` (`importRows` updating rows).
 */
export type ValueSource =
  'edit' | 'paste' | 'fill' | 'clear' | 'form' | 'api' | 'undo' | 'redo' | 'replace' | 'import';

/**
 * Event payloads, without the fields every event gets (see {@link EventBase}). Subscribe with
 * `grid.on(name, handler)`. Handlers run synchronously; an error in one is logged and does not
 * stop the others.
 */
export interface GridEventPayloads<T = RowData> {
  // ---- lifecycle
  /**
   * The grid finished its first render. Fires once, in a microtask after `createGrid` returns,
   * so a handler added right after `createGrid` sees it.
   */
  ready: Record<string, never>;
  /** `destroy()` was called: the grid has let go of its DOM and listeners. Fires last. */
  destroy: Record<string, never>;

  // ---- mouse and keyboard
  /** A click on a data cell. The payload is the cell's `CellParams` and the mouse `event`. */
  cellClick: CellParams<T> & { event: MouseEvent };
  /**
   * A double click on a data cell, with its `CellParams` and the mouse `event`. An editable
   * cell starts editing after it. A double click on a group row toggles it and does not fire.
   */
  cellDoubleClick: CellParams<T> & { event: MouseEvent };
  /** Right click on a cell. Call `event.preventDefault()` to replace the browser menu. */
  cellContextMenu: CellParams<T> & { event: MouseEvent };
  /**
   * A key on the focused cell, before the grid handles it. `event.preventDefault()` keeps the
   * grid from handling it, so you can take over a shortcut.
   */
  cellKeyDown: CellParams<T> & { event: KeyboardEvent };
  /**
   * A click (not a drag) on a column header. Sorting follows unless `beforeSort` cancels it.
   */
  headerClick: { column: Column<T>; event: MouseEvent };
  /** A double click on a column header: `column` is the column, `event` the mouse event. */
  headerDoubleClick: { column: Column<T>; event: MouseEvent };
  /** Right click on a header. `event.preventDefault()` replaces the built-in menu. */
  headerContextMenu: { column: Column<T>; event: MouseEvent };
  /**
   * A click on a group header (a column with `children`); `columns` are the shown leaves under
   * it. The grid then sorts by the first of them that can sort (Shift or Ctrl adds to the sort),
   * unless the handler calls `event.preventDefault()` or the group has `sortable: false`.
   */
  headerGroupClick: { group: ColumnDef<T>; columns: Column<T>[]; event: MouseEvent };
  /**
   * Right click on a group header: `group` is its definition, `columns` the shown leaves under
   * it. `event.preventDefault()` replaces the built-in menu.
   */
  headerGroupContextMenu: { group: ColumnDef<T>; columns: Column<T>[]; event: MouseEvent };
  /** An item chosen in a grid menu (header menu or `openMenu`), before its action runs. */
  menuItemClick: { item: MenuEntry };

  // ---- values
  /**
   * Cancelable. Before values are written, by any write: typing, paste, fill, Delete, the row
   * form, `setValue`, find and replace, import (`source` says which). Change `newValue` of a
   * change, or remove entries from `changes` to skip them. Undo and redo do not ask.
   */
  beforeCellValueChange: { changes: CellValueChange<T>[]; source: ValueSource };
  /**
   * After a value was written, once per changed cell, with the old and new value and the
   * `source` of the write. For one call per operation use `cellValuesChanged`.
   */
  cellValueChanged: CellValueChange<T> & { source: ValueSource };
  /**
   * Once per operation (one edit, paste, fill, undo, ...) with every changed cell. Listen to
   * it rather than `cellValueChanged` to save or recalculate once per paste or fill.
   */
  cellValuesChanged: { changes: CellValueChange<T>[]; source: ValueSource };

  // ---- editing
  /** Cancelable. Before an editor opens on a cell; the payload is the cell's `CellParams`. */
  beforeEdit: CellParams<T>;
  /** An editor opened on the cell of row `node` and column `colId`. */
  editStart: { node: RowNode<T>; colId: string };
  /**
   * The cell editor closed: `cancelled` false when the value was committed (it fires after
   * the write), true when the edit was cancelled (Escape).
   */
  editStop: { node: RowNode<T>; colId: string; cancelled: boolean };
  /** Full-row editing opened editors on a row. `editStart` does not fire for its cells. */
  rowEditStart: { node: RowNode<T> };
  /** Full-row editing closed: saved (`cancelled` false) or cancelled. */
  rowEditStop: { node: RowNode<T>; cancelled: boolean };
  /**
   * A value failed its checks: `message` is the first failure, `value` the value checked.
   * `rejected`: it was not written (blocking); otherwise it was, and the cell is marked.
   */
  validationError: {
    node: RowNode<T>;
    colId: string;
    message: string;
    value: unknown;
    rejected: boolean;
  };

  // ---- clipboard and fill
  /**
   * After a copy or cut put the range on the clipboard: `text` is what was copied
   * (tab-separated), `cut` true for a cut.
   */
  copy: { range: CellRange; text: string; cut: boolean };
  /**
   * Cancelable. Before a paste. Edit `data` (rows of cell texts) to change what is pasted.
   * `formats` holds the cells' formats read from the clipboard's HTML, laid out as `data`
   * (null for a cell without one), when `pasteFormats` is on and that HTML holds the same
   * texts; otherwise null. Set it to null to paste the values only.
   */
  beforePaste: {
    range: CellRange;
    data: string[][];
    formats: (CellFormat | null)[][] | null;
    /**
     * With `pasteFormats`: the runs of the cells formatted in part, laid out as `data` (null
     * for a cell without), or null when none. Columns with `richText` keep them.
     */
    richText: (RichTextRun[] | null)[][] | null;
    /** With `pasteMerges`: the merged areas of the pasted table, by place in `data`. */
    merges: Array<{ row: number; col: number; rowSpan: number; colSpan: number }> | null;
  };
  /** After a paste wrote its values: `range` is the pasted area, `changes` every cell written. */
  paste: { range: CellRange; changes: CellValueChange<T>[] };
  /**
   * Cancelable. Before a fill-handle drag writes `target` from `source`. `invert` is true
   * when Ctrl is held: it swaps copy and series (one number counts by 1, a series is copied).
   * Set it to change that.
   */
  beforeFill: { source: CellRange; target: CellRange; invert: boolean };
  /** After a fill wrote `target` from `source`; `changes` lists every cell written. */
  fill: { source: CellRange; target: CellRange; changes: CellValueChange<T>[] };

  // ---- rows
  /** Cancelable. Before rows are added. Edit `rows` to change what is added. */
  beforeRowsAdd: { rows: T[] };
  /** Cancelable. Rows read from a file, before they go in. Edit `rows` to change them. */
  beforeImport: { rows: T[]; mode: 'append' | 'replace' | 'update' };
  /** A file or table was imported. */
  imported: ImportResult;
  /** Rows were added (`addRows` or the user): `nodes` are the new rows, in state `added`. */
  rowsAdded: { nodes: RowNode<T>[] };
  /** Cancelable. Before rows are deleted (marked, or removed when new). */
  beforeRowsDelete: { nodes: RowNode<T>[] };
  /**
   * Rows were deleted: rows that existed are marked `deleted` until commit, rows added since
   * the last commit are removed at once. `nodes` holds both.
   */
  rowsDeleted: { nodes: RowNode<T>[] };
  /** Rows marked deleted were restored (`restoreRows`) to the state they had before. */
  rowsRestored: { nodes: RowNode<T>[] };
  /** Rows a transaction took out (`applyTransaction({ remove })`), whatever their state. */
  rowsRemoved: { nodes: RowNode<T>[] };
  /** A transaction brought a server value for a cell the user changed to another value. */
  cellConflict: { node: RowNode<T>; colId: string; localValue: unknown; serverValue: unknown };
  /** After `applyTransaction`, with the nodes it added, updated and removed. */
  transactionApplied: { added: RowNode<T>[]; updated: RowNode<T>[]; removed: RowNode<T>[] };
  /** Cancelable. Before rows are moved by dragging or `grid.moveRows`. */
  beforeRowMove: { nodes: RowNode<T>[]; target: RowNode<T>; position: RowDropPosition };
  /** A row's detail panel was opened or closed. */
  rowDetailToggled: { node: RowNode<T>; open: boolean };
  /**
   * Rows were moved (drag or `moveRows`): `nodes` went `before` or `after` the `target` row,
   * or `inside` it as its last children (tree data).
   */
  rowsMoved: { nodes: RowNode<T>[]; target: RowNode<T>; position: RowDropPosition };
  /**
   * The row data was replaced (`setRowData`, the `rowData` option): history, selection and
   * scroll start over. `rowCount` is the number of rows given.
   */
  rowDataChanged: { rowCount: number };
  /** `hideRows` / `showRows` changed which rows are hidden; `rowIds`: every hidden row now. */
  hiddenRowsChanged: { rowIds: string[] };
  /** Pivot mode turned on, changed or (with `pivot: null`) off. */
  pivotChanged: { pivot: PivotConfig<T> | null };
  /**
   * `commit()` (or a successful `save()`) accepted the changes: every row is `normal` again,
   * deleted rows are gone and the undo history is cleared.
   */
  changesCommitted: Record<string, never>;
  /** `revert()` put every row back as it was at the last commit and cleared the history. */
  changesReverted: Record<string, never>;
  /**
   * The undo history changed (an edit, undo, redo, commit, new data): `canUndo` and
   * `canRedo` say whether `undo()` and `redo()` have anything to do, for toolbar buttons.
   */
  historyChanged: { canUndo: boolean; canRedo: boolean };

  // ---- saving and the row form
  /** Cancelable. After validation, before the save handler runs. */
  beforeSave: { payload: SavePayload<T> };
  /** The save handler is about to run with `payload`, the changed rows. The grid shows busy. */
  saveStart: { payload: SavePayload<T> };
  /**
   * `save()` finished, whatever the outcome (also when invalid, cancelled or with nothing to
   * save): `result` is what `save()` resolves with.
   */
  saveEnd: { result: SaveResult };
  /**
   * Cancelable. Before the row form opens (`openRowForm`, or an edit with `editType: 'form'`);
   * `node` is null when adding a row, `colId` the field the keyboard goes to.
   */
  beforeRowForm: { node: RowNode<T> | null; colId?: string };
  /** The row form opened, for row `node`, or null when adding a row. */
  rowFormOpen: { node: RowNode<T> | null };
  /**
   * The row form saved: `node` is the row written (the new one when adding), `isNew` true
   * when the form added it. Fires before `rowFormClose`.
   */
  rowFormSaved: { node: RowNode<T>; row: T; isNew: boolean };
  /** The row form closed. `row` is the saved row, or null when the form was cancelled. */
  rowFormClose: { node: RowNode<T> | null; row: T | null };

  // ---- selection
  /** The selected rows changed (row selection, not the cell range): `selected` is every one. */
  selectionChanged: { selected: T[] };
  /** The selected cell range changed; null when there is none. Only on a real change. */
  rangeChanged: { range: CellRange | null };
  /**
   * The focused cell changed (`position`: display row and column index), null when no cell
   * has focus. Only on a real change: clicking the focused cell again does not fire it.
   */
  focusChanged: { position: CellPosition | null };

  // ---- view
  /** Cancelable. Before the sort changes, by any means. Edit `sort` to sort differently. */
  beforeSort: { sort: SortItem[] };
  /** The sort changed (header, menu, `setSortModel`, state): `sort` is the new one. */
  sortChanged: { sort: SortItem[] };
  /**
   * Cancelable. Edit `filter` / `quickFilter` / `advancedFilter` to filter differently.
   * Fires for column filters, the quick filter and the advanced filter alike.
   */
  beforeFilter: {
    filter: FilterModel;
    quickFilter: string;
    /** The cross-column filter (`setAdvancedFilter`, filter builder), or null. */
    advancedFilter: AdvancedFilter | null;
  };
  /**
   * The filters changed: column filters (`filter`), the quick filter or the advanced filter.
   * The payload holds all three as they are now.
   */
  filterChanged: {
    filter: FilterModel;
    quickFilter: string;
    advancedFilter: AdvancedFilter | null;
  };
  /** The grouping changed (group panel, menu, `setGroupBy`): `groupBy` is the column ids. */
  groupByChanged: { groupBy: string[] };
  /** A group row or tree parent was opened (`expanded` true) or closed. */
  rowToggled: { node: RowNode<T>; expanded: boolean };
  /** `expandAll()` / `collapseAll()`. */
  allRowsToggled: { expanded: boolean };
  /** The scroll position changed. */
  scroll: { top: number; left: number };
  /** The rows in view changed (from scrolling, resizing or new rows). Indexes are inclusive. */
  viewportChanged: { firstRow: number; lastRow: number; rowCount: number };

  // ---- layout
  /** The row density changed (`setDensity`, the toolbar's Density menu). */
  densityChanged: { density: Density };
  /** With `responsive`: the columns hidden because they did not fit changed. */
  responsiveColumnsChanged: { hidden: string[] };
  /** With `listView`: the grid switched between cards (`active`) and the table. */
  listViewChanged: { active: boolean };

  // ---- columns
  /**
   * The column definitions were replaced (`setColumns`, the `columns` option) or, in
   * spreadsheet mode, rebuilt after a column was inserted or deleted (and on its undo).
   * `columns` are every leaf column.
   */
  columnsChanged: { columns: Column<T>[] };
  /** Cancelable. Before a column moves (header drag or `moveColumn`). */
  beforeColumnMove: { colId: string; toIndex: number };
  /**
   * A column's width changed, by any means (drag, keyboard, autosize, `setColumnWidth`,
   * state).
   */
  columnResized: { colId: string; width: number };
  /** A column was moved; `toIndex` is its new place among the displayed columns. */
  columnMoved: { colId: string; toIndex: number };
  /** A column was pinned to a side, or unpinned (`pinned` undefined). */
  columnPinned: { colId: string; pinned: PinSide | undefined };
  /** A column was inserted (`insertColumn` or the cell menu in spreadsheet mode). */
  columnInserted: { colId: string; field: string; index: number };
  /** A column was deleted (`removeColumn` or the cell menu in spreadsheet mode). */
  columnRemoved: { colId: string; field: string | undefined };
  /** Cells were merged or unmerged (`mergeCells`, `unmergeCells`, the cell menu). */
  mergedCellsChanged: { merges: MergeArea[] };
  /** Frozen rows or columns changed (`freezePanes`, the cell menu). */
  freezeChanged: { freeze: Required<FreezePanes> };
  /** A column was shown (`visible` true) or hidden, by the user or `setColumnVisible`. */
  columnVisible: { colId: string; visible: boolean };
  /** A collapsible header group was opened or closed (`setColumnGroupOpened` or its button). */
  columnGroupOpened: { groupId: string; opened: boolean };

  // ---- data source
  /**
   * A block of rows came from the `dataSource`, rows `startRow` to `endRow` of the level
   * `groupKeys` names. `rowCount` is null while the total is unknown.
   */
  rowsLoaded: {
    startRow: number;
    endRow: number;
    rowCount: number | null;
    groupKeys: unknown[];
    /** With tree data: the row whose children these are. */
    parentId?: string;
  };
  /** The `dataSource` failed. The block stays a placeholder until `refreshServerRows()`. */
  rowsLoadError: {
    startRow: number;
    endRow: number;
    groupKeys: unknown[];
    parentId?: string;
    error: unknown;
  };
  /** Lazy tree children (`treeData.getChildren`) came for a row. */
  childrenLoaded: { node: RowNode<T>; children: RowNode<T>[] };
  /** `treeData.getChildren` failed for a row; it shows an error row with a retry button. */
  childrenLoadError: { node: RowNode<T>; error: unknown };

  // ---- pages
  /**
   * The page, the page size or the page count changed (`pagination: true`). Pages count
   * from 0.
   */
  pageChanged: { page: number; pageSize: number; pageCount: number; rowCount: number };

  // ---- state
  /**
   * Something saved by `getState` changed (columns, sort, filter, grouping, open rows,
   * selection, focus, scroll). Fired 300 ms after the last change.
   */
  stateChanged: { state: GridState };

  // ---- notes and formats
  /** A cell note was added, changed or deleted (`text` null). One event per cell. */
  noteChanged: {
    rowId: string;
    colId: string;
    oldText: string | null;
    text: string | null;
    source: CellMetaSource;
  };
  /** Cell formats changed, once per operation. `format` is null when the cell has none left. */
  cellFormatChanged: {
    changes: Array<{
      rowId: string;
      colId: string;
      oldFormat: CellFormat | null;
      format: CellFormat | null;
    }>;
    source: CellMetaSource;
  };

  // ---- protection
  /** The sheet was protected or unprotected (`protectSheet`, `unprotectSheet`, `setOptions`). */
  protectionChanged: { protected: boolean };
  /**
   * The user tried to change a locked cell of a protected sheet: typing or F2 (`edit`),
   * `paste`, `fill`, `cut`, Delete (`clear`) or find and replace (`replace`). Once per
   * operation, with its first locked cell. The grid also reads `protectedCell` out.
   */
  protectionBlocked: {
    action: 'edit' | 'paste' | 'fill' | 'cut' | 'clear' | 'replace';
    rowId: string;
    colId: string;
  };
  /**
   * A link cell is about to open (Ctrl+click, middle click or Ctrl+Enter): `renderer: 'link'`
   * or a HYPERLINK formula. `cancel()` to open it yourself (a router, a dialog) or not at all.
   */
  beforeLinkOpen: { url: string; rowId: string; colId: string };

  // ---- natural-language queries
  /** `grid.ask()` or the question input got an answer: applied, or rejected with errors. */
  queryAnswered: AskResult;
  /** An AI column's hook answered for a batch of rows. */
  aiColumnFilled: {
    colId: string;
    rowIds: string[];
    errors: Array<{ rowId: string; error: string }>;
  };
  /** Smart paste added or changed rows. */
  smartPasted: SmartPasteResult;
}

/** Fields every event payload has. */
export interface EventBase<T = RowData> {
  /** The event name. */
  type: GridEventName;
  /**
   * `'api'` when the event comes from a call to the grid's API (`setSortModel`, `setValue`,
   * `undo`, ...), `'user'` when it comes from the user (click, key, drag, paste). Work that
   * continues after an `await` (inside `save()`, for example) counts as `'user'`.
   */
  origin: 'user' | 'api';
  /** The grid that fired the event. */
  api: GridApi<T>;
}

/** Added to cancelable events (the `before…` ones). */
export interface Cancelable {
  /** Stops the operation. */
  cancel(): void;
  /** True once a handler called `cancel()`. */
  readonly cancelled: boolean;
}

/** Where dropped rows go: before or after the target row, or inside it as its last children. */
export type RowDropPosition = 'before' | 'after' | 'inside';

/** Events whose handlers can call `cancel()`. */
export type CancelableEventName =
  | 'beforeCellValueChange'
  | 'beforeEdit'
  | 'beforePaste'
  | 'beforeFill'
  | 'beforeRowsAdd'
  | 'beforeImport'
  | 'beforeRowsDelete'
  | 'beforeRowMove'
  | 'beforeSave'
  | 'beforeRowForm'
  | 'beforeSort'
  | 'beforeFilter'
  | 'beforeColumnMove'
  | 'beforeLinkOpen';

/** Event names and their payloads. Subscribe with `grid.on(name, handler)`. */
export type GridEvents<T = RowData> = {
  [K in keyof GridEventPayloads<T>]: GridEventPayloads<T>[K] &
    EventBase<T> &
    (K extends CancelableEventName ? Cancelable : unknown);
};

/** The name of any grid event. */
export type GridEventName = keyof GridEventPayloads;

/** Every event name, for wrappers that forward all events. */
export const GRID_EVENTS = [
  'ready',
  'destroy',
  'cellClick',
  'cellDoubleClick',
  'cellContextMenu',
  'cellKeyDown',
  'headerClick',
  'headerDoubleClick',
  'headerContextMenu',
  'headerGroupClick',
  'headerGroupContextMenu',
  'menuItemClick',
  'beforeCellValueChange',
  'cellValueChanged',
  'cellValuesChanged',
  'beforeEdit',
  'editStart',
  'editStop',
  'rowEditStart',
  'rowEditStop',
  'validationError',
  'copy',
  'beforePaste',
  'paste',
  'beforeFill',
  'fill',
  'beforeRowsAdd',
  'beforeImport',
  'imported',
  'rowsAdded',
  'beforeRowsDelete',
  'rowsDeleted',
  'rowsRestored',
  'rowsRemoved',
  'cellConflict',
  'transactionApplied',
  'beforeRowMove',
  'rowsMoved',
  'rowDetailToggled',
  'rowDataChanged',
  'hiddenRowsChanged',
  'pivotChanged',
  'changesCommitted',
  'changesReverted',
  'historyChanged',
  'beforeSave',
  'saveStart',
  'saveEnd',
  'beforeRowForm',
  'rowFormOpen',
  'rowFormSaved',
  'rowFormClose',
  'selectionChanged',
  'rangeChanged',
  'focusChanged',
  'beforeSort',
  'sortChanged',
  'beforeFilter',
  'filterChanged',
  'groupByChanged',
  'rowToggled',
  'allRowsToggled',
  'scroll',
  'viewportChanged',
  'columnsChanged',
  'beforeColumnMove',
  'columnResized',
  'columnMoved',
  'columnPinned',
  'columnInserted',
  'columnRemoved',
  'mergedCellsChanged',
  'freezeChanged',
  'columnVisible',
  'columnGroupOpened',
  'rowsLoaded',
  'rowsLoadError',
  'childrenLoaded',
  'childrenLoadError',
  'pageChanged',
  'stateChanged',
  'noteChanged',
  'cellFormatChanged',
  'protectionChanged',
  'protectionBlocked',
  'beforeLinkOpen',
  'queryAnswered',
  'aiColumnFilled',
  'smartPasted',
] as const satisfies readonly GridEventName[];
