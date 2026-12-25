import type { RowData } from './common';
import type { CellRendererResult, CellStyle, ColumnDef, ValidationMode } from './column';
import type { CellMenuParams, HeaderGroupMenuParams, HeaderMenuParams, MenuItem } from './menu';
import type { CellError, ChangeSet, GroupInfo, RowNode, SaveRow } from './row';
import type { GridState, StatePersistOptions } from './state';
import type { DataSource, ViewportSource } from './server';
import type { PivotConfig, PivotDrillDownParams } from './pivot';
import type { CellFormatEntry, CellNote, SheetProtection, UserFormattingOptions } from './cells';
import type { GridPlugin } from '../core/plugin';
import type { GridModule } from '../core/modules';
import type { LocaleText } from '../core/locale';
import type { KeyBindings } from './keys';
import type { GridComponents } from './controls';
import type { AnyGrid, GridApi } from '../api/Grid';
import type { QueryAssistant } from './query';
import type { SmartPasteHandler } from './ai';
import type { ImageLoader } from '../export/images';
import type { RowFormLayout } from './form';

/** Tree rows (`treeData`): nested (a `children` array) or flat (each row names its parent). */
export interface TreeDataOptions<T = RowData> {
  /**
   * Field that holds child rows (nested data).
   * @defaultValue 'children'
   */
  childrenField?: string;
  /**
   * Field that holds the parent id (flat data). Used when set: the rows are then a flat list,
   * and rows whose parent is not in the list are top-level rows.
   */
  parentIdField?: string;
  /**
   * Field that holds the row id, the one `parentIdField` refers to.
   * @defaultValue 'id'
   */
  idField?: string;
  /**
   * Opens rows when they load: `true` every level, a number that many levels. `expandAll()`,
   * `collapseAll()` and `toggleNode()` do it from code.
   * @defaultValue false
   */
  defaultExpanded?: boolean | number;
  /**
   * Parent rows show, in every column with `aggregate`, the total of the rows below them
   * (the leaf rows that pass the filters) instead of their own value. Those cells are
   * read-only. The footer then totals the leaf rows only.
   * @defaultValue false
   */
  aggregateParents?: boolean;
  /**
   * Lazy children: called when a parent row opens whose children have not loaded. The rows
   * it resolves to become that row's children (not changes, not undoable). While it runs a
   * loading row shows under the parent; on failure an error row with a retry button.
   * `refreshChildren(id)` loads them again. Not used with `dataSource` (the data source gets
   * `parentId` instead). With `gridnova/lite`, needs `lazyTreeModule`.
   */
  getChildren?: (parent: T, params: { node: RowNode<T>; signal: AbortSignal }) => Promise<T[]>;
  /**
   * Which rows can open before their children are known (lazy children, or a `dataSource`
   * tree). A row with children in the data can always open.
   */
  isParent?: (row: T) => boolean;
}

/**
 * Icons the grid draws itself. `sort` points up and is turned for descending,
 * unless `sortDesc` is given. `required` replaces the `*` that marks a required column in the
 * header and the row form.
 */
export type GridIconName =
  'sort' | 'sortDesc' | 'toggle' | 'check' | 'indeterminate' | 'empty' | 'filter' | 'required';

/**
 * An icon from any source:
 * - SVG markup or an SVG element: drawn as a mask in the current text color (like the built-ins)
 * - any other HTML, e.g. an icon font: `'<i class="fa-solid fa-arrow-up"></i>'`
 * - a non-SVG element, cloned for each use
 * - a function returning a fresh node for each use
 */
export type IconSpec = string | Element | (() => Node);

export type SidePanelName = 'columns' | 'filters' | 'pivot';

/** The panel at the right of the grid (`sidePanel`). */
export interface SidePanelOptions {
  /**
   * Tabs to offer, in order; add `'pivot'` for pivot mode.
   * @defaultValue ['columns', 'filters']
   */
  panels?: SidePanelName[];
  /** Panel open at start. Unset: none is open, only the tabs show. */
  open?: SidePanelName;
  /**
   * Width of the open panel in pixels.
   * @defaultValue 260
   */
  width?: number;
}

/** Rows dropped on a target of `grid.addRowDropTarget`. */
export interface RowDropTargetParams<T = RowData> {
  /** The data of the dropped rows. */
  rows: T[];
  /** The row nodes of the dropped rows, in the same order as `rows`. */
  nodes: RowNode<T>[];
  /** The mouse or pointer event of the drop. */
  event: MouseEvent;
}

/** Options of `grid.addRowDropTarget`. */
export interface RowDropTargetOptions<T = RowData> {
  /**
   * Another grid: add copies there and keep the rows here. False: the rows move.
   * @defaultValue false
   */
  copy?: boolean;
  /** Called after the drop. For an element target this is the whole drop. */
  onDrop?: (params: RowDropTargetParams<T>) => void;
}

/**
 * A built-in panel of the status bar: `rows` ("1,200 rows", "35 of 1,200 rows"), `selected`
 * ("3 selected", empty while no row is selected) and `aggregates` (count, sum, … of a
 * selected range of two or more cells).
 */
export type StatusBarPanelName = 'rows' | 'selected' | 'aggregates';

/**
 * A panel of the status bar (`statusBar.panels`). With a built-in id and no `render` it is
 * that built-in panel, placed on `align`; with `render` it is a panel of the app's own, and
 * replaces the built-in panel of the same id.
 */
export interface StatusBarPanel<T = RowData> {
  /**
   * Stable id, set as `data-id` on the panel. Built-in panels have the class
   * `gn-statusbar-panel-<id>`, panels of the app's own `gn-statusbar-custom`.
   */
  id: StatusBarPanelName | (string & {});
  /**
   * Side of the bar: `'left'` (the start, right in a right-to-left grid) or `'right'` (the
   * end). Unset: `'right'` for `aggregates`, else `'left'`.
   */
  align?: 'left' | 'right';
  /**
   * The panel's content: text, an element, `{ html }` or `{ mount }`. Called when the bar is
   * built, and again when `statusBar` or `localeText` changes.
   */
  render?: (api: GridApi<T>) => CellRendererResult;
  /**
   * Called after `render` and whenever the built-in panels update (rows, filters, selection,
   * the selected range, the data). Return content to replace the panel's content, or nothing
   * to keep it (e.g. after changing an element `render` returned).
   */
  update?: (api: GridApi<T>) => CellRendererResult | void;
}

/** The bar under the grid (`statusBar`). */
export interface StatusBarOptions<T = RowData> {
  /**
   * Row count on the left ("1,200 rows", "35 of 1,200 rows · 3 selected").
   * Not used with `panels`: leave `rows` out of the list instead.
   * @defaultValue true
   */
  rows?: boolean;
  /**
   * What to show for a selected range of two or more cells.
   * @defaultValue ['avg', 'count', 'sum']
   */
  aggregates?: Array<'count' | 'sum' | 'avg' | 'min' | 'max'>;
  /**
   * The panels, in order on each side: built-in ids and panels of the app's own. Unset: the
   * row count (with the selected rows) on the left and the range's numbers on the right, as
   * `['rows', 'selected', 'aggregates']` would show them but in one text.
   */
  panels?: Array<StatusBarPanelName | StatusBarPanel<T>>;
}

/** Numbers of a range of cells (`getRangeSummary`). */
export interface RangeSummary {
  /** Cells in the range (data cells of data rows). */
  cells: number;
  /** Cells that are not blank. */
  count: number;
  /** Cells holding a number; `sum`, `avg`, `min` and `max` cover these. */
  numbers: number;
  /** Sum of the numbers; 0 when there are none. */
  sum: number;
  /** Average of the numbers, or null when there are none. */
  avg: number | null;
  /** Smallest number, or null when there are none. */
  min: number | null;
  /** Largest number, or null when there are none. */
  max: number | null;
}

/**
 * How tall rows and headers are (`density`): `compact` is 0.75 times `rowHeight` and
 * `headerHeight`, `comfortable` 1.3 times, `standard` the heights as given.
 */
export type Density = 'compact' | 'standard' | 'comfortable';

/** What the toolbar's export menu offers (`toolbar.exportFormats`). */
export type ToolbarExportFormat = 'csv' | 'excel' | 'pdf' | 'word' | 'print';

/**
 * A built-in toolbar item: the quick search box, a Columns menu (show and hide), the filter
 * builder, a Density menu, an Export menu, Print, Undo, Redo, a separator line, or a spacer
 * that pushes the items after it to the far end.
 */
export type ToolbarItemName =
  | 'search'
  | 'columns'
  | 'filterBuilder'
  | 'density'
  | 'export'
  | 'print'
  | 'undo'
  | 'redo'
  | 'separator'
  | 'spacer';

/** An item of your own in the toolbar: a button, a button with a menu, or any content. */
export interface ToolbarButton<T = RowData> {
  /** Stable id, set as `data-id` on the item. */
  id: string;
  /** Text of the button, also its accessible name. */
  label?: string;
  /** Any icon: SVG / HTML string, element, or a function returning a node. */
  icon?: IconSpec;
  /** Tooltip. Unset: the `label`. */
  title?: string;
  /**
   * Shows the button disabled: it ignores presses. Read when the toolbar is built.
   * @defaultValue false
   */
  disabled?: boolean;
  /** Runs when the button is pressed. */
  onClick?: (api: GridApi<T>) => void;
  /** A menu the button opens instead. A function is asked each time it opens. */
  items?: MenuItem[] | (() => MenuItem[]);
  /**
   * Content instead of a button (element, `{ html }`, `{ mount }`, text). The grid leaves
   * its keyboard to the content.
   */
  render?: (api: GridApi<T>) => CellRendererResult;
}

export type ToolbarItem<T = RowData> = ToolbarItemName | ToolbarButton<T>;

/** The bar above the grid (`toolbar`). */
export interface ToolbarOptions<T = RowData> {
  /**
   * Items in order.
   * @defaultValue ['search', 'spacer', 'columns', 'filterBuilder', 'density', 'export']
   */
  items?: ToolbarItem<T>[];
  /**
   * What the Export menu offers, in order. `word` shows only when the grid has `exportWord`.
   * Unless this is set, the menu lists only the formats the grid can write (its modules).
   * @defaultValue ['csv', 'excel', 'pdf', 'word', 'print']
   */
  exportFormats?: ToolbarExportFormat[];
  /** Options passed to the export the menu runs: file names, PDF fonts, … */
  exportOptions?: {
    csv?: ExportOptions;
    excel?: ExportOptions;
    pdf?: PdfOptions;
    print?: PrintOptions;
    word?: Record<string, unknown>;
  };
  /**
   * Milliseconds after the last key before the search box filters.
   * @defaultValue 250
   */
  searchDelay?: number;
}

/** What a list view item is drawn for (`listView.renderer`). */
export interface ListItemParams<T = RowData> {
  /** The row's data. */
  data: T;
  /** The row's node. */
  node: RowNode<T>;
  /** Index of the row among the displayed rows (of the page shown). */
  rowIndex: number;
  /** The grid's API. */
  api: GridApi<T>;
}

/** Rows as cards instead of table rows (`listView`). */
export interface ListViewOptions<T = RowData> {
  /** Draws one row: an element, `{ html }`, `{ mount }` (a framework component) or text. */
  renderer: (params: ListItemParams<T>) => CellRendererResult;
  /**
   * Grid width in pixels below which rows show as cards; at or above it the grid is a table.
   * Leave it out to always show cards.
   */
  breakpoint?: number;
  /**
   * Height of a card in pixels, or `'auto'` to fit each card's content. Unset: three times
   * `rowHeight`.
   */
  rowHeight?: number | 'auto';
}

/** What a detail panel is drawn for (`detailRenderer`, `detailHeight`). */
export interface DetailParams<T = RowData> {
  /** The data of the row the panel opens under. */
  data: T;
  /** The node of that row. */
  node: RowNode<T>;
}

/** The options of `createGrid`. Most can be changed later with `setOptions`. */
export interface GridOptions<T = RowData> {
  // ---- columns and rows
  /** Columns. A column with `children` is a header group. */
  columns: ColumnDef<T>[];
  /**
   * Rows. Not used with `dataSource`.
   * @defaultValue []
   */
  rowData?: T[];
  /**
   * Stable row ids. Needed for `getNode`, `setValue`, `deleteRows([id])`, saving and live
   * data. Unset (or a duplicate id): the grid generates an id for the row.
   */
  getRowId?: (row: T) => string | number;
  /** Defaults merged under every column's own definition. */
  defaultColumn?: Partial<ColumnDef<T>>;
  /**
   * Columns without `type` take one from their values: number, date (`Date` objects or ISO
   * date strings), boolean, else text, so they get the matching editor, filter, alignment and
   * format. `true` looks at the first 20 rows, a number at that many. Worked out again when
   * the rows or columns are replaced. Columns with `options`, `lookup`, `formula` or
   * `formulas` are left alone.
   * @defaultValue false
   */
  inferTypes?: boolean | number;

  // ---- sizing
  /**
   * Height of a row in pixels. `density` scales it.
   * @defaultValue 34
   */
  rowHeight?: number;
  /**
   * Height of each header row in pixels (every level of header groups, then the column
   * headers). `density` scales it; a column's `autoHeaderHeight` can make a row taller.
   * @defaultValue 38
   */
  headerHeight?: number;
  /**
   * Columns grow to fill the grid's width when they are narrower than it, in proportion to their
   * widths. They never shrink below their width: a wider set scrolls. Columns with `flex`,
   * pinned columns and columns whose width was set by hand are left alone.
   * @defaultValue true
   */
  fitColumns?: boolean;
  /**
   * What autosize (the header menu's Autosize items, `autoSizeColumns`) does with the width it
   * measured. `true`: it becomes the column's own width, as if set in its
   * definition, so `fitColumns` still grows the columns to fill the grid and `flex` columns
   * keep filling what is left. `false`: each column is held at exactly its content width, as
   * if resized by hand, and the grid may leave room on the right.
   * @defaultValue true
   */
  autoSizeFill?: boolean;
  /**
   * Room for the vertical scrollbar. `'auto'`: it takes its room from the columns when there are
   * more rows than fit, so columns that fill the grid get narrower as rows are added. `'stable'`:
   * its room is always kept, so the columns have the same width with few rows and with many.
   * @defaultValue 'auto'
   */
  scrollbarGutter?: 'auto' | 'stable';
  /**
   * Height of a row, when rows differ. Return nothing for the default `rowHeight`.
   * Called again when the data changes.
   */
  getRowHeight?: (params: { data: T; node: RowNode<T> }) => number | null | undefined;
  /**
   * Extra rows rendered above and below the viewport.
   * @defaultValue 6
   */
  rowBuffer?: number;

  // ---- master-detail and pinned rows
  /**
   * Master–detail: content shown under a row when it is opened with its toggle: an
   * element, `{ html }`, `{ mount }` (a framework component, another grid) or text.
   * The toggle sits in the column with `detailToggle`, else the first data column.
   */
  detailRenderer?: (params: DetailParams<T>) => CellRendererResult;
  /**
   * Height of a detail panel in pixels, per row with a function, or `'auto'` to fit the
   * content.
   * @defaultValue 240
   */
  detailHeight?: number | 'auto' | ((params: DetailParams<T>) => number);
  /** Which rows can be opened. Unset: every data row. */
  isRowMaster?: (data: T) => boolean;
  /**
   * Rows that stay under the header (totals, a summary): not sorted, filtered, paged or
   * edited. `setPinnedRows` changes them.
   */
  pinnedTopRowData?: T[];
  /** Rows that stay above the footer, as `pinnedTopRowData` does under the header. */
  pinnedBottomRowData?: T[];

  // ---- layout and chrome
  /**
   * Tabs at the right edge that open a Columns panel (show, hide, reorder, group by), a
   * Filters panel and, when listed, a Pivot panel. With `gridnova/lite`, needs
   * `sidePanelModule`.
   * @defaultValue false
   */
  sidePanel?: boolean | SidePanelOptions;
  /**
   * A bar above the grid with a quick search box, Columns, Filters, Density and Export menus,
   * print, undo / redo and items of your own. `true` shows the default items; a list gives
   * the items.
   * @defaultValue false
   */
  toolbar?: boolean | ToolbarItem<T>[] | ToolbarOptions<T>;
  /**
   * Row and header height: `compact` (0.75 times `rowHeight` / `headerHeight`), `standard`
   * or `comfortable` (1.3 times). The toolbar's Density menu and `setDensity` change it.
   * @defaultValue 'standard'
   */
  density?: Density;
  /**
   * Hides columns that do not fit the grid's width, lowest `hidingPriority` first (never the
   * last data column), and shows their values in an expandable row detail opened from a +
   * column.
   * @defaultValue false
   */
  responsive?: boolean;
  /**
   * Shows rows as cards drawn by `renderer`, below `breakpoint` pixels or always. Sort, filter,
   * selection, grouping and virtual scrolling keep working.
   */
  listView?: ListViewOptions<T>;
  /**
   * Right-to-left layout for Arabic, Hebrew, …: the first column at the right, pinned
   * `left` columns at the right edge, text and arrow keys right to left.
   * @defaultValue false
   */
  rtl?: boolean;

  // ---- accessibility
  /** Accessible name of the grid, read by screen readers ("Orders"). */
  ariaLabel?: string;
  /**
   * A polite live region reads sort, filter and grouping changes, keyboard column resizes and
   * keyboard row moves out to screen readers ("Sorted by Amount, descending"). Changes within
   * 300 ms are read once. The texts are the `announce…` keys of `localeText`. `false` silences
   * it.
   * @defaultValue true
   */
  announcements?: boolean;

  // ---- status bar and AI
  /**
   * A bar under the grid with the row count and, for a selected range, its count, sum and
   * average, as in a spreadsheet; `panels` picks and orders its panels and adds the app's
   * own.
   * @defaultValue false
   */
  statusBar?: boolean | StatusBarOptions<T>;
  /**
   * Natural-language queries: turns a question ("orders over 1,000 in Hanoi, newest first")
   * into a view (sort, filters, grouping, pivot) that the grid checks and applies as one undo
   * step. Typically calls the app's own language model; the grid has no provider or network.
   * Used by `grid.ask()` and by an input in the status bar. See `QueryAssistant`. With
   * `gridnova/lite`, needs `aiModule`.
   */
  queryAssistant?: QueryAssistant;
  /**
   * With `queryAssistant`: show the question input in the status bar.
   * @defaultValue true
   */
  queryBar?: boolean;
  /**
   * Smart paste: turns free text (an e-mail, an address) into rows, typically with the app's
   * language model. Ctrl+Shift+V, the cell menu's Smart paste and `grid.smartPaste()` use it;
   * the values are checked as a paste's are. See `SmartPasteHandler`. With `gridnova/lite`,
   * needs `aiModule`.
   */
  smartPaste?: SmartPasteHandler;

  // ---- editing
  /**
   * Grid-wide default for the columns' `editable`.
   * @defaultValue false
   */
  editable?: boolean;
  /**
   * What Enter, F2, typing and double click open: `cell` one cell's editor; `row` editors in
   * every editable cell of the row, checked and saved together as one undo step (Enter), or
   * cancelled together (Escape); `form` the row form (`openRowForm`) on that row, with the
   * keyboard in that column's field.
   * @defaultValue 'cell'
   */
  editType?: 'cell' | 'row' | 'form';
  /**
   * Layout of the row form (`openRowForm`, `editType: 'form'`): field order, groups with
   * titles, fields per line. Columns hidden in the grid show in the form when listed here.
   */
  form?: RowFormLayout;
  /**
   * Adds a column pinned right with an Edit button on each row, and Save / Cancel on the row
   * being edited (full-row editing, whatever `editType` is).
   * @defaultValue false
   */
  rowEditActions?: boolean;
  /**
   * Where `addRows` (and the add-row form) puts new rows when no `index` is given.
   * `focused`: under the focused row, or at the top of the page shown when no row is
   * focused. `top`: at the top of the page shown (of all rows without pages). `bottom`: after
   * the last row. With a `dataSource`, new rows always go on top until they are saved.
   * @defaultValue 'focused'
   */
  newRowPosition?: 'focused' | 'top' | 'bottom';
  /**
   * Hide rows marked deleted (until they are saved) instead of showing them struck through.
   * Not available with a `dataSource`.
   * @defaultValue false
   */
  hideDeletedRows?: boolean;
  /**
   * Most steps kept in the undo history; the oldest go first.
   * @defaultValue 100
   */
  undoLimit?: number;

  // ---- selection and row columns
  /**
   * How many rows can be selected. `none` turns row selection off; with `single` or
   * `multiple`, a click selects the row (unless `checkboxColumn` is on).
   * @defaultValue 'multiple'
   */
  rowSelection?: 'none' | 'single' | 'multiple';
  /**
   * Adds a pinned checkbox column for row selection. Drag down it to select (or clear) every
   * row it passes; Shift+click selects from the last row clicked. A click elsewhere in the row
   * then no longer selects it.
   * @defaultValue false
   */
  checkboxColumn?: boolean;
  /**
   * Adds a pinned row number column. Click a number to select the whole row's cells.
   * @defaultValue false
   */
  rowNumbers?: boolean;
  /**
   * Adds a pinned column that shows each row's unsaved state: I (added), U (changed), D
   * (deleted); blank when unchanged. Hover for an explanation.
   * @defaultValue false
   */
  statusColumn?: boolean;

  // ---- filtering
  /**
   * Shows a filter input under each header.
   * @defaultValue false
   */
  filterRow?: boolean;
  /**
   * Excel-style filter popup from a button on each header: sort, up to two conditions, and
   * a searchable list of the column's values to tick.
   * @defaultValue true
   */
  filterMenu?: boolean;
  /**
   * The filter popup of every date column lists its values as a tree of years, months and
   * days. A column's own `filterTree` wins. False: a flat list.
   * @defaultValue false
   */
  filterTree?: boolean;
  /**
   * Adds a "Filter builder…" entry to the header menu and to the side panel's filters panel.
   * The builder (`openFilterBuilder`) is a dialog for a filter across columns, with and / or
   * groups. The API works without this option. The header menu item has id `filterBuilder`
   * and is checked while an advanced filter is set.
   * @defaultValue false
   */
  filterBuilder?: boolean;

  // ---- totals
  /** Shows the aggregate footer. Unset: shown when a column has `aggregate`. */
  footer?: boolean;
  /**
   * With group by: where a group shows its totals. `'top'` in the group row; `'bottom'` in a
   * total row under the group's rows while it is open (the open group row then leaves its
   * total cells empty; a closed one still shows them).
   * @defaultValue 'top'
   */
  groupTotalRow?: 'top' | 'bottom';
  /**
   * A row with the totals of every row that passes the filters. `'top'` / `'bottom'`: the
   * first / last row of the list, scrolling with the rows. `'pinnedBottom'`: the footer,
   * which stays above the bottom edge. Unless `footer` is set, the footer then shows only
   * for `'pinnedBottom'`. Unset: no total row (the footer as `footer` says).
   */
  grandTotalRow?: 'top' | 'bottom' | 'pinnedBottom';
  /**
   * Most numbers (8 bytes each) the grid keeps between value pushes so the footer and group
   * totals move by the difference instead of reading every row: one per row and aggregate
   * column, and per row and grouping level in a grouped list. Above it a push adds the totals
   * up from the rows, as any other change does. The default is 2^24 (128 MB); `0` keeps none.
   * @defaultValue 16777216
   */
  totalsCacheSize?: number;

  // ---- spreadsheet
  /**
   * Spreadsheet mode: column letters (A, B, C…) over the headers, row numbers, a name box
   * with the active cell's address (type `B12` and Enter to go there; Ctrl+G focuses it) and
   * a formula bar that edits the raw value or formula of the active cell. Addresses are the
   * ones formulas use. `true` turns every part on.
   * @defaultValue false
   */
  spreadsheet?: boolean | SpreadsheetOptions;
  /**
   * Named ranges and constants for formulas, as in Excel's Name Manager: name → reference or
   * formula, such as `{ Prices: 'C1:C20', TaxRate: '0.1', Rates: 'Sheet2!$A$1:$B$5' }`. A
   * column or field of the same name wins. Change them with `defineName`.
   */
  names?: Record<string, string>;
  /**
   * Formulas read dates as Excel serial numbers (days since 1899-12-30, 45292 is 2024-01-01):
   * `=A1*1` gives a day number, `YEAR(45292)` reads it as a date, a number a formula gives
   * in a date column shows as a date and a date in a number column as its serial. False:
   * dates stay dates and count in milliseconds where a number is needed.
   * @defaultValue false
   */
  dateSerials?: boolean;
  /**
   * Cells merged into one box, as Excel's Merge Cells: each area covers the rows and columns
   * of `rowIds` / `colIds`, or `rowSpan` rows and `colSpan` columns from its anchor (`rowId`,
   * `colId`) in display order, read once when the anchor shows. The box
   * shows, edits and validates the value of its first cell. Users merge and unmerge from the
   * cell menu in spreadsheet mode; `mergeCells` / `unmergeCells` do it from code.
   */
  mergeCells?: MergeArea[];
  /**
   * Freeze panes, as in Excel: the first `rows` rows in view stay at the top while the
   * others scroll, and the first `columns` data columns are pinned left. Change it with
   * `freezePanes` (or the cell menu in spreadsheet mode).
   */
  freeze?: FreezePanes;

  // ---- grouping, tree and pivot
  /**
   * Column ids or fields to group rows by, outermost first; `'date:month'` groups dates by an
   * interval.
   * @defaultValue []
   */
  groupBy?: string[];
  /**
   * A bar above the header: drag a column header onto it to group rows by that column;
   * drag the chips to reorder or off the bar to ungroup. With `gridnova/lite`, needs
   * `groupPanelModule`.
   * @defaultValue false
   */
  groupPanel?: boolean;
  /**
   * Opens group rows when they are made: `true` every level, a number that many levels.
   * @defaultValue false
   */
  groupDefaultExpanded?: boolean | number;
  /**
   * While the rows of an open group (grouping or tree data) scroll under the header, its group
   * row stays pinned there, with its parents' rows stacked above it; click one to collapse its
   * group.
   * @defaultValue false
   */
  stickyGroupRows?: boolean;
  /**
   * With group by, a filter on a column with `aggregate` tests each group's aggregate
   * (its sum, avg, ...) instead of the rows, like SQL HAVING. Groups that fail are hidden.
   * Nested groups are tested from the deepest level up. Filters on other columns, the quick
   * filter and the advanced filter still test rows. The filter row of such a column shows a
   * `Σ` placeholder.
   * @defaultValue false
   */
  groupAggFiltering?: boolean;
  /** With group by, keeps only the groups this returns true for (level 0 is the outermost). */
  groupFilter?: (group: GroupInfo<T>, level: number) => boolean;
  /**
   * Tree rows: rows that contain other rows, nested (a `children` array) or flat (each row
   * names its parent). `true` takes the defaults of `TreeDataOptions`. Filters keep the
   * parents of the rows that pass, and sorting sorts each level on its own.
   */
  treeData?: TreeDataOptions<T> | boolean;
  /**
   * Starts in pivot mode with these settings. See `setPivot`. Not with `dataSource`. With
   * `gridnova/lite`, needs `pivotModule`.
   */
  pivot?: PivotConfig<T>;
  /**
   * In pivot mode, double-click (or Enter) on a value cell, a subtotal or a footer total
   * opens the source rows behind its number. `true`: in a dialog with a read-only grid of
   * them; a function gets them instead, to show them its own way.
   * @defaultValue false
   */
  pivotDrillDown?: boolean | ((params: PivotDrillDownParams<T>) => void);

  // ---- appearance
  /**
   * Extra classes on the root, separated by spaces: a built-in theme such as `gn-theme-dark`,
   * or your own class to hang styles on.
   */
  theme?: string;
  /**
   * The `id` of the grid's root element (`.gn-root`), so a page's CSS can style one grid of
   * several: `#orders .gn-header-cell { … }`. Menus, drop-downs and dialogs open inside the
   * root, so the id reaches them too.
   */
  id?: string;
  /** Locale for number and date formatting, e.g. `vi-VN`. Unset: the browser's. */
  locale?: string;
  /**
   * Replaces the grid's own icons, from any icon set. See `IconSpec`.
   * The React, Vue, Svelte and Angular wrappers also take icon components here.
   */
  icons?: Partial<Record<GridIconName, IconSpec>>;
  /**
   * Your own controls in place of the grid's, e.g. `{ select: (p) => myDropdown(p) }`: every
   * drop-down of the grid (editors, filter row, filter menu and builder, pager, row form,
   * side panel) is then built by it. See `SelectParams`. Wins over `nativeControls`.
   */
  components?: GridComponents;
  /**
   * The browser's own controls (`<select>`, date and time boxes) instead of the grid's themed
   * ones: `true` always, `'touch'` on touch screens only (where the phone's picker is easier).
   * @defaultValue false
   */
  nativeControls?: boolean | 'touch';
  /**
   * Overrides for the texts the grid shows (translations): `noRows`, `total`, `loading`, … .
   * Unset: English, the only language in the package. `DEFAULT_LOCALE_TEXT` has every key.
   */
  localeText?: Partial<LocaleText>;
  /**
   * Shows a spinner over the body and marks the grid `aria-busy`; a string replaces
   * `localeText.loading`. The header stays usable. See also `grid.setLoading`.
   * @defaultValue false
   */
  loading?: boolean | string;
  /** Extra classes on a row (separated by spaces), from its node; nothing for none. */
  rowClass?: (node: RowNode<T>) => string | undefined;
  /** Inline styles for a row (each pane's row element). Leave position and size to the grid. */
  rowStyle?: (node: RowNode<T>) => CellStyle | undefined;
  /**
   * Cells light up for a moment when their value changes (edits, paste, `setValue`…):
   * green when a number went up, red when it went down. A column's `flash` overrides it.
   * With `gridnova/lite`, needs `flashModule`.
   * @defaultValue false
   */
  flashChanges?: boolean;
  /**
   * How long a flash lasts, in milliseconds.
   * @defaultValue 1000
   */
  flashDuration?: number;
  /**
   * Rows slide to their new place after sorting, filtering, opening or closing a group, moving,
   * adding or removing rows. Rows coming from outside the viewport just appear; nothing moves
   * when the system asks for reduced motion.
   * @defaultValue false
   */
  animateRows?: boolean;
  /**
   * The grid shakes for a moment when something the user did cannot be completed: a value that
   * is rejected, a save that is refused or fails, a change to a protected cell, a row dropped
   * where it cannot go. When the system asks for reduced motion, a border shows instead. For
   * an action your own code refuses, call `shake()`.
   * @defaultValue true
   */
  shakeOnRefusal?: boolean;

  // ---- menus
  /**
   * The right-click menu of column headers. `false` turns it off; a function gets the
   * built-in items and returns the items to show (add, remove, reorder).
   * A `headerContextMenu` handler that calls `event.preventDefault()` also skips it.
   * @defaultValue true
   */
  headerMenu?: boolean | ((params: HeaderMenuParams<T>) => MenuItem[]);
  /**
   * Right-click menu on group headers (columns with `children`): pin, autosize and hide the
   * group, and show / hide columns. `false` turns it off; a function edits the built-in items.
   * Off as well when `headerMenu` is false.
   * @defaultValue true
   */
  headerGroupMenu?: boolean | ((params: HeaderGroupMenuParams<T>) => MenuItem[]);
  /**
   * The right-click menu of body cells. `false` turns the built-in one off; a function gets
   * the built-in items (notes, cell formats: often none) and returns the items to show, so an
   * app adds its own next to them. An empty list leaves the browser's menu. The function runs
   * for every cell, group and special cells included. A `cellContextMenu` handler that calls
   * `event.preventDefault()` skips it.
   * @defaultValue true
   */
  cellMenu?: boolean | ((params: CellMenuParams<T>) => MenuItem[]);

  // ---- ranges, clipboard and keys
  /**
   * Cell ranges: drag or Shift+click to select a block of cells, Ctrl+A for the whole sheet.
   * `false` also removes the fill handle.
   * @defaultValue true
   */
  enableRangeSelection?: boolean;
  /**
   * The small square on the range: drag it to copy the range or continue its series into the
   * cells next to it (numbers, dates, "Item 1"). Hold Ctrl to switch between copy and series.
   * One undo step; read-only cells are skipped. Shown when some column is editable.
   * @defaultValue true
   */
  fillHandle?: boolean;
  /**
   * A paste takes the cell formats (bold, colors, fill, alignment, borders, fonts, number
   * formats) the copying app put in its HTML: Excel, LibreOffice Calc, Google Sheets or another
   * grid.
   * @defaultValue false
   */
  pasteFormats?: boolean;
  /**
   * A paste of a table with merged areas (`colspan` / `rowspan` in the clipboard's HTML, as
   * Excel, LibreOffice Calc, Google Sheets and the grid write them) merges those cells in the
   * grid, and the cells pasted over lose the merged areas they had, as in Excel.
   * @defaultValue false
   */
  pasteMerges?: boolean;
  /**
   * Copy, cut and paste with Ctrl+C / Ctrl+X / Ctrl+V.
   * @defaultValue true
   */
  enableClipboard?: boolean;
  /**
   * Moves the grid's own key actions to other keys, or turns them off with null:
   * `{ find: 'Mod+Shift+F', clear: null }`. `Mod` is Ctrl, or Cmd on a Mac. Actions left out
   * keep their keys.
   */
  keyBindings?: KeyBindings;

  // ---- state and pagination
  /**
   * State to start with (column order, widths, sort, filter, grouping, open rows, …), e.g. from
   * `getState()`.
   */
  initialState?: GridState;
  /**
   * Keeps the state in `localStorage` under this key (or `{ key, parts, storage }`), and
   * restores it when the grid is created. What was saved wins over `initialState`.
   */
  persistState?: string | StatePersistOptions;
  /**
   * Shows rows a page at a time, with a page bar under the grid. Row indexes in the API
   * (`getNodeAt`, ranges, focus) are positions on the current page.
   * @defaultValue false
   */
  pagination?: boolean;
  /**
   * Rows per page.
   * @defaultValue 100
   */
  pageSize?: number;
  /**
   * Choices in the page bar's "Rows per page"; `[]` hides it.
   * @defaultValue [20, 50, 100, 500]
   */
  pageSizes?: number[];

  // ---- server and live data
  /**
   * Rows from a server: the grid asks for blocks of rows as they scroll into view, and sends
   * sort, filters and quick filter along. `rowData` is not used. With `gridnova/lite`, needs
   * `serverRowsModule`.
   */
  dataSource?: DataSource<T>;
  /**
   * With `dataSource` and `groupBy`: the number of data rows in a group row from the server,
   * shown next to the group label. Without it no count is shown.
   */
  getChildCount?: (groupRow: T) => number | undefined;
  /**
   * Rows per request with `dataSource`.
   * @defaultValue 100
   */
  serverBlockSize?: number;
  /**
   * Blocks kept in memory with `dataSource`; the ones seen longest ago go first.
   * @defaultValue 100
   */
  serverMaxBlocks?: number;
  /**
   * Requests at the same time with `dataSource`.
   * @defaultValue 2
   */
  serverMaxRequests?: number;
  /**
   * Live values for the rows in view: the grid subscribes for the rows on screen and applies
   * what the source pushes, as `applyTransaction` updates. Needs `getRowId`. Works with
   * `rowData` and with a `dataSource`; cells flash as `flashChanges` and `flash` say.
   */
  viewportSource?: ViewportSource<T>;
  /**
   * Milliseconds the rows in view must stay the same before the grid subscribes.
   * @defaultValue 100
   */
  viewportDebounce?: number;

  // ---- find, notes and formats
  /**
   * Ctrl+F opens a find bar, Ctrl+H find and replace.
   * @defaultValue true
   */
  findBar?: boolean;
  /**
   * Milliseconds of hover before a tooltip shows.
   * @defaultValue 500
   */
  tooltipDelay?: number;
  /**
   * Lets the user add, edit and delete cell notes: "Add / Edit / Delete note" in the cell's
   * right-click menu, and Shift+F2. Notes set with `cellNotes` or `setNote` show (corner mark
   * and tooltip) whether this is on or not.
   * @defaultValue false
   */
  notes?: boolean;
  /** Notes to start with: `{ rowId, colId, text }` each. */
  cellNotes?: CellNote[];
  /**
   * Lets the user format cells: Ctrl+B / I / U and bold, italic, underline, text color, fill
   * and alignment in the cell's right-click menu, on the selected range. An object picks the
   * menu's colors. Formats set with `cellFormats` or `setCellFormat` show either way.
   * @defaultValue false
   */
  userFormatting?: boolean | UserFormattingOptions;
  /** Cell formats to start with: `{ rowId, colId, format }` each. */
  cellFormats?: CellFormatEntry[];
  /**
   * Sheet protection, as Excel's Protect Sheet: `true` or an object protects the sheet, and
   * the user can then change only cells whose format has `locked: false` (every cell is
   * locked by default); the object's `allow…` flags say what else stays allowed. `false`
   * leaves the sheet unprotected but adds "Locked" to the cell menu of `userFormatting`.
   * Code (`setValue`, `applyTransaction`…) is not stopped. Change it with `protectSheet` /
   * `unprotectSheet`. Unset: no protection.
   */
  protection?: boolean | SheetProtection;

  // ---- extension and integration
  /** Plugins, set up in order when the grid is created. */
  plugins?: GridPlugin<T>[];
  /**
   * Feature modules for this grid (`gridnova/lite`): `[excelModule, pdfModule, …]` from
   * `gridnova/modules`. The `gridnova` entry registers every module, so it needs none.
   * Read when the grid is created.
   */
  modules?: GridModule[];
  /**
   * Turns whatever a cell or header renderer returned into something the grid can show.
   * Used by the React and Vue wrappers to accept components; rarely needed directly.
   */
  adaptContent?: (out: unknown) => CellRendererResult;
  /**
   * Grids whose columns stay lined up with this one's, both ways: horizontal scroll, column
   * widths, order, visibility and pinning follow each other for the columns they share by
   * `colId`. On creation this grid takes the layout of the first grid listed. For a totals
   * grid under a main grid, or a second header. See `setAlignedGrids`. With `gridnova/lite`,
   * needs `alignedGridsModule`.
   */
  alignedGrids?: AnyGrid[];
  /**
   * The page's Content Security Policy nonce. The grid sets no inline style the policy refuses;
   * this is only given to the `<style>` of the `print()` frame in a browser without
   * constructable stylesheets (which need no nonce).
   */
  cspNonce?: string;

  // ---- validation and saving
  /**
   * Cross-field validation, run with the column validators. Return messages keyed by
   * column id (or `_row` for the row as a whole).
   */
  rowValidator?: (row: T) => Record<string, string> | void;
  /**
   * Check the whole row (every column and `rowValidator`) after each change to it, instead
   * of only the changed cells and the columns that depend on them.
   * @defaultValue false
   */
  validateRowOnEdit?: boolean;
  /**
   * What happens to a value that fails its checks: `blocking` rejects it, `highlight` writes it
   * and marks the cell. Unset: the cell editor blocks, pastes, fills and API writes highlight.
   */
  validationMode?: ValidationMode;
  /**
   * Milliseconds an `asyncValidator` may take. After that its request is aborted and the cell
   * is marked `localeText.asyncValidationTimedOut`, so `save()` does not wait forever. `0`
   * waits without a limit.
   * @defaultValue 15000
   */
  asyncValidationTimeout?: number;
  /** Default handler for `grid.save()`: send the changes to your API. */
  onSave?: SaveHandler<T>;
  /** Asked before `grid.confirmDeleteRows()` deletes. Unset: the browser's `confirm()`. */
  confirmDelete?: (rows: T[]) => boolean | Promise<boolean>;
}

/** What `grid.save()` hands to your API call. */
export interface SavePayload<T = RowData> extends ChangeSet<T> {
  /** All changed rows in one list, with `_status` I / U / D. */
  rows: SaveRow<T>[];
}

/**
 * What your save handler may return. All optional: return nothing when the server just says OK.
 */
export interface SaveResponse<T = RowData> {
  /** Values to write back into rows after saving, e.g. ids the server created. */
  updates?: Array<{ rowId: string | number; values: Partial<T> }>;
  /**
   * Server-side validation errors. When present nothing is committed, the cells are marked
   * and the first one gets the focus, with its message in a tooltip.
   */
  errors?: CellError[];
}

export type SaveHandler<T = RowData> = (
  payload: SavePayload<T>,
) => Promise<SaveResponse<T> | void> | SaveResponse<T> | void;

/** What `grid.save()` resolves to. */
export interface SaveResult {
  /** True when the changes were saved and committed, or there was nothing to save. */
  ok: boolean;
  /** Rows sent to the handler. */
  saved: number;
  /**
   * The cells that stopped the save: client validation errors (`reason: 'invalid'`) or the
   * handler's `errors` (`reason: 'server'`). Empty otherwise.
   */
  errors: Array<{ rowId: string; colId?: string; message: string }>;
  /**
   * Why it did not save: client validation, server errors, an exception, or a `beforeSave`
   * handler that cancelled it.
   */
  reason?: 'invalid' | 'server' | 'exception' | 'cancelled';
  /** With `reason: 'exception'`: what the handler threw (or a save already in progress). */
  error?: unknown;
}

/** `print()`: the export options, plus page setup. */
export interface PrintOptions extends Omit<
  ExportOptions,
  'fileName' | 'sheetName' | 'separator' | 'formatted'
> {
  /** Heading above the table, and the document title. */
  title?: string;
  /** Page orientation. Unset: the browser's choice. */
  orientation?: 'portrait' | 'landscape';
  /**
   * Text size in px.
   * @defaultValue 11
   */
  fontSize?: number;
}

/** A TrueType (`.ttf`) font file: glyf outlines, not CFF (`.otf`) and not a collection. */
export type PdfFontData = ArrayBuffer | Uint8Array;

/** `getPdfBytes()` / `exportPdf()`: the print options, plus paper and fonts. */
export interface PdfOptions extends Omit<PrintOptions, 'fontSize' | 'orientation'> {
  /**
   * Download name (`exportPdf` only); `.pdf` is added when missing.
   * @defaultValue 'export'
   */
  fileName?: string;
  /**
   * Paper size.
   * @defaultValue 'a4'
   */
  pageSize?: 'a4' | 'letter';
  /**
   * Page orientation. Unset: portrait, or landscape when the columns at their grid widths
   * would not fit a portrait page.
   */
  orientation?: 'portrait' | 'landscape';
  /**
   * Text size in points.
   * @defaultValue 9
   */
  fontSize?: number;
  /**
   * Page margin in points (34 is 12 mm).
   * @defaultValue 34
   */
  margin?: number;
  /**
   * TrueType fonts to embed, for text outside Latin-1 (Vietnamese, CJK, …). Without
   * `regular` the built-in Helvetica is used and characters it cannot show print as `?`.
   * Only the glyphs the document draws are embedded (see `subsetFonts`). Without `bold`,
   * bold text is drawn by stroking the regular font.
   *
   * `families` maps font names to their files: with `includeCellFormats`, a cell whose
   * format names a font (`fontFamily`, the first name of a list, case ignored) is drawn in
   * it, and in its `bold` file when bold (else the stroked regular). Cells naming a font not
   * given use `regular` / `bold` as before.
   */
  fonts?: {
    regular?: PdfFontData;
    bold?: PdfFontData;
    families?: Record<string, PdfFontData | { regular: PdfFontData; bold?: PdfFontData }>;
  };
  /**
   * Embed only the glyphs used from `fonts` (a subset font), not the whole file. `false`
   * embeds the files as given, e.g. for a PDF that is edited afterwards.
   * @defaultValue true
   */
  subsetFonts?: boolean;
  /**
   * Flate-compress the page contents and the embedded fonts.
   * @defaultValue true
   */
  compress?: boolean;
  /**
   * Charts (from `openChart` / `openPivotChart`) on pages after the table, as pictures. Only
   * `getPdfBytesAsync` and `exportPdf` draw them; `getPdfBytes` leaves them out.
   */
  charts?: ExportChart[];
}

/**
 * A chart to put in an export: an open chart handle (`openChart`, `openPivotChart`), or
 * anything that draws itself on a canvas.
 */
export interface ExportChart {
  /**
   * Draws the chart on a new canvas, at `scale` times its size on screen. The exports call it
   * with 2.
   */
  toCanvas(scale?: number): Promise<HTMLCanvasElement>;
}

/** `getWordBytes()` / `exportWord()`: the print options, plus paper and font. */
export interface WordOptions extends Omit<PrintOptions, 'fontSize' | 'orientation'> {
  /**
   * Download name (`exportWord` only); `.docx` is added when missing.
   * @defaultValue 'export'
   */
  fileName?: string;
  /**
   * Paper size.
   * @defaultValue 'a4'
   */
  pageSize?: 'a4' | 'letter';
  /**
   * Page orientation. Unset: portrait, or landscape when the columns at their grid widths
   * would not fit a portrait page.
   */
  orientation?: 'portrait' | 'landscape';
  /**
   * Text size in points.
   * @defaultValue 9
   */
  fontSize?: number;
  /**
   * Page margin in points (34 is 12 mm).
   * @defaultValue 34
   */
  margin?: number;
  /**
   * Font family; Word substitutes a similar font when the reader does not have it.
   * @defaultValue 'Calibri'
   */
  fontFamily?: string;
  /**
   * "Page x of y" in the footer (`localeText.pdfPageNumber`).
   * @defaultValue true
   */
  pageNumbers?: boolean;
}

/** What to export: CSV (`exportCsv`, `getCsv`) and Excel (`exportExcel`, `getExcelBytes`). */
export interface ExportOptions {
  /**
   * Download name; the extension (`.csv`, `.xlsx`) is added when missing.
   * @defaultValue 'export'
   */
  fileName?: string;
  /**
   * Excel: charts (from `openChart` / `openPivotChart`) as pictures under the rows, one under
   * the other. Only the async exports (`getExcelBytesAsync`, `exportExcel`) place them; see
   * `chartFormat` for Excel charts instead.
   */
  charts?: ExportChart[];
  /**
   * Excel: how `charts` go in. `'picture'`: pictures, as before. `'native'`: bar, line, area,
   * scatter, pie, doughnut, combo, stacked bar, 100% bar and stacked area range charts of this
   * grid become Excel charts over the exported cells, so they follow edits made in Excel; the
   * sync `getExcelBytes` writes them too. Other kinds, pivot charts and charts whose rows or
   * columns are not together in the file stay pictures (async exports only).
   * @defaultValue 'picture'
   */
  chartFormat?: 'picture' | 'native';
  /**
   * Only the selected range (of the page on screen, with pagination). The footer is then left
   * out.
   * @defaultValue false
   */
  onlySelected?: boolean;
  /** Use formatted text instead of raw values. Unset: off for Excel, on for CSV. */
  formatted?: boolean;
  /**
   * Include group rows and total rows. Unset: on, but off for CSV (data to read back), except
   * in a pivot and with server groups. Without them, the rows of closed groups are written in
   * their place.
   */
  includeGroupRows?: boolean;
  /** Column ids to export. Unset: all visible data columns. */
  columns?: string[];
  /**
   * Excel: the sheet's name. Characters Excel does not allow (`[]*?/\:`) become spaces, it is
   * cut to 31 characters and made unique with a number (`Orders (2)`).
   * @defaultValue 'Sheet1'
   */
  sheetName?: string;
  /**
   * CSV: the separator between values.
   * @defaultValue ','
   */
  separator?: string;
  /**
   * Excel: cell notes as Excel notes (comments).
   * @defaultValue true
   */
  includeNotes?: boolean;
  /**
   * Cell formats (`setCellFormat`, `userFormatting`, an Excel import): as cell styles in Excel
   * and as cell formatting in Word (on unless set to false); drawn in print and PDF only when
   * true (off there unless set).
   */
  includeCellFormats?: boolean;
  /**
   * Excel: the look code gives cells, as cell styles: `conditionalFormats` (styles, color
   * scales and the built-in `gn-cf-*` classes), `cellStyle` and the built-in classes in
   * `cellClass`. Only what Excel can hold goes in: text and fill colors (`#rgb`, `#rrggbb`,
   * `rgb()`), bold, italic, underline and alignment; other classes are left out. The order is
   * the grid's: rules, then the user's cell formats, then `cellStyle`.
   * @defaultValue false
   */
  includeCellStyles?: boolean;
  /**
   * Excel: a dropdown (data validation list) of the option labels on columns with a fixed
   * `options` list (`type: 'select'`, `editor: 'select'` or `'combo'`), from the first data row
   * down. A combo column also takes other text.
   * @defaultValue false
   */
  includeDropdowns?: boolean;
  /**
   * Excel: freezes the columns pinned left, beside the frozen header rows, and the grid's
   * frozen rows (`freeze.rows`, not with `onlySelected`) under the header.
   * @defaultValue false
   */
  freezePinnedColumns?: boolean;
  /**
   * Excel: pictures of `renderer: 'image'` columns in their cells, instead of their address.
   * Pictures must be loaded, so only `getExcelBytesAsync`, `exportExcel` and
   * `getWorkbookBytesAsync` / `exportWorkbook` place them; `getExcelBytes` writes the
   * addresses. PNG, JPEG and GIF only; a picture that does not load keeps its address. The
   * size is the column's `image.width` / `image.height`, else the row height.
   * @defaultValue false
   */
  includeImages?: boolean;
  /**
   * Excel: a timeline column (`renderer: 'timeline'`) is drawn as a Gantt chart: each row's
   * bar a shape in its cell (a diamond for a milestone, a thin dark bar for a summary), on an
   * axis over the rows exported, moving and sizing with the cell. The cell keeps the dates
   * as text under a format that does not show them (`;;;`), so they can still be read,
   * sorted and filtered. `false` writes the dates as plain text.
   * @defaultValue true
   */
  timelineBars?: boolean;
  /**
   * Excel, with `includeImages`: gets a picture's bytes from its address. The default uses
   * `fetch`, so other sites' pictures need CORS; give your own to add headers or read a cache.
   * @defaultValue fetch
   */
  loadImage?: ImageLoader;
  /**
   * Rows hidden by `hideRows` are exported too, in their place. The footer totals stay those
   * of the rows shown.
   * @defaultValue false
   */
  includeHiddenRows?: boolean;
  /**
   * Excel: which formulas go into the file as formulas, with their result as the value shown
   * until Excel works them out (on opening). `'cells'`: formulas typed into `formulas`
   * columns; `'columns'`: also each column `formula`, in every cell of the column; `'values'`:
   * results only, as before. Cell addresses point to where the cells went in the file, field
   * names to the cell of the row. Named ranges and constants (`names`) become the file's
   * defined names; a result that spills becomes a dynamic-array formula (Excel 365; older
   * versions read an array formula with the same values). A formula Excel cannot work out the
   * same way (a cell, column or sheet not in the file, a range whose rows are not side by side
   * there, a name whose definition the file cannot hold, a function Excel lacks, a spill whose
   * cells are not together in the file) keeps its value. Not with `formatted`.
   * @defaultValue 'cells'
   */
  formulas?: 'cells' | 'columns' | 'values';
  /**
   * Excel: group rows, total rows and the footer get `SUBTOTAL` formulas over the rows they
   * total, under columns with a built-in `aggregate` (sum, avg, count, min, max), so they
   * follow edits made in Excel. A total Excel would work out differently from the cells in
   * the file (collapsed groups, deleted rows, text read as numbers) keeps its value. Not with
   * `formulas: 'values'` or `formatted`.
   * @defaultValue false
   */
  subtotals?: boolean;
  /**
   * Excel: how columns' `conditionalFormats` go in. `'styles'`: with `includeCellStyles`, each
   * cell gets the look the rules gave it at export, as before. `'rules'`: rules Excel can
   * work out itself become Excel conditional formatting on the column's data cells, so a
   * value changed in Excel gets its new look: tests on the value (comparisons, between,
   * blank, text contains / starts / ends / equals), row formulas Excel can read, color
   * scales, and `renderer: 'bar'` data bars. A column with a rule that cannot be written
   * (a `when` function, `stop` before another rule, `in`, `and` / `or` conditions) keeps the
   * static styles of `includeCellStyles`.
   * @defaultValue 'styles'
   */
  conditionalFormats?: 'styles' | 'rules';
}

/** The parts of spreadsheet mode (`spreadsheet` option); each defaults to true. */
export interface SpreadsheetOptions {
  /**
   * A row of column letters over the headers; a click selects the column.
   * @defaultValue true
   */
  columnLetters?: boolean;
  /**
   * The row number column, numbering rows as formulas do (data order).
   * @defaultValue true
   */
  rowNumbers?: boolean;
  /**
   * The name box: the active cell's address, and a field to type one to go to.
   * @defaultValue true
   */
  nameBox?: boolean;
  /**
   * The formula bar: the raw value or formula of the active cell, editable.
   * @defaultValue true
   */
  formulaBar?: boolean;
  /**
   * Right-click items to insert columns to the left or right of a cell, delete its column,
   * merge and unmerge cells and freeze panes (insert, delete and merge need `editable`).
   * @defaultValue true
   */
  cellMenu?: boolean;
  /**
   * The definition of a column the user inserts, from its generated field (`col1`, `col2`…).
   * Unset: an editable text column that takes formulas, headed by its field.
   */
  newColumn?: (field: string) => Partial<ColumnDef>;
  /**
   * The row object of a row the user inserts (Insert row above / below in the cell menu).
   * Unset: an empty object, so give one with an id when `getRowId` reads it.
   */
  newRow?: () => RowData;
}

/** One merged area (`mergeCells`). */
export interface MergeArea {
  /** Row id of the top-left cell. */
  rowId: string | number;
  /** Column id of the top-left cell. */
  colId: string;
  /** Rows covered, counting the first; at least 1. */
  rowSpan: number;
  /** Columns covered, counting the first; at least 1. */
  colSpan: number;
  /**
   * Ids of the rows covered, in order (`rowId` first). Given, they define the area and
   * `rowSpan` is ignored; `getMergedCells` and the state always give them.
   */
  rowIds?: Array<string | number>;
  /** Ids of the columns covered, in order (`colId` first); as `rowIds` for `colSpan`. */
  colIds?: string[];
}

/** Frozen rows and columns (`freeze`). */
export interface FreezePanes {
  /**
   * Rows at the top that stay in view.
   * @defaultValue 0
   */
  rows?: number;
  /**
   * Data columns at the left that stay in view (pinned left).
   * @defaultValue 0
   */
  columns?: number;
}
