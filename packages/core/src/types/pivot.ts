import type { RowData } from './common';
import type { AggregateFn, AggregateName, ColumnDef } from './column';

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
 *   their own order; it starts again in each group of rows.
 */
export type PivotShowAs = 'percentOfTotal' | 'percentOfRow' | 'percentOfColumn' | 'runningTotal';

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
   */
  calculate?: (values: Record<string, number | null>) => unknown;
  /**
   * Name of the value for `calculate` of the others. Default: its `field`; required for a
   * calculated value and when two values read the same field.
   */
  id?: string;
  /** Header text. Default "Sum of Amount", "Count of Region", … (the `id` when calculated). */
  header?: string;
  /** Show the value another way: a share of a total, or a running total. */
  showAs?: PivotShowAs;
  /** Worked out (for `calculate`) but not shown as a column. */
  hidden?: boolean;
  /** Number format of the cells. Default: the field's, or a percent for the `percentOf…`. */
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
  /** A "Total" column per value at the right, over all `columns` values. Default true. */
  rowTotals?: boolean;
  /** A total row (the footer) and subtotals of the row groups. Default true. */
  grandTotals?: boolean;
  /** Rows to leave out before pivoting. */
  filter?: (row: T) => boolean;
}

/** Data a pivot gives (`grid.getPivot`): ready for `createGrid(el, { columns, rowData: rows })`. */
export interface PivotResult {
  /** Row fields first (pinned left), then one column per `columns` value and value. */
  columns: ColumnDef<PivotRow>[];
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
}
