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
  | 'or';

export interface FilterCondition {
  op: FilterOperator;
  value?: any;
  value2?: any;
  values?: any[];
  /** Nested conditions for `and` / `or`. */
  conditions?: FilterCondition[];
}

/** Filters keyed by column id. */
export type FilterModel = Record<string, FilterCondition>;

export interface SortItem {
  colId: string;
  dir: 'asc' | 'desc';
}
