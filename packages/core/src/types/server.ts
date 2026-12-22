import type { AdvancedFilter, FilterModel, SortItem } from './filter';
import type { PivotShowAs } from './pivot';

/** What the grid asks a data source for: a block of rows, sorted and filtered. */
export interface DataSourceParams {
  /** First row wanted, from 0. */
  startRow: number;
  /** One past the last row wanted. */
  endRow: number;
  /** The sort, first key first. Empty when the rows are not sorted. */
  sort: SortItem[];
  /** The column filters, keyed by column id. Empty when none is set. */
  filter: FilterModel;
  /** The quick filter text (`setQuickFilter`); `''` when none. */
  quickFilter: string;
  /**
   * The cross-column filter (`setAdvancedFilter`), when one is set. Rows must pass it as
   * well as `filter` and `quickFilter`. Its conditions are as in `filter`, plus a `colId`.
   */
  advancedFilter?: AdvancedFilter;
  /** Grouped column ids (`groupBy`). Empty without grouping. */
  groupBy: string[];
  /**
   * Keys of the open groups above the rows wanted, from the top. With `groupBy: ['region',
   * 'product']`: `[]` asks for region groups, `['North']` for North's product groups,
   * `['North', 'Pens']` for the data rows in it. While it is shorter than `groupBy`, answer
   * with one row per group: the group column's value and the totals of the aggregate columns.
   */
  groupKeys: unknown[];
  /**
   * Tree data (`treeData` with `isParent`): the id (`getRowId`) of the open row whose
   * children are wanted. Undefined for the top level.
   */
  parentId?: string;
  /**
   * Pivot mode (`setPivot`), or undefined. Answer with pivot rows: the `rows` fields, then a
   * value per generated column id (see `pivotCellId`), and `pivotKeys` in the result.
   * `groupBy` and `groupKeys` then walk the leading `rows` fields. `serverPivot` does it all
   * for rows held in memory (or as a model for SQL).
   */
  pivot?: ServerPivot;
  /**
   * A pivot drill-down (`pivotDrillDown` with `pivotSupport.drillDown`): answer with the
   * source rows behind the cell, sorted by `sort` and filtered by `filter` (the drill-down
   * grid's own, over the grid's columns), as for a plain request. `pivot` says which fields
   * the keys belong to. `serverPivot` answers it too.
   */
  pivotDrillDown?: ServerPivotDrillDown;
  /** Aborted when the grid no longer needs the block (sort, filter or refresh changed). */
  signal: AbortSignal;
}

/** Pivot settings sent to a data source: names as given to `setPivot`, functions left out. */
export interface ServerPivot {
  /** Fields whose values become the rows, as given to `setPivot`. */
  rows: string[];
  /** Fields whose values become columns; empty for one column per value. */
  columns: string[];
  /** What the cells show, one entry per value. */
  values: ServerPivotValue[];
  /**
   * Whether to answer with a "Total" column per value over all `columns` values. True unless
   * the pivot sets `rowTotals: false`, and false when there are no `columns` fields.
   */
  rowTotals: boolean;
}

/**
 * A pivot value as sent to a data source. `id`, `calculate`, `showAs` and `hidden` are only
 * there when the value has them and the data source works them out (`pivotSupport`).
 */
export interface ServerPivotValue {
  /** The field or column id; `''` for a calculated value. */
  field: string;
  /** The aggregate's name (`'sum'` for a custom aggregate function, which cannot be sent). */
  aggregate: string;
  /** The name other values' `calculate` use for it, when set. */
  id?: string;
  /** A calculated value: an expression over the other values' ids (`'revenue - cost'`). */
  calculate?: string;
  /** How the value is shown (a share, a running total, a difference, a rank). */
  showAs?: PivotShowAs;
  /** Worked out for `calculate` only: no column shows it. */
  hidden?: boolean;
}

/** The cell a pivot drill-down asks the rows of (`DataSourceParams.pivotDrillDown`). */
export interface ServerPivotDrillDown {
  /** The generated column id of the cell (`pivot:<value index>:<column values>`). */
  colId: string;
  /** Index of the value in `pivot.values`. */
  valueIndex: number;
  /** Values of the first row fields (fewer for a subtotal, none for the grand total). */
  rowKeys: unknown[];
  /** Values of the column fields; null for a Total column. */
  columnKeys: unknown[] | null;
}

/**
 * What a data source works out in pivot mode beyond plain aggregates. Each flag sends more in
 * the request; without it the grid leaves those values out (with a console warning) or, for
 * drill-down, offers none.
 */
export interface PivotSupport {
  /** `showAs` values are sent; the server answers with the numbers as shown. */
  showAs?: boolean;
  /**
   * Calculated values whose `calculate` is an expression string, and `hidden` values, are
   * sent; the server answers with their results. Functions stay in memory only.
   */
  calculate?: boolean;
  /** Drill-down asks `getRows` with `pivotDrillDown` for the rows behind a cell. */
  drillDown?: boolean;
}

/** A data source's answer. */
export interface DataSourceResult<T> {
  /**
   * The rows of the block, from `startRow`. At a group level, one row per group; in pivot
   * mode, pivot rows.
   */
  rows: T[];
  /**
   * Total rows (or groups, at a group level) that match. Without it the grid finds the end
   * itself: the first block that comes back shorter than asked is the last, and the scrollbar
   * grows as rows load.
   */
  rowCount?: number;
  /**
   * Footer totals for every matching row, keyed by column id (columns with `aggregate`).
   * Read from the answers for the top level.
   */
  totals?: Record<string, unknown>;
  /**
   * Pivot mode: every combination of the `columns` fields' values (one array per generated
   * column, in display order). The grid builds its columns from them.
   */
  pivotKeys?: unknown[][];
}

/** The rows a `viewportSource` subscription is for: the rows on screen, with a few around. */
export interface ViewportRange<T> {
  /** Display index of the first row (counting earlier pages). */
  firstRow: number;
  /** Display index of the last row, inclusive. */
  lastRow: number;
  /** Ids (`getRowId`) of the data rows in it, in display order. Group and loading rows are left out. */
  rowIds: string[];
  /** Those rows. */
  rows: T[];
}

/**
 * Live values for the rows in view (`viewportSource`), like a ticker: the grid says which
 * rows are on screen and the source pushes new values for those rows only.
 */
export interface ViewportSource<T> {
  /**
   * Called when the rows in view change (after scrolling settles). Push partial rows (the id
   * and the fields that changed) for these rows until the returned function is called; the
   * grid calls it before the next `subscribe`, and on destroy. Pushes after that are ignored.
   */
  subscribe(
    range: ViewportRange<T>,
    push: (changes: Array<Partial<T>>) => void,
  ): (() => void) | void;
}

/** Rows that live on a server: the grid asks for blocks as they scroll into view. */
export interface DataSource<T> {
  /**
   * Called for each block of rows the grid needs, with the current sort, filter, grouping
   * and pivot. May answer at once or with a promise; stop work when `params.signal` aborts.
   */
  getRows(params: DataSourceParams): Promise<DataSourceResult<T>> | DataSourceResult<T>;
  /**
   * What the server works out in pivot mode beyond plain aggregates. Default: none, so
   * `showAs`, calculated and hidden values are left out and drill-down is off.
   */
  pivotSupport?: PivotSupport;
}
