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
  value: unknown;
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
