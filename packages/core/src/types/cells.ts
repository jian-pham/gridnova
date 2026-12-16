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
 * shortcut), `api` (`setNote` / `setCellFormat`), `undo`, `redo`.
 */
export type CellMetaSource = 'edit' | 'api' | 'undo' | 'redo';
