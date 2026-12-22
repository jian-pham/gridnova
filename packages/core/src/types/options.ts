import type { RowData } from './common';
import type { CellRendererResult, CellStyle, ColumnDef, ValidationMode } from './column';
import type { CellMenuParams, HeaderGroupMenuParams, HeaderMenuParams, MenuItem } from './menu';
import type { ChangeSet, GroupInfo, RowNode, SaveRow } from './row';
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

export interface TreeDataOptions<T = RowData> {
  /** Field that holds child rows (nested data). Default `children`. */
  childrenField?: string;
  /** Field that holds the parent id (flat data). Used when set. */
  parentIdField?: string;
  /** Field that holds the row id, for `parentIdField`. Default `id`. */
  idField?: string;
  /** `true` expands all, a number expands that many levels. */
  defaultExpanded?: boolean | number;
  /**
   * Parent rows show, in every column with `aggregate`, the total of the rows below them
   * (the leaf rows that pass the filters) instead of their own value. Those cells are
   * read-only. The footer then totals the leaf rows only. Default false.
   */
  aggregateParents?: boolean;
  /**
   * Lazy children: called when a parent row opens whose children have not loaded. The rows
   * it resolves to become that row's children (not changes, not undoable). While it runs a
   * loading row shows under the parent; on failure an error row with a retry button.
   * `refreshChildren(id)` loads them again. Not used with `dataSource` (the data source gets
   * `parentId` instead).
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
 * unless `sortDesc` is given.
 */
export type GridIconName =
  'sort' | 'sortDesc' | 'toggle' | 'check' | 'indeterminate' | 'empty' | 'filter';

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
  /** Tabs to offer, in order. Default `['columns', 'filters']`; add `'pivot'` for pivot mode. */
  panels?: SidePanelName[];
  /** Panel open at start. Default none: only the tabs show. */
  open?: SidePanelName;
  /** Width of the open panel in pixels. Default 260. */
  width?: number;
}

/** Rows dropped on a target of `grid.addRowDropTarget`. */
export interface RowDropTargetParams<T = RowData> {
  rows: T[];
  nodes: RowNode<T>[];
  /** The mouse or pointer event of the drop. */
  event: MouseEvent;
}

export interface RowDropTargetOptions<T = RowData> {
  /** Another grid: add copies there and keep the rows here. Default false: the rows move. */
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
   * end). Default: `'right'` for `aggregates`, else `'left'`.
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
   * Row count on the left ("1,200 rows", "35 of 1,200 rows · 3 selected"). Default true.
   * Not used with `panels`: leave `rows` out of the list instead.
   */
  rows?: boolean;
  /** What to show for a selected range of two or more cells. Default `['avg', 'count', 'sum']`. */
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
  sum: number;
  avg: number | null;
  min: number | null;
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
  /** Tooltip. Default `label`. */
  title?: string;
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
   * Items in order. Default `['search', 'spacer', 'columns', 'filterBuilder', 'density',
   * 'export']`.
   */
  items?: ToolbarItem<T>[];
  /**
   * What the Export menu offers, in order. Default `['csv', 'excel', 'pdf', 'word', 'print']`.
   * `word` shows only when the grid has `exportWord`.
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
  /** Milliseconds after the last key before the search box filters. Default 250. */
  searchDelay?: number;
}

/** What a list view item is drawn for (`listView.renderer`). */
export interface ListItemParams<T = RowData> {
  data: T;
  node: RowNode<T>;
  /** Index of the row among the displayed rows (of the page shown). */
  rowIndex: number;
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
  /** Height of a card in pixels, or `'auto'` to fit each card's content. Default 3 rows. */
  rowHeight?: number | 'auto';
}

/** What a detail panel is drawn for (`detailRenderer`, `detailHeight`). */
export interface DetailParams<T = RowData> {
  data: T;
  node: RowNode<T>;
}

export interface GridOptions<T = RowData> {
  columns: ColumnDef<T>[];
  rowData?: T[];
  getRowId?: (row: T) => string | number;
  defaultColumn?: Partial<ColumnDef<T>>;
  rowHeight?: number;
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
   * Height of a row, when rows differ. Return nothing for the default `rowHeight`.
   * Called again when the data changes.
   */
  getRowHeight?: (params: { data: T; node: RowNode<T> }) => number | null | undefined;
  /**
   * Master–detail: content shown under a row when it is opened with its toggle: an
   * element, `{ html }`, `{ mount }` (a framework component, another grid) or text.
   * The toggle sits in the column with `detailToggle`, else the first data column.
   */
  detailRenderer?: (params: DetailParams<T>) => CellRendererResult;
  /**
   * Height of a detail panel in pixels (default 240), per row with a function, or `'auto'`
   * to fit the content.
   */
  detailHeight?: number | 'auto' | ((params: DetailParams<T>) => number);
  /** Which rows can be opened. Default: every data row. */
  isRowMaster?: (data: T) => boolean;
  /** Rows that stay under the header (totals, a summary): not sorted, filtered or edited. */
  pinnedTopRowData?: T[];
  /** Rows that stay above the footer. */
  pinnedBottomRowData?: T[];
  /**
   * Tabs at the right edge that open a Columns panel (show, hide, reorder, group by) and a
   * Filters panel. Default false.
   */
  sidePanel?: boolean | SidePanelOptions;
  /**
   * A bar above the grid with a quick search box, Columns, Filters, Density and Export menus
   * and items of your own. `true` shows the default items. Default false.
   * See [Toolbar](#toolbar).
   */
  toolbar?: boolean | ToolbarItem<T>[] | ToolbarOptions<T>;
  /**
   * Row and header height: `compact` (0.75 times `rowHeight` / `headerHeight`), `standard`
   * or `comfortable` (1.3 times). The toolbar's Density menu changes it. Default `standard`.
   */
  density?: Density;
  /**
   * Hides columns that do not fit the grid's width, lowest `hidingPriority` first (never the
   * last data column), and shows their values in an expandable row detail opened from a +
   * column. See [Responsive columns](#responsive-columns). Default false.
   */
  responsive?: boolean;
  /**
   * Shows rows as cards drawn by `renderer`, below `breakpoint` pixels or always. Sort, filter,
   * selection, grouping and virtual scrolling keep working. See [List view](#list-view).
   */
  listView?: ListViewOptions<T>;
  /** Accessible name of the grid, read by screen readers ("Orders"). */
  ariaLabel?: string;
  /**
   * A polite live region reads sort, filter and grouping changes and keyboard column resizes
   * out to screen readers ("Sorted by Amount, descending"). Default true; false silences it.
   * See [Accessibility](#accessibility).
   */
  announcements?: boolean;
  /**
   * A bar under the grid with the row count and, for a selected range, its count, sum and
   * average, as in a spreadsheet; `panels` picks and orders its panels and adds the app's
   * own. Default false.
   */
  statusBar?: boolean | StatusBarOptions<T>;
  /**
   * Natural-language queries: turns a question ("orders over 1,000 in Hanoi, newest first")
   * into a view (sort, filters, grouping, pivot) that the grid checks and applies as one undo
   * step. Typically calls the app's own language model; the grid has no provider or network.
   * Used by `grid.ask()` and by an input in the status bar. See `QueryAssistant`.
   */
  queryAssistant?: QueryAssistant;
  /** With `queryAssistant`: show the question input in the status bar. Default true. */
  queryBar?: boolean;
  /**
   * Smart paste: turns free text (an e-mail, an address) into rows, typically with the app's
   * language model. Ctrl+Shift+V, the cell menu's Smart paste and `grid.smartPaste()` use it;
   * the values are checked as a paste's are. See `SmartPasteHandler`.
   */
  smartPaste?: SmartPasteHandler;
  /** Extra rows rendered above and below the viewport. */
  rowBuffer?: number;
  /** Grid-wide default for `editable`. */
  editable?: boolean;
  /**
   * What Enter, F2, typing and double click open: `cell` (default) one cell's editor; `row`
   * editors in every editable cell of the row, checked and saved together as one undo step
   * (Enter), or cancelled together (Escape); `form` the row form (`openRowForm`) on that
   * row, with the keyboard in that column's field. See [Full-row editing](#full-row-editing)
   * and [Row form](#row-form).
   */
  editType?: 'cell' | 'row' | 'form';
  /**
   * Layout of the row form (`openRowForm`, `editType: 'form'`): field order, groups with
   * titles, fields per line. Columns hidden in the grid show in the form when listed here.
   */
  form?: RowFormLayout;
  /**
   * Adds a column pinned right with an Edit button on each row, and Save / Cancel on the row
   * being edited (full-row editing, whatever `editType` is). Default false.
   */
  rowEditActions?: boolean;
  rowSelection?: 'none' | 'single' | 'multiple';
  /** Adds a pinned checkbox column for row selection. */
  checkboxColumn?: boolean;
  /**
   * Where `addRows` (and the add-row form) puts new rows when no `index` is given.
   * `focused` (default): under the focused row, or at the top of the page shown when no row is
   * focused. `top`: at the top of the page shown (of all rows without pages). `bottom`: after
   * the last row. With a `dataSource`, new rows always go on top until they are saved.
   */
  newRowPosition?: 'focused' | 'top' | 'bottom';
  /** Adds a pinned row number column. */
  rowNumbers?: boolean;
  /** Adds a pinned column that shows the row state (I/U/D). */
  statusColumn?: boolean;
  /** Shows a filter input under the header. */
  filterRow?: boolean;
  /**
   * Excel-style filter popup from a button on each header: sort, up to two conditions, and
   * a searchable list of the column's values to tick. Default true.
   */
  filterMenu?: boolean;
  /**
   * The filter popup of every date column lists its values as a tree of years, months and
   * days. A column's own `filterTree` wins. Default false: a flat list.
   */
  filterTree?: boolean;
  /**
   * Adds a "Filter builder…" entry to the header menu and to the side panel's filters panel.
   * The builder (`openFilterBuilder`) is a dialog for a filter across columns, with and / or
   * groups. The API works without this option. Default false.
   */
  filterBuilder?: boolean;
  /**
   * Live values for the rows in view: the grid subscribes for the rows on screen and applies
   * what the source pushes, as `applyTransaction` updates. Needs `getRowId`. Works with
   * `rowData` and with a `dataSource`; cells flash as `flashChanges` and `flash` say.
   */
  viewportSource?: ViewportSource<T>;
  /** Milliseconds the rows in view must stay the same before the grid subscribes. Default 100. */
  viewportDebounce?: number;
  /** Shows the aggregate footer. Defaults to true when a column has `aggregate`. */
  footer?: boolean;
  /**
   * With group by: where a group shows its totals. `'top'` (the default) in the group row;
   * `'bottom'` in a total row under the group's rows while it is open (the open group row
   * then leaves its total cells empty; a closed one still shows them).
   */
  groupTotalRow?: 'top' | 'bottom';
  /**
   * A row with the totals of every row that passes the filters. `'top'` / `'bottom'`: the
   * first / last row of the list, scrolling with the rows. `'pinnedBottom'`: the footer,
   * which stays above the bottom edge. Unless `footer` is set, the footer then shows only
   * for `'pinnedBottom'`. Default: none (the footer as `footer` says).
   */
  grandTotalRow?: 'top' | 'bottom' | 'pinnedBottom';
  /**
   * Most numbers (8 bytes each) the grid keeps between value pushes so the footer and group
   * totals move by the difference instead of reading every row: one per row and aggregate
   * column, and per row and grouping level in a grouped list. Above it a push adds the totals
   * up from the rows, as any other change does. Default 16,777,216 (128 MB); `0` keeps none.
   */
  totalsCacheSize?: number;
  groupBy?: string[];
  /**
   * A bar above the header: drag a column header onto it to group rows by that column;
   * drag the chips to reorder or off the bar to ungroup. Default false.
   */
  groupPanel?: boolean;
  /**
   * Spreadsheet mode: column letters (A, B, C…) over the headers, row numbers, a name box
   * with the active cell's address (type `B12` and Enter to go there; Ctrl+G focuses it) and
   * a formula bar that edits the raw value or formula of the active cell. Addresses are the
   * ones formulas use. `true` turns every part on. Default false.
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
   * in a date column shows as a date and a date in a number column as its serial. Default
   * false: dates stay dates and count in milliseconds where a number is needed.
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
  /**
   * Right-to-left layout for Arabic, Hebrew, …: the first column at the right, pinned
   * `left` columns at the right edge, text and arrow keys right to left. Default false.
   */
  rtl?: boolean;
  /**
   * The page's Content Security Policy nonce. The grid sets no inline style the policy refuses;
   * this is only given to the `<style>` of the `print()` frame in a browser without
   * constructable stylesheets (which need no nonce).
   */
  cspNonce?: string;
  /**
   * Grids whose columns stay lined up with this one's, both ways: horizontal scroll, column
   * widths, order, visibility and pinning follow each other for the columns they share by
   * `colId`. On creation this grid takes the layout of the first grid listed. For a totals
   * grid under a main grid, or a second header. See `setAlignedGrids`.
   */
  alignedGrids?: AnyGrid[];
  /**
   * Cells light up for a moment when their value changes (edits, paste, `setValue`…):
   * green when a number went up, red when it went down. A column's `flash` overrides it.
   * Default false.
   */
  flashChanges?: boolean;
  /** How long a flash lasts, in milliseconds. Default 1000. */
  flashDuration?: number;
  /** Starts in pivot mode with these settings. See `setPivot`. Not with `dataSource`. */
  pivot?: PivotConfig<T>;
  /**
   * In pivot mode, double-click (or Enter) on a value cell, a subtotal or a footer total
   * opens the source rows behind its number. `true`: in a dialog with a read-only grid of
   * them; a function gets them instead, to show them its own way. Default false.
   */
  pivotDrillDown?: boolean | ((params: PivotDrillDownParams<T>) => void);
  groupDefaultExpanded?: boolean | number;
  /**
   * While the rows of an open group (grouping or tree data) scroll under the header, its group
   * row stays pinned there, with its parents' rows stacked above it; click one to collapse its
   * group. Default false.
   */
  stickyGroupRows?: boolean;
  /**
   * With group by, a filter on a column with `aggregate` tests each group's aggregate
   * (its sum, avg, ...) instead of the rows, like SQL HAVING. Groups that fail are hidden.
   */
  groupAggFiltering?: boolean;
  /** With group by, keeps only the groups this returns true for (level 0 is the outermost). */
  groupFilter?: (group: GroupInfo<T>, level: number) => boolean;
  treeData?: TreeDataOptions<T> | boolean;
  /**
   * Rows slide to their new place after sorting, filtering, opening or closing a group, moving,
   * adding or removing rows. Rows coming from outside the viewport just appear; nothing moves
   * when the system asks for reduced motion. Default false.
   */
  animateRows?: boolean;
  /** Hide rows marked deleted instead of showing them struck through. */
  hideDeletedRows?: boolean;
  /**
   * Columns without `type` take one from their values: number, date (`Date` objects or ISO
   * date strings), boolean, else text, so they get the matching editor, filter, alignment and
   * format. `true` looks at the first 20 rows, a number at that many. Worked out again when
   * the rows or columns are replaced. Columns with `options`, `lookup`, `formula` or
   * `formulas` are left alone. Default false.
   */
  inferTypes?: boolean | number;
  undoLimit?: number;
  /**
   * Extra classes on the root, separated by spaces: a built-in theme such as `gn-theme-dark`,
   * or your own class to hang styles on. See [Styling the parts](#styling-the-parts).
   */
  theme?: string;
  /**
   * The `id` of the grid's root element (`.gn-root`), so a page's CSS can style one grid of
   * several: `#orders .gn-header-cell { … }`. Menus, drop-downs and dialogs open inside the
   * root, so the id reaches them too.
   */
  id?: string;
  /** Locale for number and date formatting, e.g. `vi-VN`. */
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
   * The browser's own controls (`<select>`) instead of the grid's themed ones: `true`
   * always, `'touch'` on touch screens only (where the phone's picker is easier). Default
   * false.
   */
  nativeControls?: boolean | 'touch';
  /**
   * The right-click menu of column headers. `false` turns it off; a function gets the
   * built-in items and returns the items to show (add, remove, reorder).
   * A `headerContextMenu` handler that calls `event.preventDefault()` also skips it.
   */
  headerMenu?: boolean | ((params: HeaderMenuParams<T>) => MenuItem[]);
  /**
   * Right-click menu on group headers (columns with `children`): pin, autosize and hide the
   * group, and show / hide columns. `false` turns it off; a function edits the built-in items.
   * Off as well when `headerMenu` is false. Default true.
   */
  headerGroupMenu?: boolean | ((params: HeaderGroupMenuParams<T>) => MenuItem[]);
  /**
   * The right-click menu of body cells. `false` turns the built-in one off; a function gets
   * the built-in items (notes, cell formats: often none) and returns the items to show, so an
   * app adds its own next to them. An empty list leaves the browser's menu. The function runs
   * for every cell, group and special cells included. A `cellContextMenu` handler that calls
   * `event.preventDefault()` skips it. Default true.
   */
  cellMenu?: boolean | ((params: CellMenuParams<T>) => MenuItem[]);
  /**
   * Turns whatever a cell or header renderer returned into something the grid can show.
   * Used by the React and Vue wrappers to accept components; rarely needed directly.
   */
  adaptContent?: (out: unknown) => CellRendererResult;
  /** Overrides for the texts the grid shows (translations). */
  localeText?: Partial<LocaleText>;
  /**
   * Shows a spinner over the body and marks the grid `aria-busy`; a string replaces
   * `localeText.loading`. The header stays usable. See also `grid.setLoading`. Default false.
   */
  loading?: boolean | string;
  /** Select the whole sheet range with Ctrl+A. Default true. */
  enableRangeSelection?: boolean;
  /**
   * The small square on the range: drag it to copy the range or continue its series into the
   * cells next to it (numbers, dates, "Item 1"). Hold Ctrl to switch between copy and series.
   * Shown when some column is editable. Default true.
   */
  fillHandle?: boolean;
  /**
   * State to start with (column order, widths, sort, filter, grouping, open rows, …), e.g. from
   * `getState()`. See [Saving the state](#saving-the-state).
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
   */
  pagination?: boolean;
  /** Rows per page. Default 100. */
  pageSize?: number;
  /** Choices in the page bar's "Rows per page". Default `[20, 50, 100, 500]`; `[]` hides it. */
  pageSizes?: number[];
  /**
   * Rows from a server: the grid asks for blocks of rows as they scroll into view, and sends
   * sort, filters and quick filter along. `rowData` is not used. See [Server-side data](#server-side-data).
   */
  dataSource?: DataSource<T>;
  /**
   * With `dataSource` and `groupBy`: the number of data rows in a group row from the server,
   * shown next to the group label. Without it no count is shown.
   */
  getChildCount?: (groupRow: T) => number | undefined;
  /** Rows per request with `dataSource`. Default 100. */
  serverBlockSize?: number;
  /** Blocks kept in memory with `dataSource`; the ones seen longest ago go first. Default 100. */
  serverMaxBlocks?: number;
  /** Requests at the same time with `dataSource`. Default 2. */
  serverMaxRequests?: number;
  /** Ctrl+F opens a find bar, Ctrl+H find and replace. Default true. */
  findBar?: boolean;
  /** Milliseconds of hover before a tooltip shows. Default 500. */
  tooltipDelay?: number;
  /**
   * Lets the user add, edit and delete cell notes: "Add / Edit / Delete note" in the cell's
   * right-click menu, and Shift+F2. Notes set with `cellNotes` or `setNote` show (corner mark
   * and tooltip) whether this is on or not. Default false.
   */
  notes?: boolean;
  /** Notes to start with. See [Cell notes](#cell-notes). */
  cellNotes?: CellNote[];
  /**
   * Lets the user format cells: Ctrl+B / I / U and bold, italic, underline, text color, fill
   * and alignment in the cell's right-click menu, on the selected range. An object picks the
   * menu's colors. Formats set with `cellFormats` or `setCellFormat` show either way.
   * Default false.
   */
  userFormatting?: boolean | UserFormattingOptions;
  /** Cell formats to start with. See [Cell formats](#cell-formats). */
  cellFormats?: CellFormatEntry[];
  /**
   * Sheet protection, as Excel's Protect Sheet: `true` or an object protects the sheet, and
   * the user can then change only cells whose format has `locked: false` (every cell is
   * locked by default); the object's `allow…` flags say what else stays allowed. `false`
   * leaves the sheet unprotected but adds "Locked" to the cell menu of `userFormatting`.
   * Code (`setValue`, `applyTransaction`…) is not stopped. Change it with `protectSheet` /
   * `unprotectSheet`. Default: no protection. See [Sheet protection](#sheet-protection).
   */
  protection?: boolean | SheetProtection;
  /**
   * A paste takes the cell formats (bold, colors, fill, alignment, borders, fonts, number
   * formats) the copying app put in its HTML: Excel, LibreOffice Calc, Google Sheets or another
   * grid. Default false. See [Clipboard](#clipboard).
   */
  pasteFormats?: boolean;
  /**
   * A paste of a table with merged areas (`colspan` / `rowspan` in the clipboard's HTML, as
   * Excel, LibreOffice Calc, Google Sheets and the grid write them) merges those cells in the
   * grid, and the cells pasted over lose the merged areas they had, as in Excel. Default false.
   * See [Clipboard](#clipboard).
   */
  pasteMerges?: boolean;
  /** Enable Ctrl+C / Ctrl+V. Default true. */
  enableClipboard?: boolean;
  /**
   * Moves the grid's own key actions to other keys, or turns them off with null:
   * `{ find: 'Mod+Shift+F', clear: null }`. `Mod` is Ctrl, or Cmd on a Mac. Actions left out
   * keep their keys. See [Keyboard](#keyboard).
   */
  keyBindings?: KeyBindings;
  rowClass?: (node: RowNode<T>) => string | undefined;
  /** Inline styles for a row (each pane's row element). Leave position and size to the grid. */
  rowStyle?: (node: RowNode<T>) => CellStyle | undefined;
  /** Plugins, set up in order when the grid is created. */
  plugins?: GridPlugin<T>[];
  /**
   * Feature modules for this grid (`gridnova/lite`): `[excelModule, pdfModule, …]` from
   * `gridnova/modules`. The `gridnova` entry registers every module, so it needs none.
   * Read when the grid is created. See [Light entry point](#light-entry-point).
   */
  modules?: GridModule[];
  /**
   * Cross-field validation, run with the column validators. Return messages keyed by
   * column id (or `_row` for the row as a whole).
   */
  rowValidator?: (row: T) => Record<string, string> | void;
  /**
   * Check the whole row (every column and `rowValidator`) after each change to it, instead
   * of only the changed cells and the columns that depend on them. Default false.
   */
  validateRowOnEdit?: boolean;
  /**
   * What happens to a value that fails its checks: `blocking` rejects it, `highlight` writes it
   * and marks the cell. Unset: the cell editor blocks, pastes, fills and API writes highlight.
   */
  validationMode?: ValidationMode;
  /**
   * Milliseconds an `asyncValidator` may take. After that its request is aborted and the cell
   * is marked `localeText.asyncValidationTimedOut`, so `save()` does not wait forever.
   * Default 15000; `0` waits without a limit.
   */
  asyncValidationTimeout?: number;
  /** Default handler for `grid.save()`: send the changes to your API. */
  onSave?: SaveHandler<T>;
  /** Asked before `grid.confirmDeleteRows()` deletes. Default: the browser `confirm()`. */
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
  /** Server-side validation errors. When present nothing is committed. */
  errors?: Array<{ rowId: string | number; colId?: string; message: string }>;
}

export type SaveHandler<T = RowData> = (
  payload: SavePayload<T>,
) => Promise<SaveResponse<T> | void> | SaveResponse<T> | void;

export interface SaveResult {
  ok: boolean;
  /** Rows sent to the handler. */
  saved: number;
  errors: Array<{ rowId: string; colId?: string; message: string }>;
  /** Why it did not save: client validation, server errors or an exception. */
  reason?: 'invalid' | 'server' | 'exception' | 'cancelled';
  error?: unknown;
}

/** `print()`: the export options, plus page setup. */
export interface PrintOptions extends Omit<
  ExportOptions,
  'fileName' | 'sheetName' | 'separator' | 'formatted'
> {
  /** Heading above the table, and the document title. */
  title?: string;
  /** Page orientation. Default: the browser's choice. */
  orientation?: 'portrait' | 'landscape';
  /** Text size in px. Default 11. */
  fontSize?: number;
}

/** A TrueType (`.ttf`) font file: glyf outlines, not CFF (`.otf`) and not a collection. */
export type PdfFontData = ArrayBuffer | Uint8Array;

/** `getPdfBytes()` / `exportPdf()`: the print options, plus paper and fonts. */
export interface PdfOptions extends Omit<PrintOptions, 'fontSize' | 'orientation'> {
  /** Download name; `.pdf` is added when missing. Default `export.pdf`. */
  fileName?: string;
  /** Paper size. Default `'a4'`. */
  pageSize?: 'a4' | 'letter';
  /**
   * Page orientation. Default: portrait, or landscape when the columns at their grid widths
   * would not fit a portrait page.
   */
  orientation?: 'portrait' | 'landscape';
  /** Text size in points. Default 9. */
  fontSize?: number;
  /** Page margin in points. Default 34 (12 mm). */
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
   * Embed only the glyphs used from `fonts` (a subset font), not the whole file. Default
   * true; `false` embeds the files as given, e.g. for a PDF that is edited afterwards.
   */
  subsetFonts?: boolean;
  /** Flate-compress the page contents and the embedded fonts. Default true. */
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
  toCanvas(scale?: number): Promise<HTMLCanvasElement>;
}

/** `getWordBytes()` / `exportWord()`: the print options, plus paper and font. */
export interface WordOptions extends Omit<PrintOptions, 'fontSize' | 'orientation'> {
  /** Download name; `.docx` is added when missing. Default `export.docx`. */
  fileName?: string;
  /** Paper size. Default `'a4'`. */
  pageSize?: 'a4' | 'letter';
  /**
   * Page orientation. Default: portrait, or landscape when the columns at their grid widths
   * would not fit a portrait page.
   */
  orientation?: 'portrait' | 'landscape';
  /** Text size in points. Default 9. */
  fontSize?: number;
  /** Page margin in points. Default 34 (12 mm). */
  margin?: number;
  /** Font family; Word substitutes a similar font when the reader does not have it. Default `'Calibri'`. */
  fontFamily?: string;
  /** "Page x of y" in the footer (`localeText.pdfPageNumber`). Default true. */
  pageNumbers?: boolean;
}

export interface ExportOptions {
  fileName?: string;
  /**
   * Excel: charts (from `openChart` / `openPivotChart`) as pictures under the rows, one under
   * the other. Only the async exports (`getExcelBytesAsync`, `exportExcel`) place them; see
   * `chartFormat` for Excel charts instead.
   */
  charts?: ExportChart[];
  /**
   * Excel: how `charts` go in. `'picture'`: pictures, as before. `'native'`: bar, line, pie
   * and combo range charts of this grid become Excel charts over the exported cells, so they
   * follow edits made in Excel; the sync `getExcelBytes` writes them too. Other kinds, pivot
   * charts and charts whose rows or columns are not together in the file stay pictures (async
   * exports only). Default `'picture'`.
   */
  chartFormat?: 'picture' | 'native';
  /** Only the selected range. */
  onlySelected?: boolean;
  /** Use formatted text instead of raw values. Default false for Excel, true for CSV. */
  formatted?: boolean;
  /**
   * Include group rows and total rows. Default true, but false for CSV (data to read back),
   * except in a pivot and with server groups. Without them, the rows of closed groups are
   * written in their place.
   */
  includeGroupRows?: boolean;
  /** Column ids to export. Defaults to all visible data columns. */
  columns?: string[];
  sheetName?: string;
  separator?: string;
  /** Excel: cell notes as Excel notes (comments). Default true. */
  includeNotes?: boolean;
  /**
   * Cell formats (`setCellFormat`, `userFormatting`, an Excel import): as cell styles in Excel
   * and as cell formatting in Word (default true); drawn in print and PDF only when true
   * (default false there).
   */
  includeCellFormats?: boolean;
  /**
   * Excel: the look code gives cells, as cell styles: `conditionalFormats` (styles, color
   * scales and the built-in `gn-cf-*` classes), `cellStyle` and the built-in classes in
   * `cellClass`. Only what Excel can hold goes in: text and fill colors (`#rgb`, `#rrggbb`,
   * `rgb()`), bold, italic, underline and alignment; other classes are left out. The order is
   * the grid's: rules, then the user's cell formats, then `cellStyle`. Default false.
   */
  includeCellStyles?: boolean;
  /**
   * Excel: a dropdown (data validation list) of the option labels on columns with a fixed
   * `options` list (`type: 'select'`, `editor: 'select'` or `'combo'`), from the first data row
   * down. A combo column also takes other text. Default false.
   */
  includeDropdowns?: boolean;
  /**
   * Excel: freezes the columns pinned left, beside the frozen header rows, and the grid's
   * frozen rows (`freeze.rows`, not with `onlySelected`) under the header. Default false.
   */
  freezePinnedColumns?: boolean;
  /**
   * Excel: pictures of `renderer: 'image'` columns in their cells, instead of their address.
   * Pictures must be loaded, so only `getExcelBytesAsync`, `exportExcel` and
   * `getWorkbookBytesAsync` / `exportWorkbook` place them; `getExcelBytes` writes the
   * addresses. PNG, JPEG and GIF only; a picture that does not load keeps its address. The
   * size is the column's `image.width` / `image.height`, else the row height. Default false.
   */
  includeImages?: boolean;
  /**
   * Excel, with `includeImages`: gets a picture's bytes from its address. Default `fetch`, so
   * other sites' pictures need CORS; give your own to add headers or read a cache.
   */
  loadImage?: ImageLoader;
  /**
   * Rows hidden by `hideRows` are exported too, in their place. The footer totals stay those
   * of the rows shown. Default false.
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
   * Default `'cells'`.
   */
  formulas?: 'cells' | 'columns' | 'values';
  /**
   * Excel: group rows, total rows and the footer get `SUBTOTAL` formulas over the rows they
   * total, under columns with a built-in `aggregate` (sum, avg, count, min, max), so they
   * follow edits made in Excel. A total Excel would work out differently from the cells in
   * the file (collapsed groups, deleted rows, text read as numbers) keeps its value. Not with
   * `formulas: 'values'` or `formatted`. Default false.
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
   * static styles of `includeCellStyles`. Default `'styles'`.
   */
  conditionalFormats?: 'styles' | 'rules';
}

/** The parts of spreadsheet mode (`spreadsheet` option); each defaults to true. */
export interface SpreadsheetOptions {
  /** A row of column letters over the headers; a click selects the column. */
  columnLetters?: boolean;
  /** The row number column, numbering rows as formulas do (data order). */
  rowNumbers?: boolean;
  /** The name box: the active cell's address, and a field to type one to go to. */
  nameBox?: boolean;
  /** The formula bar: the raw value or formula of the active cell, editable. */
  formulaBar?: boolean;
  /**
   * Right-click items to insert columns to the left or right of a cell, delete its column,
   * merge and unmerge cells and freeze panes (insert, delete and merge need `editable`).
   */
  cellMenu?: boolean;
  /**
   * The definition of a column the user inserts, from its generated field (`col1`, `col2`…).
   * Default: an editable text column that takes formulas, headed by its field.
   */
  newColumn?: (field: string) => Partial<ColumnDef>;
  /**
   * The row object of a row the user inserts (Insert row above / below in the cell menu).
   * Default: an empty object, so give one with an id when `getRowId` reads it.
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
  /** Rows at the top that stay in view. Default 0. */
  rows?: number;
  /** Data columns at the left that stay in view (pinned left). Default 0. */
  columns?: number;
}
