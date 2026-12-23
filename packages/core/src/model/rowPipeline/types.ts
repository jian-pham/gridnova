// The types of the row pipeline (RowModel.compute): what goes in, what comes out, and what a
// pass keeps for the next push.
import type {
  AdvancedFilter,
  AggregateFn,
  FilterModel,
  GroupInfo,
  RowNode,
  SortItem,
} from '../../types';
import type { Column, ColumnModel } from '../ColumnModel';
import type { ColumnTotals } from '../aggregate';
import type { SortMode } from '../sort';

/** More changed rows than this and a push sorts all rows again: each moved row costs a few copies of the list. */
export const MOVE_LIMIT = 64;

/**
 * Rows whose values alone changed (`noteChanged`): the next pass may move just them instead
 * of filtering and sorting every row again.
 */
export interface ChangedRows<T> {
  nodes: Set<RowNode<T>>;
  /** `dataVersion` before the change, and after it. */
  from: number;
  to: number;
  /** The rows' data before the change (shallow copies), to find where they were. */
  before?: Map<RowNode<T>, T>;
}

/** What `moveChanged` leaves: the filtered and sorted lists, and the changed rows' places. */
export interface MovedRows<T> {
  source: RowNode<T>[];
  data: RowNode<T>[];
  /** Each `source` row's index in `roots`; null: `source` is all roots, in order. */
  idx: number[] | null;
  /** The changed rows that were or are in `source`: index in `roots`, counted in totals now. */
  counted: Array<{ node: RowNode<T>; index: number; counted: boolean }>;
  /** Known without reading the rows: none of `source` is deleted. */
  noneDeleted?: boolean;
}

/**
 * A group the last grouped pass drew, kept so a push can move just the changed rows
 * (`moveGrouped`): its rows in data order with their indexes in `roots`, its totals by
 * `ColumnTotals` (positions are places in `nodes`), and below it either its subgroups (an
 * open group above the last level) or its rows as drawn (an open group of the last level).
 */
export interface GroupEntry<T> {
  /** The group row (kept in `groupCache`) and its total row under an open group. */
  row: RowNode<T>;
  total: RowNode<T> | null;
  depth: number;
  /** The bucket key (`String` of the value, `\u0000` for a blank) and the first row's value. */
  k: string;
  key: unknown;
  nodes: RowNode<T>[];
  idx: number[];
  /** Rows not deleted: the group's `leafCount`. */
  live: number;
  totals: ColumnTotals<T> | null;
  children: GroupEntry<T>[] | null;
  byK: Map<string, GroupEntry<T>> | null;
  /** Rows as drawn under an open group of the last level, with their indexes in `roots`. */
  sorted: RowNode<T>[] | null;
  sortedIdx: number[] | null;
  /** How the last sort compared each sorted column in this group; null: not sorted. */
  modes: SortMode[] | null;
}

/** The groups of the last grouped pass, for the next push (`moveGrouped`). */
export interface Grouped<T> {
  key: string;
  groupCols: Column<T>[];
  aggCols: Column<T>[];
  aggregates: unknown;
  top: GroupEntry<T>[];
  byK: Map<string, GroupEntry<T>>;
  /** Deleted rows among the filtered ones (none: `leaves` is a copy of the filtered list). */
  deleted: number;
  /** The last push's row numbers, and the groups' lengths they were made for. */
  numbered?: { shape: string; rowNumbers: number[] };
}

/** What `group` records for `Grouped` while it builds the groups of a push. */
export interface GroupRecord<T> {
  /** Each grouped row's index in `roots`; null: the rows are all roots, in order. */
  idx: number[] | null;
  aggCols: Column<T>[];
  top: GroupEntry<T>[];
  /** False once a group could not be kept (a custom aggregate): nothing is kept then. */
  ok: boolean;
}

/** Rows that passed a flat filter pass, with their indexes in `roots` (null: all roots, in order). */
export interface Passed<T> {
  key: string;
  quick: string[];
  passed: RowNode<T>[];
  idx: number[] | null;
}

/** The last flat sort. `data` is `source` sorted; `dataIdx` each row's index in `roots`. */
export interface Sorted<T> {
  key: string;
  source: RowNode<T>[];
  data: RowNode<T>[];
  /** Positions into `source` in sorted order; null when not sorted (`data` is `source`). */
  order: Uint32Array | null;
  modes: SortMode[];
  dataIdx?: number[];
  /** No row of `source` was deleted: a push need not read every row's state again. */
  noneDeleted?: boolean;
}

export interface PipelineInput<T> {
  columns: ColumnModel<T>;
  sort: SortItem[];
  filter: FilterModel;
  quickFilter: string;
  /** Cross-column filter: rows must pass it too. Conditions on unknown columns are ignored. */
  advancedFilter?: AdvancedFilter | null;
  groupBy: string[];
  groupDefaultExpanded: boolean | number;
  /** With group by, filters on aggregated columns test each group's aggregate. */
  groupAggFiltering?: boolean;
  /** With group by, keeps only the groups this returns true for. */
  groupFilter?: (group: GroupInfo<T>, level: number) => boolean;
  hideDeleted: boolean;
  /**
   * Ids of rows hidden by `hideRows`: left out like filtered rows (with their tree children),
   * but not a filter. `hiddenVersion` changes whenever the set does.
   */
  hidden?: ReadonlySet<string>;
  hiddenVersion?: number;
  /** `'bottom'`: a total row under the rows of each open group. */
  groupTotalRow?: 'top' | 'bottom';
  /** `'top'` / `'bottom'`: a grand total row first or last in the list. */
  grandTotalRow?: 'top' | 'bottom' | 'pinnedBottom';
  /** Lazy tree children: the loading or error row to show under an open row without children. */
  standIn?: (node: RowNode<T>) => RowNode<T> | undefined;
  /** Label of a total row: of a group (its label), or of every row (null). */
  totalLabel?: (groupLabel: string | null) => string;
  /** Named aggregates (built-in and registered). */
  aggregates?: Record<string, AggregateFn<unknown>>;
  /**
   * Most numbers the totals kept for pushes may hold (`totalsCacheSize`); above it a push
   * adds the totals up from the rows. Default `TOTALS_CACHE_SIZE`.
   */
  totalsCacheSize?: number;
  /** Text of a cell, as shown to the user. Used for text filters. */
  textOf: (col: Column<T>, node: RowNode<T>) => string;
  /** Lower-cased text of all `cols` for the quick filter (may be cached). */
  quickTextOf?: (node: RowNode<T>, cols: Column<T>[]) => string;
}

export interface PipelineResult<T> {
  /** Rows to display, in order. */
  rows: RowNode<T>[];
  /** Row number shown for each displayed row (0 for group rows). */
  rowNumbers: number[];
  /** Data rows that passed the filter, deleted rows excluded. */
  leaves: RowNode<T>[];
  /** Footer aggregates keyed by column id. */
  totals: Record<string, unknown>;
}
