import type { RowData } from './common';
import type { RowNode } from './row';

/** One cell changed by someone else, to apply with `applyRemoteChanges`. */
export interface RemoteCellChange {
  /** The id (`getRowId`) of the changed row. */
  rowId: string | number;
  /** The id of the changed column; it must have a top-level `field`. */
  colId: string;
  /** The new value, written to the row's field. */
  value: unknown;
}

export interface RemoteChangeResult<T = RowData> {
  /** Rows that took at least one value. */
  updated: RowNode<T>[];
  /** Cells whose local value was kept and marked as a conflict. */
  conflicts: number;
  /**
   * Changes that were not applied: unknown row, unknown column, or a column without a
   * top-level `field` (computed, or a nested path) that a value cannot be written to.
   */
  skipped: RemoteCellChange[];
}

/** Someone else working on the grid, for `setPresence`. */
export interface PresenceUser {
  /** Stable id: the same person keeps the same color. */
  id: string;
  /** Shown on the cell, and read out in its tooltip. */
  name: string;
  /** CSS color. Default: picked from the id. */
  color?: string;
  /** The row they are on. Without `colId` the whole row is tinted. */
  rowId?: string | number;
  /** The cell they are on (with `rowId`). */
  colId?: string;
  /** They are typing in that cell: drawn dashed. */
  editing?: boolean;
}
