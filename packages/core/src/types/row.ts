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
  /** Present on group rows created by `groupBy`. */
  group?: GroupInfo<T>;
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
