/** How `importFile` / `importRows` put rows into the grid. */
export interface ImportOptions {
  /**
   * `append` (default) adds the rows at the end. `replace` deletes the current rows first.
   * `update` changes the rows whose `key` matches and adds the others.
   */
  mode?: 'append' | 'replace' | 'update';
  /** The first row holds column headers. Default true; without it columns go in shown order. */
  header?: boolean;
  /** File header → column id, for headers that match no column's header, id or field. */
  columns?: Record<string, string>;
  /** Column (id or field) that identifies a row in `update` mode. Default the `id` column. */
  key?: string;
  /** Separator of delimited text. Default: guessed from the first line (tab, `;` or `,`). */
  separator?: string;
}

/** What an import did. Rows are tracked as changes (I / U / D), so `save()` sends them. */
export interface ImportResult {
  added: number;
  updated: number;
  deleted: number;
  /** Empty lines in the file. */
  skipped: number;
  /** Validation errors in the imported rows (shown in the cells). */
  errors: number;
  /** File headers that matched no column. */
  unmatched: string[];
}
