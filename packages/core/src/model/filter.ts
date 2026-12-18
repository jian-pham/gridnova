/* eslint-disable @typescript-eslint/no-explicit-any */
import type {
  AdvancedFilter,
  AdvancedFilterCondition,
  FilterCondition,
  FilterPart,
} from '../types';
import type { Column } from './ColumnModel';
import { compareValues, isBlank, toDate, toNumber } from '../utils/value';
import { plainValue } from '../utils/richText';

/** Key of a blank value (null, undefined, '', NaN) in `in` filters and the filter popup. */
export const BLANK_KEY = '\u0000blank';

/** Key a value is listed and matched under: `in` filters compare these keys. */
export function valueKey(v: unknown): string {
  return isBlank(v) ? BLANK_KEY : String(plainValue(v));
}

/** `in` conditions as key sets, built once per condition: a row test is then one lookup. */
const inSets = new WeakMap<FilterCondition, Set<string>>();
function inSet(cond: FilterCondition): Set<string> {
  let set = inSets.get(cond);
  if (!set) inSets.set(cond, (set = new Set((cond.values ?? []).map(valueKey))));
  return set;
}

/** True when the column filters with several combined filters (`filter: 'multi'`). */
export function isMultiFilter(col: Column<any>): boolean {
  return col.def.filter === 'multi';
}

/** The parts of a column's combined filter, in order (see `ColumnDef.filterParts`). */
export function filterPartsOf(col: Column<any>): FilterPart[] {
  const own = col.def.filterParts?.filter((p) =>
    (['text', 'number', 'date', 'values'] as string[]).includes(p),
  );
  if (own?.length) return own;
  const type = col.type;
  if (type === 'select' || type === 'boolean') return ['values'];
  return [type === 'number' || type === 'date' ? type : 'text', 'values'];
}

/** The parts of a column filter as a multi filter sees them: one entry per part. */
export function multiParts(col: Column<any>, cond: FilterCondition | null | undefined) {
  const parts = filterPartsOf(col);
  const out: Array<FilterCondition | null> = parts.map(() => null);
  if (!cond) return out;
  if (cond.op === 'multi') {
    parts.forEach((_, i) => (out[i] = cond.filters?.[i] ?? null));
    return out;
  }
  // a plain filter set by code: an `in` list goes to the values part, the rest to the first
  // condition part
  const values = parts.indexOf('values');
  const first = parts.findIndex((p) => p !== 'values');
  if (cond.op === 'in' && values >= 0) out[values] = cond;
  else if (first >= 0) out[first] = cond;
  else if (values >= 0) out[values] = cond;
  return out;
}

/** A multi filter with part `index` replaced; null when no part is left. */
export function withPart(
  col: Column<any>,
  cond: FilterCondition | null | undefined,
  index: number,
  part: FilterCondition | null,
): FilterCondition | null {
  const filters = multiParts(col, cond);
  if (index >= 0 && index < filters.length) filters[index] = part;
  return filters.some(Boolean) ? { op: 'multi', filters } : null;
}

/** Tests one value against a condition. Text matching ignores case. */
export function matches(
  col: Column<any>,
  value: any,
  cond: FilterCondition,
  /** Shown text of the value, or a function giving it: only text tests read it. */
  text: string | (() => string),
  /** Tests the value as this kind instead of the column's type (a part of a multi filter). */
  as?: 'text' | 'number' | 'date',
): boolean {
  const type = as ?? col.type;
  switch (cond.op) {
    case 'and':
      return (cond.conditions ?? []).every((c) => matches(col, value, c, text, as));
    case 'or':
      return (cond.conditions ?? []).some((c) => matches(col, value, c, text, as));
    case 'multi': {
      const parts = filterPartsOf(col);
      return (cond.filters ?? []).every((part, i) => {
        if (!part) return true;
        const kind = parts[i];
        return matches(col, value, part, text, kind && kind !== 'values' ? kind : as);
      });
    }
    case 'blank':
      return isBlank(value);
    case 'notBlank':
      return !isBlank(value);
    case 'in':
      return inSet(cond).has(valueKey(value));
  }
  if (type === 'number' || type === 'date') {
    if (isBlank(value)) return cond.op === 'notEquals';
    const a = type === 'number' ? toNumber(value) : toDate(value)?.getTime();
    const conv = (v: any) => (type === 'number' ? toNumber(v) : toDate(v)?.getTime());
    const b = conv(cond.value);
    if (a == null || b == null) return false;
    switch (cond.op) {
      case 'equals':
      case 'contains':
        return type === 'date' ? sameDay(a, b) : a === b;
      case 'notEquals':
        return type === 'date' ? !sameDay(a, b) : a !== b;
      case 'gt':
        return a > b;
      case 'gte':
        return a >= b;
      case 'lt':
        return a < b;
      case 'lte':
        return a <= b;
      case 'between': {
        const c = conv(cond.value2);
        return c != null && a >= b && a <= c;
      }
      default:
        return compareValues(a, b, 'number') === 0;
    }
  }
  const hay = (typeof text === 'function' ? text() : text).toLowerCase();
  const needle = String(cond.value ?? '').toLowerCase();
  switch (cond.op) {
    case 'contains':
      return hay.includes(needle);
    case 'notContains':
      return !hay.includes(needle);
    case 'equals':
      return hay === needle;
    case 'notEquals':
      return hay !== needle;
    case 'startsWith':
      return hay.startsWith(needle);
    case 'endsWith':
      return hay.endsWith(needle);
    default:
      return hay.includes(needle);
  }
}

function sameDay(a: number, b: number): boolean {
  const x = new Date(a);
  const y = new Date(b);
  return (
    x.getFullYear() === y.getFullYear() &&
    x.getMonth() === y.getMonth() &&
    x.getDate() === y.getDate()
  );
}

/**
 * Reads the text typed in a filter row cell.
 * Numbers and dates accept `>10`, `<=5`, `!=3`, `=7`, `10..20`; text accepts `=exact`, `!text`, `^start`, `end$`.
 * Terms combine with `&` (and) and `|` (or), `&` binding first: `>10 & <50`, `<0 | >100`.
 * In text columns the joiners need a space on each side, so `R&D` is still searched as typed.
 */
export function parseFilterText(
  text: string,
  col: Column<any>,
  /** Reads the text for this kind instead of the column's type. */
  as?: 'text' | 'number' | 'date',
): FilterCondition | null {
  const type = as ?? col.type;
  const numeric = type === 'number' || type === 'date';
  const or = numeric ? /\|/ : /\s\|\s/;
  const and = numeric ? /&/ : /\s&\s/;
  const join = (op: 'and' | 'or', parts: Array<FilterCondition | null>): FilterCondition | null => {
    const conditions = parts.filter((c): c is FilterCondition => !!c);
    return conditions.length > 1 ? { op, conditions } : (conditions[0] ?? null);
  };
  return join(
    'or',
    text.split(or).map((any) =>
      join(
        'and',
        any.split(and).map((t) => parseTerm(t, numeric)),
      ),
    ),
  );
}

function parseTerm(text: string, numeric: boolean): FilterCondition | null {
  const s = text.trim();
  if (!s) return null;
  if (s === '(blank)') return { op: 'blank' };
  if (s === '(not blank)') return { op: 'notBlank' };
  if (numeric) {
    const range = /^(.+?)\.\.(.+)$/.exec(s);
    if (range) return { op: 'between', value: range[1].trim(), value2: range[2].trim() };
    const m = /^(>=|<=|!=|<>|>|<|=)\s*(.*)$/.exec(s);
    if (m) {
      const ops: Record<string, FilterCondition['op']> = {
        '>=': 'gte',
        '<=': 'lte',
        '!=': 'notEquals',
        '<>': 'notEquals',
        '>': 'gt',
        '<': 'lt',
        '=': 'equals',
      };
      return { op: ops[m[1]], value: m[2] };
    }
    return { op: 'equals', value: s };
  }
  if (s.startsWith('=')) return { op: 'equals', value: s.slice(1) };
  if (s.startsWith('!')) return { op: 'notContains', value: s.slice(1) };
  if (s.startsWith('^')) return { op: 'startsWith', value: s.slice(1) };
  if (s.endsWith('$') && s.length > 1) return { op: 'endsWith', value: s.slice(0, -1) };
  return { op: 'contains', value: s };
}

/** True for a condition of an advanced filter, false for a nested group. */
export function isAdvancedCondition(
  item: AdvancedFilter | AdvancedFilterCondition,
): item is AdvancedFilterCondition {
  return typeof (item as AdvancedFilterCondition).colId === 'string';
}

/**
 * A copy of an advanced filter without what cannot filter: empty groups, and conditions
 * `keep` rejects (e.g. on unknown columns). Null when nothing is left. Groups of one item
 * stay as they are, so the builder shows them as the user made them.
 */
export function pruneAdvanced(
  filter: AdvancedFilter | null | undefined,
  keep: (cond: AdvancedFilterCondition) => boolean = () => true,
): AdvancedFilter | null {
  if (!filter || !Array.isArray(filter.conditions)) return null;
  const conditions: AdvancedFilter['conditions'] = [];
  for (const item of filter.conditions) {
    if (!item) continue;
    if (isAdvancedCondition(item)) {
      if (item.op && keep(item)) conditions.push(item);
    } else {
      const sub = pruneAdvanced(item, keep);
      if (sub) conditions.push(sub);
    }
  }
  return conditions.length ? { op: filter.op === 'or' ? 'or' : 'and', conditions } : null;
}

/** Walks an advanced filter (pruned: no empty groups) with a test for each condition. */
export function matchesAdvanced(
  filter: AdvancedFilter,
  test: (cond: AdvancedFilterCondition) => boolean,
): boolean {
  const one = (item: AdvancedFilter | AdvancedFilterCondition) =>
    isAdvancedCondition(item) ? test(item) : matchesAdvanced(item, test);
  return filter.op === 'or' ? filter.conditions.some(one) : filter.conditions.every(one);
}
