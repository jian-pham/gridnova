// The filter operators each kind of column offers: shared by the filter menu, the filter
// builder and the header's filter row.
import type { FilterOperator } from '../types';
import type { Column } from '../model/ColumnModel';
import type { LocaleText } from '../core/locale';

/** An operator offered for a condition: its label, and how many values it needs. */
export type OpOption = { op: FilterOperator; text: keyof LocaleText; needs: 0 | 1 | 2 };

export const TEXT_OPS: OpOption[] = [
  { op: 'contains', text: 'opContains', needs: 1 },
  { op: 'notContains', text: 'opNotContains', needs: 1 },
  { op: 'equals', text: 'opEquals', needs: 1 },
  { op: 'notEquals', text: 'opNotEquals', needs: 1 },
  { op: 'startsWith', text: 'opStartsWith', needs: 1 },
  { op: 'endsWith', text: 'opEndsWith', needs: 1 },
  { op: 'blank', text: 'opBlank', needs: 0 },
  { op: 'notBlank', text: 'opNotBlank', needs: 0 },
];
export const NUMBER_OPS: OpOption[] = [
  { op: 'equals', text: 'opEquals', needs: 1 },
  { op: 'notEquals', text: 'opNotEquals', needs: 1 },
  { op: 'gt', text: 'opGt', needs: 1 },
  { op: 'gte', text: 'opGte', needs: 1 },
  { op: 'lt', text: 'opLt', needs: 1 },
  { op: 'lte', text: 'opLte', needs: 1 },
  { op: 'between', text: 'opBetween', needs: 2 },
  { op: 'blank', text: 'opBlank', needs: 0 },
  { op: 'notBlank', text: 'opNotBlank', needs: 0 },
];
export const DATE_OPS: OpOption[] = [
  { op: 'equals', text: 'opEquals', needs: 1 },
  { op: 'notEquals', text: 'opNotEquals', needs: 1 },
  { op: 'gt', text: 'opAfter', needs: 1 },
  { op: 'lt', text: 'opBefore', needs: 1 },
  { op: 'between', text: 'opBetween', needs: 2 },
  { op: 'blank', text: 'opBlank', needs: 0 },
  { op: 'notBlank', text: 'opNotBlank', needs: 0 },
];

/** How a column is filtered: its `filter` kind, else one from its type. */
export function filterKind<T>(col: Column<T>): 'text' | 'number' | 'date' | 'select' {
  const own = col.def.filter;
  if (own && own !== 'multi') return own;
  return col.type === 'select' || col.type === 'boolean' ? 'select' : col.type;
}

/** The condition operators for a filter kind (`select` columns test their shown text). */
export function opsFor(kind: string): OpOption[] {
  return kind === 'number' ? NUMBER_OPS : kind === 'date' ? DATE_OPS : TEXT_OPS;
}
