/** One cell whose text matches. */
export interface FindMatch {
  /** The id (`getRowId`) of the matching cell's row. */
  rowId: string;
  /** The id of the matching cell's column. */
  colId: string;
}

/** Options of `find`. */
export interface FindOptions {
  /**
   * Match upper and lower case exactly.
   * @defaultValue false
   */
  matchCase?: boolean;
  /**
   * The whole cell text must match, not part of it.
   * @defaultValue false
   */
  wholeCell?: boolean;
}
