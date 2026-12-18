import type {
  ColumnDef,
  DataSource,
  DataSourceParams,
  DataSourceResult,
  FilterPart,
} from '../types';

/**
 * How a field is typed on the server: it decides how a value is written in a query (OData
 * literals) or a body (dates). `date` is a day without time (OData `Edm.Date`, written
 * `2026-03-05`); `datetime` an instant (`Edm.DateTimeOffset`, written in ISO 8601, UTC).
 */
export type FieldType = 'string' | 'number' | 'boolean' | 'date' | 'datetime' | 'guid';

/** What an adapter knows about one column. */
export interface FieldInfo {
  /**
   * The name on the server, when it differs from the column id. OData takes a property path
   * (`customer/name`); REST and GraphQL get it as given. Rows that come back are read from it
   * and saved rows are written to it.
   */
  name?: string;
  /** The server type. Default: from the column's `type` (`date` columns are `datetime`), else from the value. */
  type?: FieldType;
  /** The parts of a combined filter (`filter: 'multi'`); default from the column. */
  filterParts?: FilterPart[];
  /** The aggregate a group row (and `totals`) carries for this column. Default: the column's `aggregate` when it is a name. */
  aggregate?: 'sum' | 'avg' | 'min' | 'max' | 'count';
}

/** One test of a {@link FilterNode}: a field, an operator and its values. */
export interface FilterLeaf {
  /** The field's server name. */
  field: string;
  op:
    | 'eq'
    | 'ne'
    | 'gt'
    | 'ge'
    | 'lt'
    | 'le'
    | 'contains'
    | 'notContains'
    | 'startsWith'
    | 'endsWith'
    | 'in'
    | 'blank'
    | 'notBlank';
  /** The value (numbers are numbers, dates are `Date`s, a `date` field's day is `YYYY-MM-DD`). */
  value?: unknown;
  /** The values of `in`. Blanks are not in it: they become a `blank` test joined with `or`. */
  values?: unknown[];
  /** The field's type. */
  type: FieldType;
  /** Text tests ignore case, as the grid's own filters do. */
  ignoreCase?: boolean;
  /** A text test on a field that is not text (a `'text'` part of a combined filter on a number column). */
  asText?: boolean;
}

/**
 * The grid's filters as one tree, ready to send: the column filters, the filter builder's
 * tree, the quick filter (when `quickFilterFields` is set), the open groups' keys and the
 * parent of a tree level, joined with `and`. `{ and: [] }` passes every row and `{ or: [] }`
 * none. REST and GraphQL sources send it as JSON; OData writes it as `$filter`.
 */
export type FilterNode = { and: FilterNode[] } | { or: FilterNode[] } | FilterLeaf;

/** Options every adapter takes. */
export interface AdapterOptions<T> {
  /** The grid's columns: their `field`, `type`, `filterParts` and `aggregate` are read. */
  columns?: ColumnDef<T>[];
  /** Per column id: the server name and type, where the columns do not say. Wins over `columns`. */
  fields?: Record<string, FieldInfo>;
  /** The `fetch` to call. Default: the global one. */
  fetch?: typeof fetch;
  /** Headers for every request, or a function giving them (an access token, say). */
  headers?: HeadersInit | (() => HeadersInit | Promise<HeadersInit>);
  /**
   * Reads (rows, values) tried again after a network error, a 5xx or a 429, with a delay
   * doubling from `delay` ms (default 300). Saves are never tried again. Default 0.
   */
  retry?: number | { count: number; delay?: number };
  /**
   * Columns the quick filter searches (contains, ignoring case), added to the filter. Without
   * it the quick filter goes as it is: OData `$search`, REST `search`, GraphQL `search`.
   */
  quickFilterFields?: string[];
  /**
   * Tree data with a data source: the field holding a row's parent id. A level's request then
   * filters on it (`parentId`, or blank for the top level). Without it REST and GraphQL send
   * `parentId` as it is, and OData cannot load tree levels.
   */
  parentField?: string;
}

/** A data source made by an adapter: `getRows` and the filter values. */
export interface AdapterSource<T> extends DataSource<T> {
  getRows(params: DataSourceParams): Promise<DataSourceResult<T>>;
  /** The distinct values of a column, for its `filterValues` (the filter popup's list). */
  getFilterValues(colId: string, options?: { signal?: AbortSignal }): Promise<unknown[]>;
}
