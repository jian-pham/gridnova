import type { RowData } from './common';

/** Row edit status, compatible with the classic I/U/D model used by enterprise sheets. */
export type RowState = 'normal' | 'added' | 'changed' | 'deleted';

/**
 * The grid's record of one row: the data object and what the grid knows about it (edit state,
 * place in a tree or group, selection). Group rows, total rows and rows still loading are
 * nodes too.
 */
export interface RowNode<T = RowData> {
  /** Stable id. From `getRowId`, or generated. */
  id: string;
  /** The row's data object, as given in `rowData` (edits write into it). */
  data: T;
  /**
   * Edit status since the last commit: `'added'`, `'changed'`, `'deleted'` (still shown,
   * marked) or `'normal'`.
   */
  state: RowState;
  /** Snapshot of `data` taken before the first edit. Set while the row is `changed`. */
  original?: T;
  /** State before the row was marked deleted, so it can be restored. */
  stateBeforeDelete?: RowState;
  /** Depth in a tree or group hierarchy. 0 for top level. */
  level: number;
  /** The group row or tree parent above this row; undefined at the top level. */
  parent?: RowNode<T>;
  /** Child nodes, for tree data. */
  children?: RowNode<T>[];
  /** A group row or tree parent is open, showing the rows below it. */
  expanded: boolean;
  /** The row is selected. */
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
  aggregates?: Record<string, unknown>;
  /**
   * Cells where a transaction brought a server value that differs from the user's unsaved
   * one, keyed by column id. Cleared when the cell is written again, on commit and revert.
   */
  conflicts?: Record<string, CellConflict>;
}

/** A cell the user and the server both changed, to different values. */
export interface CellConflict {
  /** The user's value, still in the cell. */
  local: unknown;
  /** The server's value, now the cell's baseline. */
  server: unknown;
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

/** What `applyServerTransaction` did. */
export interface ServerTransactionResult<T = RowData> extends TransactionResult<T> {
  /**
   * `'applied'`, or `'notLoaded'` when the level has not loaded (a closed group): nothing was
   * added or removed there, as its rows will come from the server when it opens.
   */
  status: 'applied' | 'notLoaded';
}

/** Options of `applyTransaction` and `applyServerTransaction`. */
export interface TransactionOptions {
  /**
   * Flash the cells whose value changed and the added rows. Default: as `flashChanges` and
   * the columns' `flash` say.
   */
  flash?: boolean;
}

/** What `applyTransaction` did, as row nodes. */
export interface TransactionResult<T = RowData> {
  /** Nodes of the rows added. */
  added: RowNode<T>[];
  /** Nodes of the rows updated (including `add` rows whose id was already there). */
  updated: RowNode<T>[];
  /** Nodes of the rows taken out. */
  removed: RowNode<T>[];
  /** Ids in `update` and `remove` that matched no row; they were ignored. */
  notFound: string[];
}

/** What a group row (`node.group`) knows about its group. Total rows carry one too. */
export interface GroupInfo<T = RowData> {
  /**
   * The field grouped by (the column id when the column has no `field`); empty on the grand
   * total.
   */
  field: string;
  /** Id of the grouping column; empty on the grand total. */
  colId: string;
  /** The value the rows of the group share; `null` on the grand total. */
  key: unknown;
  /** The text the group row shows: the key as the column formats it, or `(blank)`. */
  label: string;
  /**
   * Rows in the group that are not deleted, shown as the count next to the label. -1 when it is
   * not known (a server group whose count did not come).
   */
  leafCount: number;
  /** The data rows of the group, at every level below it. */
  leaves: RowNode<T>[];
  /** The group's totals, keyed by column id, for the columns with `aggregate`. */
  aggregates: Record<string, unknown>;
}

/** The changes since the last commit, as row data objects (`getChanges()`). */
export interface ChangeSet<T = RowData> {
  /** Rows added. */
  added: T[];
  /** Rows edited that existed before. */
  changed: T[];
  /** Rows marked deleted, as they were before any edit. */
  deleted: T[];
}

/**
 * A changed row as `getSaveData()` gives it: the row's fields and `_status`, `I` (added),
 * `U` (changed) or `D` (deleted).
 */
export type SaveRow<T = RowData> = T & { _status: 'I' | 'U' | 'D' };

/** An error to show on a cell, as a save handler returns it and `showErrors` takes it. */
export interface CellError {
  /** Id of the row. */
  rowId: string | number;
  /** Id of the column. Left out: the error is about the row as a whole. */
  colId?: string;
  /** What the user reads. */
  message: string;
}

/** One invalid cell, as `validate()` returns it. */
export interface ValidationError {
  /** Id of the row. */
  rowId: string;
  /** The row's index among the displayed rows; -1 when it is not shown (filtered, collapsed). */
  rowIndex: number;
  /** Id of the column. */
  colId: string;
  /** The message of the first check that failed. */
  message: string;
}
