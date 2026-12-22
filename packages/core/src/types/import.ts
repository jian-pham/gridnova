/** How `importFile` / `importRows` put rows into the grid. */
export interface ImportOptions {
  /**
   * `append` (default) adds the rows at the end. `replace` deletes the current rows first.
   * `update` changes the rows whose `key` matches and adds the others.
   * @defaultValue 'append'
   */
  mode?: 'append' | 'replace' | 'update';
  /**
   * The first row holds column headers; without it columns go in shown order.
   * @defaultValue true
   */
  header?: boolean;
  /** File header → column id, for headers that match no column's header, id or field. */
  columns?: Record<string, string>;
  /** Column (id or field) that identifies a row in `update` mode. Default the `id` column. */
  key?: string;
  /** Separator of delimited text. Default: guessed from the first line (tab, `;` or `,`). */
  separator?: string;
  /** .xlsx: the sheet to read, by name (case ignored) or place from 0. Default the first. */
  sheet?: string | number;
  /**
   * .xlsx: the file's notes (Excel comments) become cell notes of the rows added or updated.
   * @defaultValue false
   */
  includeNotes?: boolean;
  /**
   * .xlsx: the file's cell styles become cell formats of the rows added or updated: bold,
   * italic, underline, RGB text and fill colors, alignment. `'full'` also reads theme and
   * indexed colors (with their tint), number formats (`numberFormat`), borders, and the styles
   * of whole columns and rows for the cells without one.
   * @defaultValue false
   */
  includeCellFormats?: boolean | 'full';
  /**
   * .xlsx: cells holding a formula get it as a typed formula (`=B1*C1`) when their column takes
   * formulas (`formulas: true`): addresses of the file are mapped to the grid's columns and
   * rows. A formula the grid cannot work out the same way keeps the value Excel saved.
   * @defaultValue false
   */
  formulas?: boolean;
  /**
   * .xlsx: merged ranges of the data become merged cells (`mergeCells`).
   * @defaultValue false
   */
  merges?: boolean;
  /**
   * .xlsx: text cells formatted in part (runs of rich text) keep their runs in columns with
   * `richText: true`; other columns get the text.
   * @defaultValue false
   */
  richText?: boolean;
  /**
   * .xlsx: the frozen rows and columns of the sheet become freeze panes.
   * @defaultValue false
   */
  freeze?: boolean;
  /**
   * .xlsx: a protected sheet protects the grid (`protectSheet`, with the file's flags and
   * password hash), and its unlocked cells get `locked: false` in their format.
   * @defaultValue false
   */
  protection?: boolean;
  /**
   * .xlsx: cells that link to an outside address (http, https, mailto) keep the link: a
   * `renderer: 'link'` column gets the address, a `formulas` column a `HYPERLINK` formula
   * with the cell's text as its label. Other columns keep the text.
   * @defaultValue false
   */
  hyperlinks?: boolean;
  /**
   * How many lines at the top of the file are headers (with `header` not false).
   * Over several lines (header groups), the last line names the columns and the lines above
   * name their groups, which pick between columns of the same header (`Q1 › Sales` and
   * `Q2 › Sales`). `'auto'` (.xlsx): as many lines as the merged header cells at the top take,
   * as the Excel export writes header groups; 1 without them.
   * @defaultValue 1
   */
  headerRows?: number | 'auto';
  /**
   * .xlsx: the file's defined names become the grid's names (`defineName`), so formulas
   * using them stay formulas. Names whose definition the grid cannot hold (another sheet, a
   * relative address, a function the grid lacks) are left out, and formulas using them keep
   * their values.
   * @defaultValue false
   */
  names?: boolean;
  /**
   * .xlsx: `'full'` reads everything the reader can: notes, `includeCellFormats: 'full'`,
   * `formulas`, `merges`, `freeze`, `names`, `protection`, `hyperlinks`, `richText` and
   * `headerRows: 'auto'`. Options given beside it win.
   */
  xlsx?: 'full';
}

/** How `importWorkbook` puts the sheets of a file into grids. */
export interface WorkbookImportOptions extends Omit<ImportOptions, 'sheet' | 'separator'> {
  /** Options of single sheets by their name in the file (case ignored), over the others. */
  sheets?: Record<string, Omit<ImportOptions, 'sheet' | 'separator'>>;
}

/** What an import did. Rows are tracked as changes (I / U / D), so `save()` sends them. */
export interface ImportResult {
  /** Rows added from the file: every row, or in `update` mode the rows whose key is new. */
  added: number;
  /** `update` mode: existing rows that took at least one new value. */
  updated: number;
  /** `replace` mode: the rows deleted before the file's rows were added. */
  deleted: number;
  /** Empty lines in the file. */
  skipped: number;
  /** Validation errors in the imported rows (shown in the cells). */
  errors: number;
  /** File headers that matched no column. */
  unmatched: string[];
}
