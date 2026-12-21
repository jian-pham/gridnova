/** One cell whose text matches. */
export interface FindMatch {
  rowId: string;
  colId: string;
}

/** Options of `find`. */
export interface FindOptions {
  /** Match upper and lower case exactly. Default false. */
  matchCase?: boolean;
  /** The whole cell text must match, not part of it. Default false. */
  wholeCell?: boolean;
}
