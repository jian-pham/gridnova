export type FilterOperator =
  | 'contains'
  | 'notContains'
  | 'equals'
  | 'notEquals'
  | 'startsWith'
  | 'endsWith'
  | 'gt'
  | 'gte'
  | 'lt'
  | 'lte'
  | 'between'
  | 'in'
  | 'blank'
  | 'notBlank'
  /** every condition in `conditions` must match */
  | 'and'
  /** at least one condition in `conditions` must match */
  | 'or'
  /**
   * A combined column filter (`filter: 'multi'`): every part in `filters` that is set must
   * match. Parts line up with the column's `filterParts`.
   */
  | 'multi';

export interface FilterCondition {
  /** The comparison. `blank` and `notBlank` take no value; `and` / `or` take `conditions`. */
  op: FilterOperator;
  /** The value compared with, read as the column's type (number, date, text). */
  value?: unknown;
  /** The upper bound of `between`, inclusive like `value`. */
  value2?: unknown;
  /** The values an `in` filter keeps (the set filter's checked items). */
  values?: unknown[];
  /** Nested conditions for `and` / `or`. */
  conditions?: FilterCondition[];
  /**
   * The parts of a `multi` filter, one per entry of the column's `filterParts`, in order;
   * `null` for a part that does not filter.
   */
  filters?: Array<FilterCondition | null>;
}

/** One part of a combined column filter (`filter: 'multi'`). */
export type FilterPart = 'text' | 'number' | 'date' | 'values';

/** Filters keyed by column id. */
export type FilterModel = Record<string, FilterCondition>;

export interface SortItem {
  /** The id of the sorted column. */
  colId: string;
  /** Ascending or descending. */
  dir: 'asc' | 'desc';
}

/** One condition of an advanced filter: a column and a condition on its values. */
export type AdvancedFilterCondition = FilterCondition & {
  /** The column the condition tests. Conditions on unknown columns are left out. */
  colId: string;
};

/**
 * A filter across columns (`setAdvancedFilter`, the filter builder): conditions on any
 * columns, joined by `and` or `or`, with nested groups. Applied together with the column
 * filters and the quick filter: a row must pass all of them.
 *
 * An item with a `colId` is a condition; an item without one is a nested group.
 */
export interface AdvancedFilter {
  /** `and`: every item must match; `or`: at least one must. */
  op: 'and' | 'or';
  /** Conditions (items with a `colId`) and nested groups. */
  conditions: Array<AdvancedFilter | AdvancedFilterCondition>;
}
