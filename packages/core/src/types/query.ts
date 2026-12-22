import type { ColumnType, SelectOption } from './common';
import type { AdvancedFilter, FilterModel, SortItem } from './filter';
import type { PivotConfig } from './pivot';

/**
 * What a `queryAssistant` returns: the view to show. A part left out stays as it is; `null`
 * (or an empty list) clears it. Column ids come from `QueryContext.columns`.
 */
export interface GridQuery {
  /** The sort, first item first. */
  sort?: SortItem[] | null;
  /** Column filters, by column id. Replaces every column filter. */
  filter?: FilterModel | null;
  /** The cross-column filter (and / or, nested), as `setAdvancedFilter` takes it. */
  advancedFilter?: AdvancedFilter | null;
  /** Quick filter text. */
  quickFilter?: string | null;
  /** Column ids to group by. */
  groupBy?: string[] | null;
  /** Pivot mode, as `setPivot` takes it (fields by column id). */
  pivot?: Pick<PivotConfig, 'rows' | 'columns' | 'values' | 'rowTotals' | 'grandTotals'> | null;
  /** A short answer to show the user, e.g. "Orders over 1,000 in Hanoi, newest first". */
  message?: string;
}

/** A column as the assistant sees it. */
export interface QueryColumn {
  /** The column id, to use in the answer's sort, filter, grouping and pivot. */
  colId: string;
  /** The header text the user sees. */
  header: string;
  /** The row field the column reads, when it has one. */
  field?: string;
  /** The column's type, which decides the filter operators that fit it. */
  type: ColumnType;
  /** Choices of a select column: `in` lists take values, text operators compare labels. */
  options?: SelectOption[];
  /** True when the column is hidden now. */
  hidden: boolean;
  /** False when the column cannot be sorted by the user (`sortable: false`). */
  sortable: boolean;
  /** False when the column cannot be filtered by the user (`filter: false`). */
  filterable: boolean;
}

/** What `queryAssistant` gets besides the question. */
export interface QueryContext {
  /** The grid's data columns (the source columns in pivot mode), hidden ones included. */
  columns: QueryColumn[];
  /** The view now, in the same shape as the answer: an assistant can refine it. */
  current: Required<Omit<GridQuery, 'message'>>;
  /** The grid's `locale` option, when set. */
  locale?: string;
  /** Today as `YYYY-MM-DD`, for "this month" and the like. */
  today: string;
  /** Aborted when a newer question is asked or the grid is destroyed. */
  signal: AbortSignal;
}

/**
 * Turns a question into a view (`queryAssistant` option): typically sends the question and
 * `context.columns` to the app's own language model and maps its answer to a `GridQuery`.
 * The grid has no provider, key or network of its own.
 */
export type QueryAssistant = (
  question: string,
  context: QueryContext,
) => GridQuery | Promise<GridQuery>;

/** What `grid.ask()` resolves with, and the payload of the `queryAnswered` event. */
export interface AskResult {
  /** The question as asked. */
  question: string;
  /** The assistant's answer; undefined when it failed. */
  query?: GridQuery;
  /** True when the answer was valid and is now shown (one undo step). */
  applied: boolean;
  /** Why the answer was not applied: unknown columns, bad operators, a failed request. */
  errors: string[];
}
