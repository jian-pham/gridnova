import type { Column } from '../model/ColumnModel';
import type { GridApi } from '../api/Grid';
import type { ColumnType, PinSide, RowData, SelectOption } from './common';
import type { RowNode } from './row';
import type { BuiltinEditor, EditorFactory } from './editor';
import type { FilterCondition, FilterPart } from './filter';
import type { AiColumnOptions } from './ai';
import type { NumberInputOptions } from '../editing/numberInput';
import type { DateEditorOptions } from '../editing/dateEditors';
import type { TimeEditorOptions } from '../editing/timeEditor';
import type { MultiSelectEditorOptions } from '../editing/multiSelect';
import type { TreeSelectOptions } from '../editing/treeSelect';
import type { FileEditorOptions } from '../editing/fileInput';
import type { RatingOptions } from '../ui/renderers/rating';
import type { SliderOptions, ProgressOptions } from '../ui/renderers/slider';
import type { ImageOptions, AvatarOptions } from '../ui/renderers/media';
import type { TagsRendererOptions } from '../ui/renderers/tags';

export type AggregateName = 'sum' | 'avg' | 'min' | 'max' | 'count';
/**
 * Where an aggregate is worked out: the grouping columns of the group (outermost first) and
 * their values; both empty for the grand total (footer). Undefined where the grid has no
 * group to tell (tree parents, a server's rows).
 */
export interface AggregateContext {
  groupColIds: string[];
  groupKeys: unknown[];
}
export type AggregateFn<T = RowData> = {
  // Method syntax so that `(values: number[]) => ...` fits, as for the column callbacks.
  fn(values: unknown[], rows: T[], context?: AggregateContext): unknown;
}['fn'];

/**
 * What happens to a value that fails its checks. `blocking`: it is not written (the editor
 * stays open, a paste or fill skips that cell). `highlight`: it is written and the cell is
 * marked. Unset: the editor blocks and every other write highlights.
 */
export type ValidationMode = 'blocking' | 'highlight';

/** How a `compare` rule relates the cell to the other column. */
export type CompareOperator = '=' | '!=' | '<' | '<=' | '>' | '>=';

/**
 * One built-in check of a column's `rules`. `message` replaces the default text; it may use
 * `{column}` and `{value}` (and `{other}`, `{op}` in `compare`).
 *
 * `min`, `max` and `compare` compare as the column's `type` says: numbers for `number`,
 * dates for `date`, text otherwise. A value that cannot be read as that type fails them.
 */
export type ValidationRule<T = RowData> =
  /** At least `value`; more than `value` with `exclusive`. */
  | { type: 'min'; value: number | string | Date; exclusive?: boolean; message?: string }
  /** At most `value`; less than `value` with `exclusive`. */
  | { type: 'max'; value: number | string | Date; exclusive?: boolean; message?: string }
  /** Text length, in characters. */
  | { type: 'minLength'; value: number; message?: string }
  | { type: 'maxLength'; value: number; message?: string }
  /** The value, as text, matches the expression. */
  | { type: 'pattern'; value: RegExp; message?: string }
  /** Compares with another column of the same row, by column id. Skipped when that one is blank. */
  | { type: 'compare'; column: string; op: CompareOperator; message?: string }
  /** Your own check: return true when the value is valid. */
  | { type: 'custom'; fn(value: unknown, row: T): boolean; message: string }
  /**
   * The value is one of the row's `options` (with an `options` function, the list for this
   * row). Values are compared as they are (`1` is not `'1'`).
   */
  | { type: 'inOptions'; message?: string };

/** Choices of a `select` or `combo` column: options, or plain values shown as they are. */
export type OptionList = ReadonlyArray<SelectOption | string | number>;

/**
 * Server search for a `combo` column (`lookup`). Typing calls `search` after `delay` ms once
 * the text has `minLength` characters; a newer search aborts the older one through `signal`.
 */
export interface ColumnLookup<T = RowData> {
  search(text: string, row: T, context: { signal: AbortSignal }): Promise<OptionList> | OptionList;
  /** Characters to type before searching. Default 1. */
  minLength?: number;
  /** Milliseconds to wait after the last key before searching. Default 250. */
  delay?: number;
  /**
   * Text of a value, for cells whose value was not picked in this session (loaded with the
   * rows). `row` is undefined where there is no row, as in the filter list. Return nothing to
   * fall back to a label seen before, else the value itself.
   */
  label?(value: unknown, row: T | undefined): string | null | undefined;
}

/** What renderers, formatters and callbacks receive about a cell. */
export interface CellParams<T = RowData> {
  value: unknown;
  row: T;
  node: RowNode<T>;
  column: Column<T>;
  rowIndex: number;
  api: GridApi<T>;
}

/**
 * Options of `renderer: 'timeline'` (`gridnova/modules/timeline`): each row is a bar from its
 * `start` to its `end` on a time axis that fills the column, with a date scale in the header.
 * Dates are `Date` objects, timestamps or text (`'2026-03-01'`); a drag writes them back in the
 * form they were read.
 */
export interface TimelineOptions<T = RowData> {
  /** The row's property holding the start. */
  start: string;
  /**
   * The row's property holding the end. An end without a time covers its whole day (from the
   * 1st to the 3rd is three days). A row without an end is a milestone (a diamond).
   */
  end?: string;
  /** The row's property with the share done, 0 to 100: a darker part of the bar. */
  progress?: string;
  /**
   * The row's property with the tasks it waits for: an array, or text such as `'3, 7SS+2'`.
   * An entry is an id, an id with a link type (`FS` finish to start, the default; `SS` start
   * to start; `FF` finish to finish; `SF` start to finish) and a lag in days (`7FF-1`), or
   * `{ id, type?, lag? }`. An arrow runs between the two ends the type links, red when this
   * task is earlier than the link lets it be. Links are drawn from the dot past a bar's end to
   * the task that waits (finish to start), and removed from an arrow's menu.
   */
  dependsOn?: string;
  /**
   * With `dependsOn`: when a task ends later (a drag, a typed date, a paste, a new link), the
   * tasks that wait for it move later too, keeping their length, so each starts when every
   * task it waits for has ended, along the whole chain. They are written with the change that
   * caused it, as one undo step. With `true` tasks are never moved earlier; with `'asap'` they
   * are, so each starts as soon as its links let it and gaps close (a task that waits for
   * nothing keeps its dates). A task moved by hand is not held back. Default false.
   */
  autoSchedule?: boolean | 'asap';
  /**
   * Marks the critical path: the tasks that cannot end later without the plan ending later
   * (no slack between their dates and the plan's end, through the tasks that wait for them),
   * and the arrows between them. Default false.
   */
  criticalPath?: boolean;
  /**
   * The days of the week work is done on, 0 (Sunday) to 6 (Saturday), such as
   * `[1, 2, 3, 4, 5]`. Default: every day. With it or `holidays`, the other days are shaded,
   * and links count working days: auto-scheduling moves a task to start on a working day,
   * keeping its number of working days (a weekend inside it makes it longer), a lag is in
   * working days, and so is the critical path's slack. A drag moves a bar by calendar days.
   */
  workingDays?: number[];
  /** Days off on top of `workingDays`: dates, timestamps or text (`'2026-12-25'`). */
  holidays?: Array<Date | string | number>;
  /** Text in the bar: a property of the row, or a function of it. */
  label?: string | ((row: T) => string);
  /** The bar's colour: a CSS colour, or a function of the row. Default: the theme's accent. */
  color?: string | ((row: T) => string | undefined);
  /** The first day the axis shows. Default: a day before the earliest start of the rows. */
  from?: Date | string | number;
  /** The last day the axis shows. Default: a day after the latest end of the rows. */
  to?: Date | string | number;
  /**
   * The unit of the header's lower scale: days, weeks (from Monday) or months. Default: by the
   * room a day gets, days from 18 pixels, weeks from 4.
   */
  scale?: 'day' | 'week' | 'month';
  /**
   * Bars can be dragged to move them, and their ends dragged to change the start or end,
   * by whole days, as one undoable edit. The drag writes through the columns of `start` and
   * `end` (hidden ones count), so they must be there and editable; `editable: false` on
   * the timeline column turns dragging off too. The same goes for the keys: Alt+→ / Alt+←
   * move a focused bar a day, Alt+Shift+→ / Alt+Shift+← its end. Default true.
   */
  draggable?: boolean;
  /** A line at the start of today. Default true. */
  today?: boolean;
}

/**
 * What a cell renderer returns: text (shown as text, never parsed), a DOM node,
 * or `{ html }` to insert markup as is.
 *
 * `{ html }` is NOT sanitized: escape values that come from users before putting them in.
 */
/** Options of the built-in `renderer: 'link'`. */
export interface LinkOptions<T = RowData> {
  /** The text the cell shows. Default: the address. */
  label?: string | ((url: string, row: T) => string);
}

/** Options of the built-in `renderer: 'sparkline'`. */
export interface SparklineOptions {
  /** `line` (default), `area`, `bar` (columns), or `winloss` (up for positive, down for negative). */
  type?: 'line' | 'area' | 'bar' | 'winloss';
  /** Line and bar color. Default: the theme accent (`--gn-spark-color`). */
  color?: string;
  /** Color of negative bars. Default `--gn-spark-negative`. */
  negativeColor?: string;
  /** Fixed scale; by default each cell scales to its own values. */
  min?: number;
  max?: number;
  /** Chart height in pixels (at most the row height). Default 22. */
  height?: number;
  /**
   * Line and area points: `true` (default) marks the lowest, highest and last; `'all'`
   * marks every point; `false` none.
   */
  markers?: boolean | 'all';
  /** Names of the points for their tooltips, such as month names. */
  labels?: string[];
}

/** Options of the built-in `renderer: 'bar'`. */
export interface DataBarOptions {
  /** Scale. By default 0 to the column's highest value (or from its lowest negative one). */
  min?: number;
  max?: number;
  color?: string;
  negativeColor?: string;
  /** Shows the formatted number over the bar. Default true. */
  showValue?: boolean;
}

/** One rule of `conditionalFormats`. Give one test (or none for always) and what to apply. */
export interface ConditionalFormat<T = RowData> {
  /** A test on the cell value, like a filter: `{ op: 'gt', value: 1000 }`, `{ op: 'blank' }`. */
  condition?: FilterCondition;
  /** A test on the row as a formula: `'qty > 10 AND status = "late"'`. */
  formula?: string;
  /** A test in code. */
  when?: (params: CellParams<T>) => boolean;
  /** Class added to the cell. Built-in: `gn-cf-good`, `gn-cf-bad`, `gn-cf-warn`, `gn-cf-strong`. */
  className?: string;
  style?: CellStyle;
  /**
   * Background from the first color (lowest value) to the last (highest), through the middle
   * one if there are three. The range is the column's, over the rows that pass the filters,
   * unless `min` / `max` are set.
   */
  colorScale?: { colors: [string, string] | [string, string, string]; min?: number; max?: number };
  /** Rules after this one are skipped when it applies. */
  stop?: boolean;
}

export type CellRendererResult =
  string | number | Node | { html: string } | MountedContent | null | undefined;

/**
 * Content that mounts itself into the cell (a framework component, a chart, a widget).
 * `mount` gets an empty element; the cleanup it returns runs when the cell is thrown away
 * (row scrolled out, redraw, grid destroyed). The React and Vue wrappers produce this for
 * you when a renderer returns JSX or a vnode.
 */
export interface MountedContent {
  mount: (el: HTMLElement) => void | (() => void);
  /**
   * Optional. When a pushed value redraws a cell in place (`applyTransaction`,
   * `applyRemoteChanges`, `viewportSource`), the grid first offers the new content to
   * the element where the cell's earlier content was mounted: show yourself in `el`
   * (e.g. new props for the same component) and return true, and that content stays,
   * its cleanup still to run when the cell goes. Return false, or leave `update` out, and
   * the earlier content is cleaned up and this one mounted anew (in the same cell
   * element). The React, Vue, Svelte and Angular wrappers provide it.
   */
  update?: (el: HTMLElement) => boolean;
}

/** Inline styles: CSS properties in camelCase, or custom properties like `--my-color`. */
export type CellStyle = Partial<Record<keyof CSSStyleDeclaration | `--${string}`, string>>;

export interface ColumnDef<T = RowData> {
  /** Property of the row, dot paths allowed (`address.city`). */
  field?: string;
  /** Unique id. Defaults to `field`, or the header. */
  colId?: string;
  header?: string;
  /** Child columns: makes this a header group. */
  children?: ColumnDef<T>[];
  /**
   * Id of a header group, for `setColumnGroupOpened` and the saved state. Default: the
   * header, made unique with `_1`, `_2`… when two groups share it.
   */
  groupId?: string;
  /**
   * A collapsible header group (one whose children have `columnGroupShow`) starts open.
   * Default false: it starts closed.
   */
  openByDefault?: boolean;
  /**
   * On a column or group inside a header group: shows it only while that group is `'open'`,
   * or only while it is `'closed'` (a summary column). The group then gets an expand /
   * collapse button. Unset: always shown.
   */
  columnGroupShow?: 'open' | 'closed';
  type?: ColumnType;
  width?: number;
  minWidth?: number;
  maxWidth?: number;
  /** Share of the remaining width, like CSS flex-grow. */
  flex?: number;
  pinned?: PinSide;
  hidden?: boolean;
  align?: 'left' | 'center' | 'right';
  sortable?: boolean;
  resizable?: boolean;
  movable?: boolean;
  /**
   * Filter kind for the filter row and the filter popup. `false` disables both. `'multi'`
   * combines several filters (`filterParts`) with AND in one popup.
   */
  filter?: 'text' | 'number' | 'date' | 'select' | 'multi' | false;
  /**
   * With `filter: 'multi'`: the filters the popup shows, in order. `'values'` is the list of
   * values to tick; `'text'`, `'number'` and `'date'` are conditions that test the cell as
   * that kind (a `'text'` part on a number column matches the shown text). Default: the
   * column type's conditions, then the values.
   */
  filterParts?: FilterPart[];
  /** Shows the header's filter button (the Excel-style popup). Default true. */
  filterMenu?: boolean;
  /**
   * Values for the filter popup's list. With `dataSource` the grid does not have every row,
   * so the list shows only when this is set.
   */
  filterValues?: unknown[];
  /**
   * On a date column: the filter popup lists the values as a tree of years, months and days
   * (tri-state check marks, months named in the grid's `locale`). The filter is still an
   * `in` list of the ticked values. Default: the grid's `filterTree`, else false.
   */
  filterTree?: boolean;
  editable?: boolean | ((params: CellParams<T>) => boolean);
  required?: boolean;
  valueGetter?: (row: T) => unknown;
  valueSetter?(row: T, value: unknown): void;
  /**
   * Computes the column from other fields of the row, such as `'qty * price'` or
   * `'ROUND(total * 1.1, 2)'`. Names are fields, column ids or `[Header text]`; other
   * formula columns may be used too. The column is read-only. See `registerFunction`.
   */
  formula?: string;
  /**
   * Lets users type a formula into a cell: text starting with `=` (`=qty*price`) is stored
   * as is and the cell shows its result. The editor shows the formula again.
   */
  formulas?: boolean;
  /** Lights the cell up when its value changes. Default: the grid's `flashChanges`. */
  flash?: boolean;
  /** Turns a value into display text. */
  formatter?(value: unknown, params: CellParams<T>): string;
  /** Turns pasted or typed text into a value. */
  parser?: (text: string) => unknown;
  /** Custom cell content: a function returning text or a DOM node, or the name of a registered renderer. */
  renderer?: string | ((params: CellParams<T>) => CellRendererResult);
  /** Options of `renderer: 'sparkline'`, a small chart of the numbers in the cell (an array). */
  sparkline?: SparklineOptions;
  /** Options of `renderer: 'bar'`, a bar behind the number sized by its value. */
  dataBar?: DataBarOptions;
  /** Options of the number editor (`type: 'number'`): `min`, `max`, `step`, `decimals`. */
  numberInput?: NumberInputOptions;
  /** Options of the `date`, `datetime` and `daterange` editors: `min`, `max`, `hour12`… */
  dateInput?: DateEditorOptions;
  /** Options of the `time` editor: `step` (minutes Up / Down add), `min`, `max`, `hour12`. */
  timeInput?: TimeEditorOptions;
  /** Options of `editor: 'multiselect'`: `max`, `search`, `creatable`, `colors`. */
  multiSelect?: MultiSelectEditorOptions;
  /** Options of `renderer: 'tags'`: `max` chips, then "+N"; `colors` by value. */
  tags?: TagsRendererOptions;
  /**
   * Options of `renderer: 'link'`, where the value is an address (http, https or mailto):
   * `label` is the text shown instead of the address.
   */
  link?: LinkOptions<T>;
  /** The tree of `editor: 'treeselect'` and how it picks: `tree`, `multiple`, `leafOnly`… */
  treeSelect?: Partial<TreeSelectOptions<T>>;
  /** Options of `editor: 'file'`, or just its `upload` function. */
  upload?: FileEditorOptions<T> | FileEditorOptions<T>['upload'];
  /** Options of `renderer: 'rating'` and `editor: 'rating'`: `max`, `allowHalf`, `color`. */
  rating?: RatingOptions;
  /** Options of `editor: 'slider'`: `min`, `max`, `step`. */
  slider?: SliderOptions;
  /** Options of `renderer: 'progress'`: `min`, `max`, `color`. */
  progress?: ProgressOptions;
  /** Options of `renderer: 'image'`. */
  image?: ImageOptions<T>;
  /** Options of `renderer: 'avatar'`. */
  avatar?: AvatarOptions<T>;
  /** Options of `renderer: 'timeline'` (the timeline module): the fields a row's bar reads. */
  timeline?: TimelineOptions<T>;
  /** Custom header content: text, a DOM node, `{ html }` (not sanitized) or `{ mount }`. */
  headerRenderer?: (column: Column<T>) => CellRendererResult;
  /**
   * Merges cells down the column while neighbouring rows have the same value
   * (or while `(a, b) => boolean` says so). Blank values and group rows never merge.
   * Merging is visual: each row keeps its own value.
   */
  merge?: boolean | ((a: T, b: T) => boolean);
  /** Name of a registered column preset to start from (see `grid.registerPreset`). */
  preset?: string;
  /**
   * Row form settings. `false` leaves the column out of the form. `span`: how many of the
   * form's columns the field takes (at most the form's `columns`).
   */
  form?: false | { span?: number; placeholder?: string };
  cellClass?: string | ((params: CellParams<T>) => string | undefined);
  /**
   * Cell tooltip: `'overflow'` shows the cell text when it is cut off, `true` always shows it,
   * a function returns the text (or null for none). Set it in `defaultColumn` for every column.
   */
  tooltip?: boolean | 'overflow' | ((params: CellParams<T>) => string | null | undefined);
  /**
   * An AI column: `ai.fill` (the app's own language model) gives the values, a batch of rows
   * at a time, for rows as they come into view. They are written to the row's `field`, so
   * sorting, filters and exports see them; a row that has a value is not asked again until a
   * column it depends on changes or `refillAiColumn` is called. See [AI column](#ai-column).
   */
  ai?: AiColumnOptions<T>;
  /**
   * Lets a cell span this many columns to the right (within its pinned side). The cells it
   * covers are not drawn; the keyboard steps over them. Example: a section title row.
   */
  colSpan?: (params: CellParams<T>) => number;
  /**
   * Lets a cell span this many rows down: one real cell over them, with the value of its
   * first row (editable, one focus stop), unlike `merge`, which only draws equal values
   * together. The cells it covers are not drawn, are read-only and copy and export as blank;
   * Excel export writes a merged cell, print and PDF draw it once. A span stops before a
   * group row, a loading row, a cell under a `colSpan`, or the end of the page. `rowIndex`
   * in the params is the display index (in exports, the row's place in the exported rows).
   * Takes precedence over `merge` on the same column.
   */
  rowSpan?: (params: CellParams<T>) => number;
  /** Puts the master–detail toggle in this column (default: the first data column). */
  detailToggle?: boolean;
  /**
   * With `responsive`: when the columns do not fit the grid, the columns with the lowest
   * priority hide first and show in the row's details instead. Columns without a priority stay,
   * unless no column has one: then the scrolling columns hide from the last one.
   */
  hidingPriority?: number;
  /** Wraps long text onto more lines instead of cutting it off. */
  wrapText?: boolean;
  /**
   * The column keeps rich text (`{ richText: runs }`, part of the text bold or red) that comes
   * from outside: a paste with `pasteFormats` of a cell formatted in part, an Excel import with
   * `richText` (`xlsx: 'full'`). Default false: those give plain text, as before. Rich values
   * the app puts in the rows are drawn in any column. See [Rich text](#rich-text).
   */
  richText?: boolean;
  /**
   * Grows the row to fit this cell's content (wrapped text, rich content). Heights are
   * measured as rows come into view. Implies `wrapText`.
   */
  autoHeight?: boolean;
  /**
   * Shows a drag handle in the cell: drag it to move the row up or down, or (tree data)
   * into another row. Rows cannot be moved while sorted, grouped or loaded from a data source.
   */
  rowDrag?: boolean;
  /** Header tooltip. Without it, the header text shows when it is cut off. */
  headerTooltip?: string;
  /**
   * Wraps long header text onto more lines instead of cutting it off with an ellipsis. Also
   * on a header group. Lines that do not fit `headerHeight` are cut off: see
   * `autoHeaderHeight`.
   */
  wrapHeaderText?: boolean;
  /**
   * Grows the header row to fit this header's wrapped text (implies `wrapHeaderText`). On a
   * header group it grows that group row. Every header in the row gets the same height.
   */
  autoHeaderHeight?: boolean;
  /**
   * Inline styles for the cell element, e.g. `{ color: 'red', fontWeight: '600' }`, or a
   * function of the cell. Position and size (left, width, height) are the grid's: leave them.
   */
  cellStyle?: CellStyle | ((params: CellParams<T>) => CellStyle | undefined);
  /**
   * Formatting rules, as in a spreadsheet: a class or style for cells that meet a condition,
   * or a color scale over the column's values. Every rule that applies is used, in order,
   * until one with `stop: true`.
   */
  conditionalFormats?: ConditionalFormat<T>[];
  headerClass?: string;
  /** A built-in editor, the name of a registered one, or a factory. */
  editor?: BuiltinEditor | (string & {}) | EditorFactory<T>;
  /**
   * Choices for `select` and `combo` columns: a list, or a function of the row for lists that
   * depend on other cells (country → port; list those cells in `dependsOn`). The function
   * should return the same array for the same choices: labels are worked out once per array.
   * A value outside the list is accepted unless the column has the `inOptions` rule.
   */
  options?: Array<SelectOption | string | number> | ((row: T) => OptionList | null | undefined);
  /**
   * Turns the `combo` editor into a search on the server for long lists (customers,
   * products). Implies `editor: 'combo'`. See `ColumnLookup`.
   */
  lookup?: ColumnLookup<T>;
  /**
   * Built-in checks, run in order after `required` and before `validator`; the first one
   * that fails gives the cell's message. Skipped when the value is blank: use `required`
   * to reject blanks.
   */
  rules?: ValidationRule<T>[];
  /**
   * Column ids whose changes recheck this column on the same row, as when `end` must stay
   * after `start`. A `compare` rule adds its column without being listed here.
   */
  dependsOn?: string[];
  /** Overrides the grid's `validationMode` for this column. */
  validationMode?: ValidationMode;
  /** Return `true`/`undefined` when valid, or an error message. */
  validator?(value: unknown, row: T): true | string | undefined | void;
  /**
   * A check that needs an answer from elsewhere, such as the server saying a code is taken.
   * Runs when the value passes every other check and is not blank; the editor closes at once
   * and the cell is marked when the answer comes. `save()` waits for running checks. Abort
   * your request on `signal`: it fires when the value changed again. A rejected promise
   * marks the cell, so a failed check never lets a row through.
   */
  asyncValidator?(
    value: unknown,
    row: T,
    context: { signal: AbortSignal },
  ): Promise<true | string | undefined | void>;
  comparator?(a: unknown, b: unknown, rowA: T, rowB: T): number;
  /** A built-in aggregate, the name of a registered one, or a function. */
  aggregate?: AggregateName | (string & {}) | AggregateFn<T>;
  /** Show the tree / group toggle in this column. Defaults to the first data column. */
  tree?: boolean;
  /** Options for the default number formatter. */
  numberFormat?: Intl.NumberFormatOptions;
  /** Options for the default date formatter. */
  dateFormat?: Intl.DateTimeFormatOptions;
}

/** Column summary returned by `getColumns()`. */
export interface ColumnState<T = RowData> {
  colId: string;
  header: string;
  width: number;
  pinned?: PinSide;
  hidden: boolean;
  def: ColumnDef<T>;
}
