/** A cell, named by its row id and column id. */
export interface CellRef {
  /** The row's id (`getRowId`). */
  rowId: string | number;
  /** The column's id. */
  colId: string;
}

/**
 * A note on a cell (`notes`, `setNote`). Notes belong to the row id, so they follow the row
 * through sort, filter and grouping.
 */
export interface CellNote {
  /** The id of the row the note belongs to. */
  rowId: string | number;
  /** The id of the column the note belongs to. */
  colId: string;
  /** The note's text, shown as plain text. */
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
  /** Bold text. */
  bold?: boolean;
  /** Italic text. */
  italic?: boolean;
  /** Underlined text. */
  underline?: boolean;
  /** Text color, a CSS color. `#rgb` / `#rrggbb` / `rgb()` also go into Excel exports. */
  color?: string;
  /** Fill (background) color, a CSS color. */
  background?: string;
  /**
   * A gradient fill over `background`, as CSS: `linear-gradient(90deg, #ff0000 0%, #0000ff
   * 100%)` or `radial-gradient(circle at 50% 50%, …)` with hex or `rgb()` stops (other values
   * are not drawn). Excel import (`'full'`) sets it with `background` as its first stop, for
   * exports that draw a plain fill; the Excel export writes it back as a gradient fill.
   */
  gradient?: string;
  /** Horizontal alignment of the cell's content; wins over the column's `align`. */
  align?: 'left' | 'center' | 'right';
  /**
   * An Excel number format code (`#,##0.00`, `0%`, `d mmm yyyy`): numbers and dates of the
   * cell are shown through it instead of the column's format. Excel import (`'full'`) sets it.
   */
  numberFormat?: string;
  /** Top border, as a CSS border (`1px solid #000`). Excel import (`'full'`) sets borders. */
  borderTop?: string;
  /** Right border, as a CSS border. */
  borderRight?: string;
  /** Bottom border, as a CSS border. */
  borderBottom?: string;
  /** Left border, as a CSS border. */
  borderLeft?: string;
  /**
   * Diagonal borders as CSS borders: `Down` from the top left to the bottom right corner,
   * `Up` from the bottom left to the top right. Excel import (`'full'`) sets them; Excel
   * holds one line style for both, so the export writes `Down`'s when both are set.
   */
  borderDiagonalUp?: string;
  /**
   * Diagonal border from the top left to the bottom right corner, as a CSS border. The Excel
   * export writes its line style when both diagonals are set.
   */
  borderDiagonalDown?: string;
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
  /**
   * Whether the cell is locked when the sheet is protected (`protection`). Cells are locked
   * unless they say `locked: false`, as in Excel, so only `false` is kept; `true` or null
   * takes the cell back to the default. Excel export writes it as the style's protection,
   * and an import reads it back.
   */
  locked?: boolean;
}

/**
 * A password hash of a protected sheet, as an `.xlsx` file holds it. `algorithm` is the
 * hash's name (`SHA-512`, as Excel writes it) with `value` and `salt` in Base64 and
 * `spinCount` rounds; or `legacy`, Excel's old 16-bit hash, with `value` as four hex digits.
 * It is not security: anyone with the file can take the protection out.
 */
export interface ProtectionHash {
  /** The hash's name: `SHA-512` (as Excel writes it) or `legacy`, Excel's old 16-bit hash. */
  algorithm: string;
  /** The hash in Base64, or four hex digits for `legacy`. */
  value: string;
  /** The salt in Base64 (SHA-512 only). */
  salt?: string;
  /** Hashing rounds (SHA-512 only); a hash made here uses 100000. */
  spinCount?: number;
}

/**
 * What a protected sheet still lets the user do (`protection`, `protectSheet`), as the check
 * boxes of Excel's Protect Sheet dialog. Everything not allowed here is refused; cells whose
 * format has `locked: false` stay editable.
 */
export interface SheetProtection {
  /**
   * A password `unprotectSheet` will ask for. Only its hash is kept (SHA-512, salted, as
   * Excel writes it), never the text. A hash in a file is no security: see the docs.
   */
  password?: string;
  /** A password hash as a file holds it (an Excel import gives one). `password` wins. */
  hash?: ProtectionHash;
  /** Format cells: bold, colors, alignment… from the keys and the cell menu. */
  allowFormatCells?: boolean;
  /** Format columns: resize, autosize, hide and show them from the header. */
  allowFormatColumns?: boolean;
  /** Format rows: hide and show them (row number menu). */
  allowFormatRows?: boolean;
  /** Insert columns (spreadsheet cell menu). */
  allowInsertColumns?: boolean;
  /** Insert rows (spreadsheet cell and row number menus). */
  allowInsertRows?: boolean;
  /** Delete columns (spreadsheet cell menu). */
  allowDeleteColumns?: boolean;
  /** Delete rows (spreadsheet cell and row number menus). */
  allowDeleteRows?: boolean;
  /** Sort from the header: click, keys, menu. */
  allowSort?: boolean;
  /** Filter from the header: filter popup, filter row, filter builder. */
  allowFilter?: boolean;
  /** Add, edit and delete notes (Excel's "Edit objects"). */
  allowNotes?: boolean;
}

/**
 * Changes to make to cell formats (`setCellFormat`): a value sets that part, null removes it,
 * a missing key leaves it as it is.
 */
export type CellFormatPatch = { [K in keyof CellFormat]?: CellFormat[K] | null };

/** A cell's format, as `cellFormats` takes and `getCellFormats` returns it. */
export interface CellFormatEntry {
  /** The id of the cell's row. */
  rowId: string | number;
  /** The id of the cell's column. */
  colId: string;
  /** The cell's format. */
  format: CellFormat;
}

/** `userFormatting` as an object: the colors the cell menu offers. */
export interface UserFormattingOptions {
  /** Text colors in the "Text color" submenu. */
  textColors?: string[];
  /** Fill colors in the "Fill color" submenu. */
  fillColors?: string[];
}

/**
 * A piece of a rich text value with its own look. Keys left out take the cell's look (its
 * format, else the grid's). Colors are CSS colors; `fontSize` is in points.
 */
export interface RichTextRun {
  /** The run's text. */
  text: string;
  /** Bold text. */
  bold?: boolean;
  /** Italic text. */
  italic?: boolean;
  /** Underlined text. */
  underline?: boolean;
  /** Struck through. */
  strike?: boolean;
  /** Text color, a CSS color. */
  color?: string;
  /** Font family name (`Arial`). */
  fontFamily?: string;
  /** Font size in points. */
  fontSize?: number;
}

/**
 * A cell value made of runs of text, each with its own look (part of the text bold, part
 * red), as Excel's rich text. Its text is the runs' texts joined: sorting, filtering, find,
 * formulas, CSV and the clipboard's text see that.
 */
export interface RichText {
  /** The runs of text, in order. */
  richText: RichTextRun[];
}
