import type { RowData } from './common';
import type { AggregateFn, AggregateName, ColumnDef } from './column';
import type { DataSource } from './server';

/**
 * A date interval for grouping and pivots, written after a field: `'orderDate:month'`.
 * `year`, `quarter`, `month`, `week` (ISO, from Monday) and `day` cut the timeline, so March
 * 2025 and March 2026 are two groups. `quarterOfYear`, `monthOfYear` and `dayOfWeek` are
 * parts that repeat: every March falls in one group.
 */
export type DateInterval =
  'year' | 'quarter' | 'month' | 'week' | 'day' | 'quarterOfYear' | 'monthOfYear' | 'dayOfWeek';

/**
 * How a pivot value is shown, instead of the plain aggregate:
 * - `percentOfTotal`: share of the grand total of the value;
 * - `percentOfRow`: share of the row's total (over every `columns` value);
 * - `percentOfColumn`: share of the column's total (over every pivot row);
 * - `runningTotal`: the sum of this cell and the ones above it, down the pivot's rows in
 *   their own order; it starts again in each group of rows;
 * - `percentOfParentRow`: share of the total of the row's parent group (of the grand total
 *   for the outermost rows), as Excel's "% of Parent Row Total";
 * - `percentOfParentColumn`: share of the total of the column's parent in the column fields
 *   (of the row's total with one column field), as Excel's "% of Parent Column Total";
 * - `rank`: the rank among the items of the last row field under the same parent, largest
 *   first (`{ rank }` to choose the order or the field);
 * - `{ differenceFrom }`: the difference from another item of a field (Excel's "Difference
 *   From" and "% Difference From").
 *
 * Shares and differences read totals over every pivoted row, not what a filter leaves.
 */
export type PivotShowAs =
  | 'percentOfTotal'
  | 'percentOfRow'
  | 'percentOfColumn'
  | 'runningTotal'
  | 'percentOfParentRow'
  | 'percentOfParentColumn'
  | 'rank'
  | PivotDifferenceFrom
  | PivotRank;

/**
 * Shows a cell as its difference from the cell of another item of a field, the other fields
 * the same: `{ differenceFrom: 'month', item: 'previous' }` is the change since last month.
 * The base item's own cells, cells with nothing to compare with and totals over the field
 * are blank.
 */
export interface PivotDifferenceFrom {
  /** A row or column field of the pivot, as named in `rows` / `columns` (or its column id). */
  differenceFrom: string;
  /**
   * The item to compare with: `'previous'` (default) or `'next'` among the field's items
   * under the same parent, or a value of the field (a `Date` for date fields).
   * @defaultValue 'previous'
   */
  item?: unknown;
  /** `(value − base) / base`, shown as a percent, instead of `value − base`. */
  percent?: boolean;
}

/**
 * Shows a cell as its rank among the cells of the other items of a field, the other fields
 * the same. Equal values share a rank and the next ranks are skipped (1, 2, 2, 4), as
 * Excel's RANK; blanks are not ranked. Totals over the field are blank.
 */
export interface PivotRank {
  /** `descending`: the largest is 1 (`'rank'` alone); `ascending`: the smallest is 1. */
  rank: 'ascending' | 'descending';
  /** The field to rank along. Default the last row field (the last column field without rows). */
  field?: string;
}

/** A value a pivot works out for every cell: a field and how to combine its values. */
export interface PivotValue<T = RowData> {
  /** Column id or field to read (formula columns too). Not with `calculate`. */
  field?: string;
  /** Default `sum` for number columns, else `count`. Any registered aggregate name works. */
  aggregate?: AggregateName | (string & {}) | AggregateFn<T>;
  /**
   * A calculated value, worked out from the other values of the same cell, keyed by their
   * `id`: `{ id: 'margin', calculate: (v) => v.revenue - v.cost }`. Totals and subtotals
   * calculate again from the totals of those values (Excel's calculated fields).
   *
   * Or an expression over those ids in the grid's formula syntax, `'revenue - cost'`: unlike
   * a function it is kept by `getState` and can be sent to a data source.
   */
  calculate?: ((values: Record<string, number | null>) => unknown) | string;
  /**
   * Name of the value for `calculate` of the others. Default: its `field`; required for a
   * calculated value and when two values read the same field.
   */
  id?: string;
  /** Header text. Default "Sum of Amount", "Count of Region", … (the `id` when calculated). */
  header?: string;
  /** Show the value another way: a share of a total, a running total, a difference, a rank. */
  showAs?: PivotShowAs;
  /** Worked out (for `calculate`) but not shown as a column. */
  hidden?: boolean;
  /**
   * Number format of the cells. Default: the field's; a percent for shares and percent
   * differences; whole numbers for a rank.
   */
  numberFormat?: Intl.NumberFormatOptions;
}

/**
 * Turns rows around: one row per value of the `rows` fields, one column per value of the
 * `columns` fields, and in each cell the `values` combined over the rows it covers.
 * Names are column ids or fields of the grid's columns, optionally with a date interval
 * (`'orderDate:month'`, see `DateInterval`).
 */
export interface PivotConfig<T = RowData> {
  /** Fields whose values become the rows. With more than one, the first ones group the rows. */
  rows: string[];
  /** Fields whose values become columns. Empty or missing: one column per value. */
  columns?: string[];
  /** What the cells show. A name alone means its default aggregate. */
  values: Array<string | PivotValue<T>>;
  /**
   * A "Total" column per value at the right, over all `columns` values.
   * @defaultValue true
   */
  rowTotals?: boolean;
  /**
   * A total row (the footer) and subtotals of the row groups.
   * @defaultValue true
   */
  grandTotals?: boolean;
  /** Rows to leave out before pivoting. */
  filter?: (row: T) => boolean;
}

/**
 * Data a pivot gives (`grid.computePivot`): ready for
 * `createGrid(el, { columns, rowData: rows })`.
 */
export interface PivotResult {
  /** Row fields first (pinned left), then one column per `columns` value and value. */
  columns: ColumnDef<PivotRow>[];
  /** One row per combination of the `rows` fields' values, keyed by the generated column ids. */
  rows: PivotRow[];
  /** Grand totals keyed by the generated column ids. */
  totals: Record<string, unknown>;
  /** The leading row fields, to pass as `groupBy` for subtotals. */
  groupBy: string[];
}

/** One row of a pivot: row field values and cell values, keyed by column id. */
export type PivotRow = Record<string, unknown>;

/** What `pivotDrillDown` gets: the source rows behind a pivot cell. */
export interface PivotDrillDownParams<T = RowData> {
  /** The source rows the cell's number was worked out from. */
  rows: T[];
  /** The generated column id (`pivot:<value index>:<column values>`). */
  colId: string;
  /** The value's settings; undefined for a column of the row fields. */
  value?: PivotValue<T>;
  /** Values of the `columns` fields of the cell; null for a Total column. */
  columnKeys: unknown[] | null;
  /** Values of the `rows` fields of the cell (fewer for a subtotal, none for the grand total). */
  rowKeys: unknown[];
  /** The cell's number as shown. */
  cellValue: unknown;
  /**
   * With a data source (`pivotSupport.drillDown`) `rows` is empty and this data source gives
   * the cell's rows: it asks the grid's own with `pivotDrillDown`. Pass it to a grid, or call
   * `getRows` yourself.
   */
  dataSource?: DataSource<T>;
}
