/**
 * Any row object. The one `any` of the public types: with `unknown`, an `interface Order`
 * would not satisfy `T extends RowData` (interfaces have no index signature), so apps would
 * have to turn their interfaces into type aliases.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type RowData = Record<string, any>;

export type ColumnType = 'text' | 'number' | 'date' | 'boolean' | 'select';

export type PinSide = 'left' | 'right';

export interface SelectOption {
  /** The value stored in the cell. */
  value: unknown;
  /** The text shown for the value. */
  label: string;
}

/** A cell in display coordinates (row index after filter/sort/group, column index in display order). */
export interface CellPosition {
  /** The row's index among the displayed rows, from 0. */
  rowIndex: number;
  /** The column's index among the displayed columns, from 0. */
  colIndex: number;
}

/**
 * A rectangle of cells in display coordinates, as `CellPosition`; all four bounds are
 * inclusive, and `setRange` orders them so that start is not after end.
 */
export interface CellRange {
  /** The first row's display index. */
  startRow: number;
  /** The first column's display index. */
  startCol: number;
  /** The last row's display index, inclusive. */
  endRow: number;
  /** The last column's display index, inclusive. */
  endCol: number;
}
