import type { PinSide } from './common';
import type { AdvancedFilter, FilterModel, SortItem } from './filter';
import type { PivotConfig } from './pivot';
import type { MergeArea } from './options';

/** One column in a saved state. Missing fields keep the column as it is. */
export interface ColumnStateItem {
  colId: string;
  width?: number;
  hidden?: boolean;
  /** `null` unpins. */
  pinned?: PinSide | null;
}

/**
 * What the user changed in a grid, as plain JSON: column order, widths, visibility and pinning,
 * sort, filters, grouping, open groups and tree rows, and optionally selection, focus and scroll.
 * Every part is optional: `setState` applies only the parts it is given.
 */
export interface GridState {
  /**
   * Pivot mode's settings, or null when off. Functions in it (`filter`, custom aggregates,
   * `calculate` functions) are not kept; `calculate` expression strings are.
   */
  pivot?: PivotConfig | null;
  /** Data columns in order (pinned columns keep their side). */
  columns?: ColumnStateItem[];
  sort?: SortItem[];
  filter?: FilterModel;
  quickFilter?: string;
  /** The cross-column filter (`setAdvancedFilter`), or null when there is none. */
  advancedFilter?: AdvancedFilter | null;
  groupBy?: string[];
  /** Ids of the open group rows and tree rows. The others are closed on restore. */
  expanded?: string[];
  /** Ids of the rows whose detail panel is open (master–detail). */
  details?: string[];
  /**
   * Open state of the collapsible header groups, by group id. Only present when the columns
   * have such groups.
   */
  columnGroups?: Record<string, boolean>;
  /** Ids of the selected rows. */
  selectedRows?: string[];
  focusedCell?: { rowId: string; colId: string } | null;
  scroll?: { top: number; left: number };
  /** The current page, from 0 (`pagination: true`). */
  page?: number;
  pageSize?: number;
  /**
   * Merged areas, by the ids of their rows and columns. Present when there are any or in
   * spreadsheet mode (where users merge), so restoring an empty list unmerges.
   */
  merges?: MergeArea[];
}

export type GridStatePart = keyof GridState;

/** Saves the state to `localStorage` (or another storage) and restores it on create. */
export interface StatePersistOptions {
  /** Storage key. */
  key: string;
  /**
   * Parts to keep. Default: pivot, columns, columnGroups, sort, filter, quickFilter,
   * advancedFilter, groupBy, expanded, details, pageSize, merges.
   */
  parts?: GridStatePart[];
  /** Default `localStorage`. Any object with `getItem` / `setItem`, e.g. `sessionStorage`. */
  storage?: Pick<Storage, 'getItem' | 'setItem'>;
}
