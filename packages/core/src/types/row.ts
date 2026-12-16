/* eslint-disable @typescript-eslint/no-explicit-any */
import type { RowData } from './common';

/** Row edit status, compatible with the classic I/U/D model used by enterprise sheets. */
export type RowState = 'normal' | 'added' | 'changed' | 'deleted';

export interface RowNode<T = RowData> {
  /** Stable id. From `getRowId`, or generated. */
  id: string;
  data: T;
  state: RowState;
  /** Snapshot of `data` taken before the first edit. Set while the row is `changed`. */
  original?: T;
  /** State before the row was marked deleted, so it can be restored. */
  stateBeforeDelete?: RowState;
  /** Depth in a tree or group hierarchy. 0 for top level. */
  level: number;
  parent?: RowNode<T>;
  /** Child nodes, for tree data. */
  children?: RowNode<T>[];
  expanded: boolean;
  selected: boolean;
  /** Present on group rows created by `groupBy`, and on total rows (with `total`). */
  group?: GroupInfo<T>;
  /**
   * A total row (`groupTotalRow: 'bottom'`, `grandTotalRow`): `'group'` under the rows of
   * the group in `group`, `'grand'` for every row. Not a data row: read-only, not selected.
   */
  total?: 'group' | 'grand';
  /**
   * Lazy tree children (`treeData.getChildren`): `'loading'` while they load, `'error'` when
   * that failed, `'loaded'` once they came (possibly none).
   */
  childrenState?: 'loading' | 'error' | 'loaded';
  /** Validation errors keyed by column id. */
  errors?: Record<string, string>;
  /** A row of a `dataSource` that has not loaded yet. */
  loading?: boolean;
  /** Set on rows of `pinnedTopRowData` / `pinnedBottomRowData`. */
  pinned?: 'top' | 'bottom';
  /**
   * Tree data with `aggregateParents`: totals of the rows below this one, keyed by column id.
   * Shown (and sorted, exported) instead of the row's own values in those columns.
   */
  aggregates?: Record<string, any>;
  /**
   * Cells where a transaction brought a server value that differs from the user's unsaved
   * one, keyed by column id. Cleared when the cell is written again, on commit and revert.
   */
  conflicts?: Record<string, CellConflict>;
}

/** A cell the user and the server both changed, to different values. */
export interface CellConflict {
  /** The user's value, still in the cell. */
  local: any;
  /** The server's value, now the cell's baseline. */
  server: any;
}

/**
 * Data pushed by the server (`grid.applyTransaction`): applied as the saved state, not as the
 * user's changes. Rows are found by `getRowId`.
 */
export interface RowTransaction<T = RowData> {
  /** New rows. A row whose id is already in the grid is applied as an update. */
  add?: T[];
  /** Where `add` puts the rows among the top-level rows. Default: at the end. */
  addIndex?: number;
  /** Rows with their id and the fields that changed; other fields are left as they are. */
  update?: Array<Partial<T>>;
  /** Rows to take out, by id or row object, even when the user changed them. */
  remove?: Array<string | number | T>;
}

/**
 * Data pushed by the server into a `dataSource` grid (`applyServerTransaction`): changes the
 * loaded blocks of one level without loading them again.
 */
export interface ServerTransaction<T = RowData> extends RowTransaction<T> {
  /** Group keys of the level, from the top (`groupKeys` of its requests). Default: the top. */
  route?: unknown[];
  /** Tree data: the id of the row whose children change. */
  parentId?: string | number;
  /** Where `add` puts the rows in the level. Default: at the end. */
  addIndex?: number;
}

export interface ServerTransactionResult<T = RowData> extends TransactionResult<T> {
  /**
   * `'applied'`, or `'notLoaded'` when the level has not loaded (a closed group): nothing was
   * added or removed there, as its rows will come from the server when it opens.
   */
  status: 'applied' | 'notLoaded';
}

export interface TransactionOptions {
  /**
   * Flash the cells whose value changed and the added rows. Default: as `flashChanges` and
   * the columns' `flash` say.
   */
  flash?: boolean;
}

export interface TransactionResult<T = RowData> {
  added: RowNode<T>[];
  updated: RowNode<T>[];
  removed: RowNode<T>[];
  /** Ids in `update` and `remove` that matched no row; they were ignored. */
  notFound: string[];
}

export interface GroupInfo<T = RowData> {
  field: string;
  colId: string;
  key: any;
  label: string;
  leafCount: number;
  leaves: RowNode<T>[];
  aggregates: Record<string, any>;
}

export interface ChangeSet<T = RowData> {
  added: T[];
  changed: T[];
  deleted: T[];
}

export type SaveRow<T = RowData> = T & { _status: 'I' | 'U' | 'D' };

export interface ValidationError {
  rowId: string;
  rowIndex: number;
  colId: string;
  message: string;
}
