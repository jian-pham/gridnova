/* eslint-disable @typescript-eslint/no-explicit-any */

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
  op: FilterOperator;
  value?: any;
  value2?: any;
  values?: any[];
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
  colId: string;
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
  op: 'and' | 'or';
  conditions: Array<AdvancedFilter | AdvancedFilterCondition>;
}
