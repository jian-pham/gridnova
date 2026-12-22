import type { PinSide } from './common';
import type { AdvancedFilter, FilterModel, SortItem } from './filter';
import type { PivotConfig } from './pivot';
import type { MergeArea } from './options';

/** One column in a saved state. Missing fields keep the column as it is. */
export interface ColumnStateItem {
  /** The column's id. Unknown ids are skipped on restore. */
  colId: string;
  /** Width in pixels. A column that `fitColumns` grew is saved at the width it asked for. */
  width?: number;
  /** True when the column is hidden. */
  hidden?: boolean;
  /** Side the column is pinned to; `null` unpins. */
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
  /**
   * Data columns in order (pinned columns keep their side). Columns not listed go last on
   * restore.
   */
  columns?: ColumnStateItem[];
  /** The sort, as `getSortModel()` gives it. */
  sort?: SortItem[];
  /** The column filters, as `getFilterModel()` gives them, filter-popup filters included. */
  filter?: FilterModel;
  /** The quick filter text. */
  quickFilter?: string;
  /** The cross-column filter (`setAdvancedFilter`), or null when there is none. */
  advancedFilter?: AdvancedFilter | null;
  /** Grouped column ids, outermost first. */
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
  /** Ids of the selected rows. Needs the rows to be there: restore it after loading data. */
  selectedRows?: string[];
  /** The focused cell, or null when none is focused. Needs the rows to be there on restore. */
  focusedCell?: { rowId: string; colId: string } | null;
  /** Scroll position of the body in pixels. Needs the rows to be there on restore. */
  scroll?: { top: number; left: number };
  /** The current page, from 0 (`pagination: true`). */
  page?: number;
  /** Rows per page. */
  pageSize?: number;
  /**
   * Merged areas, by the ids of their rows and columns. Present when there are any or in
   * spreadsheet mode (where users merge), so restoring an empty list unmerges.
   */
  merges?: MergeArea[];
}

export type GridStatePart = keyof GridState;

/**
 * Saves the state to `localStorage` (or another storage) and restores it on create. It saves
 * 300 ms after a change and when the grid is destroyed; unreadable or full storage is ignored.
 */
export interface StatePersistOptions {
  /** Storage key. To reset, remove the key and create the grid again. */
  key: string;
  /**
   * Parts to keep. Default: pivot, columns, columnGroups, sort, filter, quickFilter,
   * advancedFilter, groupBy, expanded, details, pageSize, merges.
   */
  parts?: GridStatePart[];
  /**
   * Where to keep it: any object with `getItem` / `setItem`, e.g. `sessionStorage`.
   * @defaultValue localStorage
   */
  storage?: Pick<Storage, 'getItem' | 'setItem'>;
}
