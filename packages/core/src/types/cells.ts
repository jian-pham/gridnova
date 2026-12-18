/** A cell, named by its row id and column id. */
export interface CellRef {
  rowId: string | number;
  colId: string;
}

/**
 * A note on a cell (`notes`, `setNote`). Notes belong to the row id, so they follow the row
 * through sort, filter and grouping.
 */
export interface CellNote {
  rowId: string | number;
  colId: string;
  text: string;
}

/**
 * What changed a note or a cell format: `edit` (the cell menu, the note editor or a
 * shortcut), `api` (`setNote` / `setCellFormat`), `paste` (formats pasted with
 * `pasteFormats`), `undo`, `redo`.
 */
export type CellMetaSource = 'edit' | 'api' | 'paste' | 'undo' | 'redo';

/**
 * A format a user (or code) put on a cell: font style, colors, alignment. It wins over the
 * column's `align` and `conditionalFormats`; the column's `cellStyle` still comes last.
 */
export interface CellFormat {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  /** Text color, a CSS color. `#rgb` / `#rrggbb` / `rgb()` also go into Excel exports. */
  color?: string;
  /** Fill (background) color, a CSS color. */
  background?: string;
  align?: 'left' | 'center' | 'right';
  /**
   * An Excel number format code (`#,##0.00`, `0%`, `d mmm yyyy`): numbers and dates of the
   * cell are shown through it instead of the column's format. Excel import (`'full'`) sets it.
   */
  numberFormat?: string;
  /** Borders, as CSS borders (`1px solid #000`). Excel import (`'full'`) sets them. */
  borderTop?: string;
  borderRight?: string;
  borderBottom?: string;
  borderLeft?: string;
  /**
   * Font family name (`Arial`). Excel import (`'full'`) sets it when it is not the workbook's
   * normal font.
   */
  fontFamily?: string;
  /**
   * Font size in points. Excel import (`'full'`) sets it when it is not the workbook's normal
   * size.
   */
  fontSize?: number;
}

/**
 * Changes to make to cell formats (`setCellFormat`): a value sets that part, null removes it,
 * a missing key leaves it as it is.
 */
export type CellFormatPatch = { [K in keyof CellFormat]?: CellFormat[K] | null };

/** A cell's format, as `cellFormats` takes and `getCellFormats` returns it. */
export interface CellFormatEntry {
  rowId: string | number;
  colId: string;
  format: CellFormat;
}

/** `userFormatting` as an object: the colors the cell menu offers. */
export interface UserFormattingOptions {
  /** Text colors in the "Text color" submenu. */
  textColors?: string[];
  /** Fill colors in the "Fill color" submenu. */
  fillColors?: string[];
}
