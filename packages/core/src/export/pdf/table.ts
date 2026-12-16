import type { CellFormat } from '../../types';

/** Horizontal alignment of a column's cells. */
export type PrintAlign = 'left' | 'right' | 'center';

/** One cell as text. `indent` (px) is the tree level indent, set only in the tree column. */
export interface PrintCell {
  text: string;
  indent?: number;
  /** Rows this cell covers (`column.rowSpan`), when more than one. */
  rowSpan?: number;
  /** True for a cell under a row span from a row above: it is drawn by that cell. */
  spanned?: boolean;
  /** The cell's format (`setCellFormat`), only when the export asks for formats (Word). */
  format?: CellFormat;
}

/** A body row: plain data, a group row (bold) or the totals row (bold, rule above). */
export interface PrintRow {
  kind: 'data' | 'group' | 'total';
  cells: PrintCell[];
}

/** The table that `print()` and the PDF export render, already formatted. */
export interface PrintTable {
  /** Width in px as in the grid, and alignment, per column. */
  columns: Array<{ width: number; align: PrintAlign }>;
  /** Header rows, top first; group headers span their columns. */
  header: Array<Array<{ text: string; span?: number }>>;
  rows: PrintRow[];
}
