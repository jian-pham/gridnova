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
  /** Column ids of the group's grouping columns, outermost first. Empty for the grand total. */
  groupColIds: string[];
  /** The group's value in each of those columns, in the same order. Empty for the grand total. */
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
  /**
   * Returns the options that match the typed text, for this row. Abort the request on
   * `signal`: it fires when a newer search starts.
   */
  search(text: string, row: T, context: { signal: AbortSignal }): Promise<OptionList> | OptionList;
  /**
   * Characters to type before searching.
   * @defaultValue 1
   */
  minLength?: number;
  /**
   * Milliseconds to wait after the last key before searching.
   * @defaultValue 250
   */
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
  /** The cell's value, as the column reads it (`field`, `valueGetter` or `formula`). */
  value: unknown;
  /** The row's data object. */
  row: T;
  /** The row's node: id, state, level, group and tree information. */
  node: RowNode<T>;
  /** The resolved column. Its `def` is the column definition. */
  column: Column<T>;
  /** The row's index among the displayed rows (in exports, its place in the exported rows). */
  rowIndex: number;
  /** The grid. */
  api: GridApi<T>;
}

/**
 * Options of `renderer: 'timeline'` (`gridnova-planner/timeline`): each row is a bar from its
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
  /** The row's property with the share done, 0 to 100: a strip along the bottom of the bar. */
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
   * nothing keeps its dates). A task moved by hand is not held back.
   * @defaultValue false
   */
  autoSchedule?: boolean | 'asap';
  /**
   * Marks the critical path: the tasks that cannot end later without the plan ending later
   * (no slack between their dates and the plan's end, through the tasks that wait for them),
   * and the arrows between them.
   * @defaultValue false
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
   * move a focused bar a day, Alt+Shift+→ / Alt+Shift+← its end.
   * @defaultValue true
   */
  draggable?: boolean;
  /**
   * A line at the start of today.
   * @defaultValue true
   */
  today?: boolean;
}

/**
 * An event of a scheduler column (`renderer: 'scheduler'`): a plain object of the app's. The
 * fields the column reads are named by its options (`resourceField`, `start`, `end`, `title`,
 * `color`); the grid writes a moved or resized event's fields into the object itself.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type SchedulerEvent = Record<string, any>;

/** What `onEventChange` receives: an event about to move or change length. */
export interface SchedulerEventChange<E extends SchedulerEvent = SchedulerEvent> {
  /** The event, still as it was: its fields are written after the handler. */
  event: E;
  /** The scheduler column's id. */
  colId: string;
  /** How the change was made: a drag, a key, the event's menu, or `updateSchedulerEvent`. */
  source: 'drag' | 'keyboard' | 'menu' | 'api';
  /** The new start. */
  start: Date;
  /** The new end. */
  end: Date;
  /** The id of the row (resource) it is to be on. */
  resourceId: string;
  /** The start before. */
  oldStart: Date;
  /** The end before. */
  oldEnd: Date;
  /** The id of the row it was on. */
  oldResourceId: string;
}

/** What `onEventCreate` receives: an event drawn on empty space, or chosen from a menu. */
export interface SchedulerEventCreate<E extends SchedulerEvent = SchedulerEvent> {
  /**
   * The new event, with its resource, start and end (and an empty title) in the column's
   * fields. Change it here (a title, an id) before it is added.
   */
  event: E;
  /** The scheduler column's id. */
  colId: string;
  /** How it was made: drawn with the pointer, or from the menu (pointer or keyboard). */
  source: 'drag' | 'menu' | 'keyboard';
  /** The start. */
  start: Date;
  /** The end. */
  end: Date;
  /** The id of the row (resource) it is on. */
  resourceId: string;
}

/** What `onEventClick` and `onEventRemove` receive. */
export interface SchedulerEventParams<E extends SchedulerEvent = SchedulerEvent> {
  /** The event. */
  event: E;
  /** The scheduler column's id. */
  colId: string;
  /** The id of the row (resource) it is on. */
  resourceId: string;
  /** The pointer or key event that caused it, when there was one. */
  domEvent?: Event;
}

/** The hours work is done in, shaded outside on a scheduler's axis (`workingHours`). */
export interface SchedulerWorkingHours {
  /**
   * The hour work starts, 0 to 24 (`8.5` is 08:30).
   * @defaultValue 8
   */
  start?: number;
  /**
   * The hour work ends, 0 to 24.
   * @defaultValue 17
   */
  end?: number;
  /**
   * The days of the week work is done on, 0 (Sunday) to 6 (Saturday).
   * @defaultValue [1, 2, 3, 4, 5]
   */
  days?: number[];
}

/**
 * Options of `renderer: 'scheduler'` (`gridnova-planner/scheduler`): each row of the grid is
 * a resource (a person, a room, a machine) and many events sit on its row, on a time axis that
 * fills the column, with a two-tier time scale in the header. Events that overlap on one row
 * are stacked in lanes and the row grows to fit them. Dates are `Date` objects, timestamps or
 * text (`'2026-03-02T09:00'`); a change writes them back in the form they were read.
 */
export interface SchedulerOptions<E extends SchedulerEvent = SchedulerEvent> {
  /**
   * The events: an array, or a function that returns them (return the same array while
   * nothing changed: the grid indexes it by identity). With an array, the grid adds created
   * events to it and takes removed ones out; with a function the app does that in
   * `onEventCreate` and `onEventRemove`.
   */
  events: E[] | (() => readonly E[]);
  /**
   * The event's property holding the id of its row (resource): the grid's row id
   * (`getRowId`), compared as text.
   * @defaultValue 'resourceId'
   */
  resourceField?: string;
  /**
   * The event's property holding its start.
   * @defaultValue 'start'
   */
  start?: string;
  /**
   * The event's property holding its end: the moment it ends (an event from `'2026-03-02'`
   * to `'2026-03-04'` covers two days). An event without an end, or one before its start,
   * is a moment.
   * @defaultValue 'end'
   */
  end?: string;
  /**
   * The event's property holding its title.
   * @defaultValue 'title'
   */
  title?: string;
  /**
   * The event's colour: the name of its property holding a CSS colour, or a function of the
   * event. Default: the property `color`, else the theme's accent.
   */
  color?: string | ((event: E) => string | undefined);
  /** The first moment the axis shows. Default: the start of the day before the first event. */
  from?: Date | string | number;
  /** The last moment the axis shows. Default: the end of the day after the last event. */
  to?: Date | string | number;
  /**
   * The unit of the header's lower scale: hours (under days), days (under months), weeks
   * (under months) or months (under years). Default: by the room a day gets: hours from 480
   * pixels a day (20 an hour), days from 18, weeks from 4.
   */
  scale?: 'hour' | 'day' | 'week' | 'month';
  /**
   * The step, in minutes, that drags, keys and the menu move and resize events by. Default:
   * 15 minutes on an hour scale, else a day.
   */
  snap?: number;
  /**
   * Shades the time outside working hours (on an hour scale) and the days off. `true` is
   * 8:00 to 17:00, Monday to Friday.
   */
  workingHours?: boolean | SchedulerWorkingHours;
  /**
   * A line at the current moment.
   * @defaultValue true
   */
  now?: boolean;
  /**
   * The height of a lane, in pixels: a row holds one lane per stack of overlapping events.
   * Default: the grid's row height.
   */
  laneHeight?: number;
  /**
   * The name of a row (resource) in announcements and menus: the row's property, or a
   * function of the row. Default: the text of the first other column shown.
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  resourceName?: string | ((row: any) => string);
  /**
   * What an event shows inside its box: text or a DOM node. Default: its title. The box,
   * its colour, its place and its name for screen readers stay the grid's.
   */
  eventRenderer?(event: E): string | Node;
  /**
   * Events can be dragged in time and to another row, their ends dragged to change their
   * length, and empty space dragged over to create one; the keys and the event menu do the
   * same. `editable: false` on the column turns this off too.
   * @defaultValue true
   */
  editable?: boolean;
  /**
   * Before an event moves or changes length (one call per change, whatever made it): return
   * `false` to refuse it.
   */
  onEventChange?(change: SchedulerEventChange<E>): boolean | void;
  /**
   * Before an event drawn on empty space (or chosen from the menu) is added: change the
   * event, or return `false` to drop it.
   */
  onEventCreate?(create: SchedulerEventCreate<E>): boolean | void;
  /** Before an event is removed (Delete, or the event's menu): return `false` to keep it. */
  onEventRemove?(params: SchedulerEventParams<E>): boolean | void;
  /** An event was clicked, or Enter was pressed on the current event. */
  onEventClick?(params: SchedulerEventParams<E>): void;
}

/** Options of the built-in `renderer: 'link'`. */
export interface LinkOptions<T = RowData> {
  /** The text the cell shows. Default: the address. */
  label?: string | ((url: string, row: T) => string);
}

/** Options of the built-in `renderer: 'sparkline'`. */
export interface SparklineOptions {
  /**
   * `line`, `area`, `bar` (columns), or `winloss` (up for positive, down for negative).
   * @defaultValue 'line'
   */
  type?: 'line' | 'area' | 'bar' | 'winloss';
  /** Line and bar color. Default: the theme accent (`--gn-spark-color`). */
  color?: string;
  /** Color of negative bars. Default: the theme's `--gn-spark-negative`. */
  negativeColor?: string;
  /** Bottom of a fixed scale, shared by every cell. Default: each cell scales to its own values. */
  min?: number;
  /** Top of a fixed scale, shared by every cell. Default: each cell scales to its own values. */
  max?: number;
  /**
   * Chart height in pixels (at most the row height).
   * @defaultValue 22
   */
  height?: number;
  /**
   * Line and area points: `true` marks the lowest, highest and last; `'all'` marks every
   * point; `false` none.
   * @defaultValue true
   */
  markers?: boolean | 'all';
  /** Names of the points for their tooltips, such as month names. */
  labels?: string[];
}

/** Options of the built-in `renderer: 'bar'`. */
export interface DataBarOptions {
  /**
   * Bottom of the scale (the scale always takes in 0). Default: 0, or the column's lowest
   * value when it is negative.
   */
  min?: number;
  /** Top of the scale (the scale always takes in 0). Default: the column's highest value. */
  max?: number;
  /** Bar color, a CSS color. Default: the theme accent (`--gn-spark-color`). */
  color?: string;
  /** Color of the bars of negative values. Default: the theme's `--gn-spark-negative`. */
  negativeColor?: string;
  /**
   * Shows the formatted number over the bar.
   * @defaultValue true
   */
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
  /** Inline styles applied to the cell, like `cellStyle`. */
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

/**
 * What a cell renderer returns: text (shown as text, never parsed), a DOM node,
 * `{ html }` to insert markup as is, or content that mounts itself (`MountedContent`).
 * `null` and `undefined` leave the cell empty.
 *
 * `{ html }` is NOT sanitized: escape values that come from users before putting them in.
 */
export type CellRendererResult =
  string | number | Node | { html: string } | MountedContent | null | undefined;

/**
 * Content that mounts itself into the cell (a framework component, a chart, a widget).
 * `mount` gets an empty element; the cleanup it returns runs when the cell is thrown away
 * (row scrolled out, redraw, grid destroyed). The React and Vue wrappers produce this for
 * you when a renderer returns JSX or a vnode.
 */
export interface MountedContent {
  /**
   * Puts the content into the cell's empty element. May return a cleanup function, run when
   * the cell is thrown away.
   */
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

/**
 * One entry of the `columns` option: a data column, or a header group when it has `children`.
 * The grid's `defaultColumn` is merged under every column, then the column's `preset`, then the
 * column's own settings.
 */
export interface ColumnDef<T = RowData> {
  // ---- identity and header groups
  /** Property of the row, dot paths allowed (`address.city`). */
  field?: string;
  /**
   * Unique id, used by the methods, the events and the saved state. Default: `field`, else
   * the header, made unique with `_1`, `_2`… when two columns share it.
   */
  colId?: string;
  /** Header text. Default: the `field`. */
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
   * Unset, it starts closed.
   * @defaultValue false
   */
  openByDefault?: boolean;
  /**
   * On a column or group inside a header group: shows it only while that group is `'open'`,
   * or only while it is `'closed'` (a summary column). The group then gets an expand /
   * collapse button. Unset: always shown.
   */
  columnGroupShow?: 'open' | 'closed';
  /**
   * Name of a registered column preset to start from (see `grid.registerPreset`): a partial
   * column definition merged under this one, over the grid's `defaultColumn`.
   */
  preset?: string;

  // ---- type and value
  /**
   * The kind of value. Picks the default sorting, filter, editor, alignment, formatting and
   * export format. Without it the column is `'text'`, or the type `inferTypes` finds.
   * @defaultValue 'text'
   */
  type?: ColumnType;
  /**
   * Computes the cell value from the row instead of reading `field`. Sorting, filters,
   * exports and the formatter see what it returns. Without `field` or `valueSetter` the
   * column cannot be edited.
   */
  valueGetter?: (row: T) => unknown;
  /**
   * Stores an edited, pasted or filled value instead of writing it to `field`, for values kept
   * in another form or in several properties. Makes a column without `field` editable.
   */
  valueSetter?(row: T, value: unknown): void;
  /**
   * Computes the column from other fields of the row, such as `'qty * price'` or
   * `'ROUND(total * 1.1, 2)'`. Names are fields, column ids or `[Header text]`; other
   * formula columns may be used too. The column is read-only. Functions of your own are
   * added with `registerFunction`.
   */
  formula?: string;
  /**
   * Lets users type a formula into a cell: text starting with `=` (`=qty*price`) is stored
   * as is and the cell shows its result. The editor shows the formula again.
   * @defaultValue false
   */
  formulas?: boolean;
  /**
   * An AI column: `ai.fill` (the app's own language model) gives the values, a batch of rows
   * at a time, for rows as they come into view. They are written to the row's `field`, so
   * sorting, filters and exports see them; a row that has a value is not asked again until a
   * column it depends on changes or `refillAiColumn` is called.
   */
  ai?: AiColumnOptions<T>;

  // ---- sizing
  /**
   * Width in pixels. With `fitColumns` the column may grow past it to fill the grid, never
   * shrink below it.
   * @defaultValue 120
   */
  width?: number;
  /**
   * Smallest width any resize gives the column (drag, keyboard, `setColumnWidth`, autosize).
   * @defaultValue 40
   */
  minWidth?: number;
  /**
   * Largest width any resize gives the column.
   * @defaultValue 2000
   */
  maxWidth?: number;
  /**
   * Share of the free width, like CSS `flex-grow`. When any column has `flex`, only the flex
   * columns grow and `fitColumns` does nothing. Combine it with `minWidth`. A width chosen by
   * hand (resize, `setColumnWidth`, autosize, saved state) stops it for that column.
   */
  flex?: number;
  /**
   * The user can resize the column: by dragging the edge of its header, from the keyboard
   * (Alt+Left / Alt+Right) and from the header menu.
   * @defaultValue true
   */
  resizable?: boolean;

  // ---- pinning and visibility
  /** Keeps the column at the left or right edge while the rest scrolls. Unset: not pinned. */
  pinned?: PinSide;
  /**
   * The column starts hidden. Shown again from the column menu, the side panel or the API.
   * @defaultValue false
   */
  hidden?: boolean;
  /**
   * The user can move the column by dragging its header (and in the side panel's column
   * list). `false` keeps it in place.
   * @defaultValue true
   */
  movable?: boolean;
  /**
   * With `responsive`: when the columns do not fit the grid, the columns with the lowest
   * priority hide first and show in the row's details instead. Columns without a priority stay,
   * unless no column has one: then the scrolling columns hide from the last one.
   */
  hidingPriority?: number;

  // ---- sorting
  /**
   * A header click, the header keyboard and the header menu sort by this column. `false` turns
   * that off (a natural-language query cannot sort by it either). On a group column (one with
   * `children`), `false` stops a click on the group header from sorting.
   * @defaultValue true
   */
  sortable?: boolean;
  /**
   * The order of two cell values for sorting: negative when `a` comes first, positive when
   * `b` does, 0 when equal. Write it for ascending order: the grid reverses it for
   * descending. Blank values reach it too. Default: the order of the column's `type`, blanks
   * last.
   */
  comparator?(a: unknown, b: unknown, rowA: T, rowB: T): number;

  // ---- filtering
  /**
   * Filter kind for the filter row and the filter popup. `false` disables both. `'multi'`
   * combines several filters (`filterParts`) with AND in one popup. Default: from the column
   * `type` (`select` for `select` and `boolean` columns).
   */
  filter?: 'text' | 'number' | 'date' | 'select' | 'multi' | false;
  /**
   * With `filter: 'multi'`: the filters the popup shows, in order. `'values'` is the list of
   * values to tick; `'text'`, `'number'` and `'date'` are conditions that test the cell as
   * that kind (a `'text'` part on a number column matches the shown text). Default: the
   * column type's conditions, then the values.
   */
  filterParts?: FilterPart[];
  /**
   * Shows the header's filter button (the Excel-style popup). `false` hides the button and the
   * popup; `filter: false` hides them too.
   * @defaultValue true
   */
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

  // ---- editing
  /**
   * The column's cells can be edited, or a function that says so for each cell. A column
   * computed by `formula`, or with neither `field` nor `valueSetter`, is never editable.
   * Default: the grid's `editable` (false unless set).
   */
  editable?: boolean | ((params: CellParams<T>) => boolean);
  /**
   * A built-in editor, the name of a registered one, or a factory. Default: by `type`
   * (`number`, `date`, `select`, `checkbox` for `boolean`, else `text`); `combo` with a
   * `lookup`; `text` with `formulas`. `'combo'` filters the `options` as you type,
   * `'textarea'` edits text over several lines.
   */
  editor?: BuiltinEditor | (string & {}) | EditorFactory<T>;
  /**
   * Turns pasted or typed text into a value. Default: by `type` (numbers for `number`, yes /
   * no words for `boolean`, an option by label or value for `select`, else the text).
   */
  parser?: (text: string) => unknown;
  /**
   * Choices for `select`, `combo` and `multiselect` columns: a list, or a function of the row
   * for lists that depend on other cells (country → port; list those cells in `dependsOn`). The
   * function should return the same array for the same choices: labels are worked out once per
   * array. A value outside the list is accepted unless the column has the `inOptions` rule.
   */
  options?: Array<SelectOption | string | number> | ((row: T) => OptionList | null | undefined);
  /**
   * Turns the `combo` editor into a search on the server for long lists (customers,
   * products). Implies `editor: 'combo'`. See `ColumnLookup`.
   */
  lookup?: ColumnLookup<T>;
  /**
   * Row form settings. `false` leaves the column out of the form. `span`: how many of the
   * form's columns the field takes (at most the form's `columns`). `placeholder`: the
   * field's hint text.
   */
  form?: false | { span?: number; placeholder?: string };

  // ---- validation
  /**
   * The cell may not be blank: a blank value fails with the "required" message before any
   * other check. The row form marks the field with `*`.
   * @defaultValue false
   */
  required?: boolean;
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
  /**
   * Your own check, run after `required` and `rules`. Return `true` or `undefined` when the
   * value is valid, or an error message.
   */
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

  // ---- editor options
  /** Options of the number editor (`type: 'number'`): `min`, `max`, `step`, `decimals`. */
  numberInput?: NumberInputOptions;
  /** Options of the `date`, `datetime` and `daterange` editors: `min`, `max`, `hour12`… */
  dateInput?: DateEditorOptions;
  /** Options of the `time` editor: `step` (minutes Up / Down add), `min`, `max`, `hour12`. */
  timeInput?: TimeEditorOptions;
  /** Options of `editor: 'multiselect'`: `max`, `search`, `creatable`, `colors`. */
  multiSelect?: MultiSelectEditorOptions;
  /** The tree of `editor: 'treeselect'` and how it picks: `tree`, `multiple`, `leafOnly`… */
  treeSelect?: Partial<TreeSelectOptions<T>>;
  /** Options of `editor: 'file'`, or just its `upload` function. */
  upload?: FileEditorOptions<T> | FileEditorOptions<T>['upload'];
  /** Options of `editor: 'slider'`: `min`, `max`, `step`. */
  slider?: SliderOptions;

  // ---- formatting
  /**
   * Horizontal alignment of the cells. A cell format's alignment wins over it. Default: by
   * `type`, right for `number`, centred for `boolean`, else left.
   */
  align?: 'left' | 'center' | 'right';
  /**
   * Turns a value into display text, also used by copy and text exports. Default: by `type`,
   * with `numberFormat` and `dateFormat` in the grid's `locale`; an option's label for
   * `select` columns.
   */
  formatter?(value: unknown, params: CellParams<T>): string;
  /**
   * Options of the default number formatter, in the grid's `locale`. Also sets the number
   * format of the Excel export.
   */
  numberFormat?: Intl.NumberFormatOptions;
  /** Options of the default date formatter, in the grid's `locale`. */
  dateFormat?: Intl.DateTimeFormatOptions;

  // ---- rendering
  /**
   * Custom cell content: a function, or the name of a registered renderer (`'tags'`,
   * `'rating'`, `'progress'`, `'image'`, `'avatar'`, `'sparkline'`, `'bar'`, `'link'`, or your
   * own). The function returns text (shown as text), a DOM node, `{ html }` (inserted as
   * markup, not sanitized) or `{ mount, update? }`.
   */
  renderer?: string | ((params: CellParams<T>) => CellRendererResult);
  /** Options of `renderer: 'sparkline'`, a small chart of the numbers in the cell (an array). */
  sparkline?: SparklineOptions;
  /** Options of `renderer: 'bar'`, a bar behind the number sized by its value. */
  dataBar?: DataBarOptions;
  /** Options of `renderer: 'tags'`: `max` chips, then "+N"; `colors` by value. */
  tags?: TagsRendererOptions;
  /**
   * Options of `renderer: 'link'`, where the value is an address (http, https or mailto):
   * `label` is the text shown instead of the address.
   */
  link?: LinkOptions<T>;
  /** Options of `renderer: 'rating'` and `editor: 'rating'`: `max`, `allowHalf`, `color`. */
  rating?: RatingOptions;
  /** Options of `renderer: 'progress'`: `min`, `max`, `color`. */
  progress?: ProgressOptions;
  /** Options of `renderer: 'image'`. */
  image?: ImageOptions<T>;
  /** Options of `renderer: 'avatar'`. */
  avatar?: AvatarOptions<T>;
  /** Options of `renderer: 'timeline'` (the timeline module): the fields a row's bar reads. */
  timeline?: TimelineOptions<T>;
  /**
   * Options of `renderer: 'scheduler'` (the scheduler module): each row is a resource with
   * many events on a time axis. Its callbacks take the app's own event type
   * (`(m: Meeting) => …`); write `satisfies SchedulerOptions<Meeting>` to have them checked.
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  scheduler?: SchedulerOptions<any>;

  // ---- cell style and content
  /** Classes added to the column's cells: a string, or a function of the cell. */
  cellClass?: string | ((params: CellParams<T>) => string | undefined);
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
  /** Lights the cell up when its value changes. Default: the grid's `flashChanges`. */
  flash?: boolean;
  /**
   * Cell tooltip: `'overflow'` shows the cell text when it is cut off, `true` always shows it,
   * a function returns the text (or null for none). Set it in `defaultColumn` for every column.
   */
  tooltip?: boolean | 'overflow' | ((params: CellParams<T>) => string | null | undefined);
  /**
   * Wraps long text onto more lines instead of cutting it off.
   * @defaultValue false
   */
  wrapText?: boolean;
  /**
   * Grows the row to fit this cell's content (wrapped text, rich content). Heights are
   * measured as rows come into view. Implies `wrapText`.
   * @defaultValue false
   */
  autoHeight?: boolean;
  /**
   * The column keeps rich text (`{ richText: runs }`, part of the text bold or red) that comes
   * from outside: a paste with `pasteFormats` of a cell formatted in part, an Excel import with
   * `richText` (`xlsx: 'full'`). Unset, those give plain text. Rich values the app puts in the
   * rows are drawn in any column.
   * @defaultValue false
   */
  richText?: boolean;

  // ---- header
  /** Custom header content: text, a DOM node, `{ html }` (not sanitized) or `{ mount }`. */
  headerRenderer?: (column: Column<T>) => CellRendererResult;
  /** A class added to the column's header cell. */
  headerClass?: string;
  /** Header tooltip. Without it, the header text shows when it is cut off. */
  headerTooltip?: string;
  /**
   * Wraps long header text onto more lines instead of cutting it off with an ellipsis. Also
   * on a header group. Lines that do not fit `headerHeight` are cut off: see
   * `autoHeaderHeight`.
   * @defaultValue false
   */
  wrapHeaderText?: boolean;
  /**
   * Grows the header row to fit this header's wrapped text (implies `wrapHeaderText`). On a
   * header group it grows that group row. Every header in the row gets the same height.
   * @defaultValue false
   */
  autoHeaderHeight?: boolean;

  // ---- spans and merging
  /**
   * Merges cells down the column while neighbouring rows have the same value
   * (or while `(a, b) => boolean` says so). Blank values and group rows never merge.
   * Merging is visual: each row keeps its own value. Clicks land on the row under the
   * pointer, arrow keys step over a whole merged cell, and a range that touches one grows to
   * take all of it, as in Excel.
   * @defaultValue false
   */
  merge?: boolean | ((a: T, b: T) => boolean);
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

  // ---- grouping, tree and rows
  /**
   * The total of the column on group rows and in the footer (which turns on when a column has
   * one): a built-in aggregate, the name of a registered one, or a function. A function's
   * `context` names the group (`{ groupColIds, groupKeys }`, both empty for the footer). With
   * `treeData.aggregateParents`, tree parents show it too.
   */
  aggregate?: AggregateName | (string & {}) | AggregateFn<T>;
  /** Puts the tree and group toggle in this column. Default: the first shown data column. */
  tree?: boolean;
  /** Puts the master–detail toggle in this column. Default: the first data column. */
  detailToggle?: boolean;
  /**
   * Shows a drag handle in the cell: drag it to move the row up or down, or (tree data)
   * into another row. Rows cannot be moved while sorted, grouped or loaded from a data source.
   * @defaultValue false
   */
  rowDrag?: boolean;
}

/**
 * Column summary returned by `getColumns()`: one per data column, the shown ones first in
 * display order, then the hidden ones.
 */
export interface ColumnState<T = RowData> {
  /** The column's id. */
  colId: string;
  /** The header text (the `field` when the column has no `header`). */
  header: string;
  /** The current width in pixels. */
  width: number;
  /** The side the column is pinned to; undefined when it is not pinned. */
  pinned?: PinSide;
  /** Whether the column is hidden by the user, the API or its `hidden` setting. */
  hidden: boolean;
  /** The column definition, as merged with `defaultColumn` and its preset. */
  def: ColumnDef<T>;
}
