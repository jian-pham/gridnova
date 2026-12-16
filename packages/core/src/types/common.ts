/* eslint-disable @typescript-eslint/no-explicit-any */

/** Any row object. */
export type RowData = Record<string, any>;

export type ColumnType = 'text' | 'number' | 'date' | 'boolean' | 'select';

export type PinSide = 'left' | 'right';

export interface SelectOption {
  value: any;
  label: string;
}

/** A cell in display coordinates (row index after filter/sort/group, column index in display order). */
export interface CellPosition {
  rowIndex: number;
  colIndex: number;
}

export interface CellRange {
  startRow: number;
  startCol: number;
  endRow: number;
  endCol: number;
}
