import type { RowData } from './common';
import type { AggregateFn, AggregateName, ColumnDef } from './column';

/** A value a pivot works out for every cell: a field and how to combine its values. */
export interface PivotValue<T = RowData> {
  /** Column id or field to read (formula columns too). */
  field: string;
  /** Default `sum` for number columns, else `count`. Any registered aggregate name works. */
  aggregate?: AggregateName | (string & {}) | AggregateFn<T>;
  /** Header text. Default "Sum of Amount", "Count of Region", … */
  header?: string;
}

/**
 * Turns rows around: one row per value of the `rows` fields, one column per value of the
 * `columns` fields, and in each cell the `values` combined over the rows it covers.
 * Names are column ids or fields of the grid's columns.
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
