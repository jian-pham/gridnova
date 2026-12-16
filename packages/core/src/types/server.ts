import type { AdvancedFilter, FilterModel, SortItem } from './filter';

/** What the grid asks a data source for: a block of rows, sorted and filtered. */
export interface DataSourceParams {
  /** First row wanted, from 0. */
  startRow: number;
  /** One past the last row wanted. */
  endRow: number;
  sort: SortItem[];
  filter: FilterModel;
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
  /** Aborted when the grid no longer needs the block (sort, filter or refresh changed). */
  signal: AbortSignal;
}

/** Pivot settings sent to a data source: names as given to `setPivot`, functions left out. */
export interface ServerPivot {
  rows: string[];
  columns: string[];
  values: Array<{ field: string; aggregate: string }>;
  rowTotals: boolean;
}

/** A data source's answer. */
export interface DataSourceResult<T> {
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
  getRows(params: DataSourceParams): Promise<DataSourceResult<T>> | DataSourceResult<T>;
}
