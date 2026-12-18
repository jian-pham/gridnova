import type {
  AdvancedFilter,
  AdvancedFilterCondition,
  DataSourceParams,
  FilterCondition,
  FilterPart,
} from '../types';
import {
  dayText,
  isBlank,
  toDate,
  toNumber,
  typeOfValue,
  type Fields,
  type ResolvedField,
} from './fields';
import type { FieldType, FilterLeaf, FilterNode } from './types';

const NONE: FilterNode = { or: [] };

/** Joins nodes with `and`: nothing gives null, one gives itself. */
export function allOf(nodes: Array<FilterNode | null | undefined>): FilterNode | null {
  const list = nodes.filter((n): n is FilterNode => !!n);
  return list.length > 1 ? { and: list } : (list[0] ?? null);
}

/** The parts a combined filter has when the column does not list them (as the grid does). */
function defaultParts(f: ResolvedField): FilterPart[] {
  if (f.filterParts?.length) return f.filterParts;
  const t = f.gridType;
  if (t === 'select' || t === 'boolean') return ['values'];
  return [t === 'number' || t === 'date' ? t : 'text', 'values'];
}

/** The first value of a condition, to type a field nothing else types. */
function sample(cond: FilterCondition): unknown {
  if (cond.value !== undefined) return cond.value;
  if (cond.values?.length) return cond.values.find((v) => !isBlank(v));
  for (const c of cond.conditions ?? []) {
    const v = sample(c);
    if (v !== undefined) return v;
  }
  for (const c of cond.filters ?? []) {
    const v = c && sample(c);
    if (v !== undefined) return v;
  }
  return undefined;
}

/** A value written for a field of `type`: numbers, `Date`s, days as text, booleans. */
export function coerce(value: unknown, type: FieldType): unknown {
  switch (type) {
    case 'number':
      return toNumber(value);
    case 'datetime':
      return toDate(value);
    case 'date': {
      const d = toDate(value);
      return d && dayText(d);
    }
    case 'boolean':
      if (typeof value === 'boolean') return value;
      if (value === 'true' || value === 1) return true;
      if (value === 'false' || value === 0) return false;
      return null;
    default:
      return value == null ? value : String(value);
  }
}

function leaf(
  f: ResolvedField,
  type: FieldType,
  op: FilterLeaf['op'],
  extra: Partial<FilterLeaf> = {},
): FilterLeaf {
  return { field: f.name, op, type, ...extra };
}

/** `in` with its blanks taken out into a `blank` test. */
function inNode(f: ResolvedField, type: FieldType, values: unknown[]): FilterNode {
  const blanks = values.some(isBlank);
  const kept: unknown[] = [];
  for (const v of values) {
    if (isBlank(v)) continue;
    const c = coerce(v, type);
    if (c != null) kept.push(c);
  }
  const parts: FilterNode[] = [];
  if (kept.length) parts.push(leaf(f, type, 'in', { values: kept }));
  if (blanks) parts.push(leaf(f, type, 'blank'));
  return parts.length === 1 ? parts[0] : { or: parts };
}

/** The start of a local day and of the next one. */
function dayRange(d: Date): [Date, Date] {
  const start = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const end = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
  return [start, end];
}

/**
 * One column condition as a tree. `kind` tests the column as another kind (a part of a
 * combined filter), as the grid's own filter does.
 */
export function conditionNode(
  f: ResolvedField,
  cond: FilterCondition,
  kind?: 'text' | 'number' | 'date',
): FilterNode | null {
  const base: FieldType = f.type ?? typeOfValue(sample(cond));
  switch (cond.op) {
    case 'and':
    case 'or': {
      const children = (cond.conditions ?? [])
        .map((c) => conditionNode(f, c, kind))
        .filter((n): n is FilterNode => !!n);
      return cond.op === 'and' ? { and: children } : { or: children };
    }
    case 'multi': {
      const parts = defaultParts(f);
      return allOf(
        (cond.filters ?? []).map((part, i) => {
          if (!part) return null;
          const k = parts[i];
          return conditionNode(f, part, k && k !== 'values' ? k : kind);
        }),
      );
    }
    case 'blank':
    case 'notBlank':
      return leaf(f, base, cond.op);
    case 'in':
      return inNode(f, base, cond.values ?? []);
  }
  let type = base;
  if (kind === 'number') type = 'number';
  else if (kind === 'date') type = base === 'date' || base === 'datetime' ? base : 'datetime';
  else if (kind === 'text') type = 'string';

  if (type === 'number' || type === 'date' || type === 'datetime')
    return compareNode(f, type, cond);
  if (type === 'boolean' && (cond.op === 'equals' || cond.op === 'notEquals')) {
    const v = coerce(cond.value, 'boolean');
    if (v == null) return NONE;
    return leaf(f, type, cond.op === 'equals' ? 'eq' : 'ne', { value: v });
  }
  // text: the shown text, ignoring case
  const asText = base !== 'string' ? { asText: true } : {};
  const value = String(cond.value ?? '');
  const op: FilterLeaf['op'] =
    cond.op === 'equals'
      ? 'eq'
      : cond.op === 'notEquals'
        ? 'ne'
        : cond.op === 'startsWith' || cond.op === 'endsWith' || cond.op === 'notContains'
          ? cond.op
          : 'contains';
  return leaf(f, 'string', op, { value, ignoreCase: true, ...asText });
}

/** A number or date condition: equals a day means within it, as in the grid. */
function compareNode(f: ResolvedField, type: FieldType, cond: FilterCondition): FilterNode {
  const v = coerce(cond.value, type);
  if (v == null) return NONE;
  const range = type === 'datetime' ? dayRange(v as Date) : null;
  switch (cond.op) {
    case 'gt':
      return leaf(f, type, 'gt', { value: v });
    case 'gte':
      return leaf(f, type, 'ge', { value: v });
    case 'lt':
      return leaf(f, type, 'lt', { value: v });
    case 'lte':
      return leaf(f, type, 'le', { value: v });
    case 'between': {
      const v2 = coerce(cond.value2, type);
      if (v2 == null) return NONE;
      return { and: [leaf(f, type, 'ge', { value: v }), leaf(f, type, 'le', { value: v2 })] };
    }
    case 'notEquals':
      // a blank cell is not equal to anything, as in the grid
      if (range)
        return {
          or: [
            leaf(f, type, 'lt', { value: range[0] }),
            leaf(f, type, 'ge', { value: range[1] }),
            leaf(f, type, 'blank'),
          ],
        };
      return leaf(f, type, 'ne', { value: v });
    default:
      // equals, and the text operators, which a number or date column reads as equals
      if (range)
        return {
          and: [leaf(f, type, 'ge', { value: range[0] }), leaf(f, type, 'lt', { value: range[1] })],
        };
      return leaf(f, type, 'eq', { value: v });
  }
}

function isCondition(
  item: AdvancedFilter | AdvancedFilterCondition,
): item is AdvancedFilterCondition {
  return typeof (item as AdvancedFilterCondition).colId === 'string';
}

/** The filter builder's tree. */
export function advancedNode(fields: Fields, filter: AdvancedFilter): FilterNode {
  const children = filter.conditions
    .map((item) =>
      isCondition(item) ? conditionNode(fields.get(item.colId), item) : advancedNode(fields, item),
    )
    .filter((n): n is FilterNode => !!n);
  return filter.op === 'or' ? { or: children } : { and: children };
}

/** What a request filters on, as one tree, and the quick filter when no fields take it. */
export interface RequestFilter {
  node: FilterNode | null;
  /** The quick filter, when `quickFilterFields` is not set. */
  search?: string;
}

/**
 * Everything a request filters on: the column filters, the filter builder, the quick filter
 * (over `quickFilterFields`), the keys of the open groups and the parent of a tree level.
 */
export function requestFilter(
  params: Pick<DataSourceParams, 'filter' | 'advancedFilter' | 'quickFilter'> &
    Partial<Pick<DataSourceParams, 'groupBy' | 'groupKeys' | 'parentId'>>,
  fields: Fields,
  options: { quickFilterFields?: string[]; parentField?: string } = {},
): RequestFilter {
  const nodes: Array<FilterNode | null> = [];
  for (const [colId, cond] of Object.entries(params.filter ?? {})) {
    if (cond) nodes.push(conditionNode(fields.get(colId), cond));
  }
  if (params.advancedFilter) nodes.push(advancedNode(fields, params.advancedFilter));
  let search: string | undefined;
  const q = params.quickFilter?.trim();
  if (q) {
    if (options.quickFilterFields?.length) {
      nodes.push({
        or: options.quickFilterFields.map((colId) => {
          const f = fields.get(colId);
          const asText = f.type && f.type !== 'string' ? { asText: true } : {};
          return leaf(f, 'string', 'contains', { value: q, ignoreCase: true, ...asText });
        }),
      });
    } else search = q;
  }
  (params.groupKeys ?? []).forEach((key, i) => {
    const colId = params.groupBy?.[i];
    if (!colId) return;
    const f = fields.get(colId);
    const type = f.type ?? typeOfValue(key);
    if (isBlank(key)) nodes.push(leaf(f, type, 'blank'));
    else {
      const v = coerce(key, type);
      nodes.push(v == null ? NONE : leaf(f, type, 'eq', { value: v }));
    }
  });
  if (options.parentField) {
    const f = fields.get(options.parentField);
    if (params.parentId == null) nodes.push(leaf(f, f.type ?? 'string', 'blank'));
    else {
      const type = f.type ?? 'string';
      nodes.push(leaf(f, type, 'eq', { value: coerce(params.parentId, type) }));
    }
  }
  return { node: allOf(nodes), search };
}
