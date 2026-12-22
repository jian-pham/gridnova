// Small pieces of grouping: bucket keys, what custom aggregates are told, the grand total row.
import type { AggregateContext, RowNode } from '../../types';
import type { Column } from '../ColumnModel';
import { isBlank } from '../../utils/value';

/** The bucket key of a group value, as `group` buckets rows. */
export function bucketKey(key: unknown): string {
  return isBlank(key) ? '\u0000' : typeof key === 'string' ? key : String(key);
}

/** What a custom aggregate is told about the grand total: no group. */
export const grandContext = (): AggregateContext => ({ groupColIds: [], groupKeys: [] });

/** What a custom aggregate is told about a group at `depth`: its columns and their values. */
export function groupContext<T>(
  groupCols: Column<T>[],
  depth: number,
  nodes: RowNode<T>[],
): AggregateContext {
  const cols = groupCols.slice(0, depth + 1);
  const first = nodes[0]?.data;
  return {
    groupColIds: cols.map((c) => c.colId),
    groupKeys: cols.map((c) => (first === undefined ? undefined : c.read(first))),
  };
}

/**
 * The row with the totals of every row (`grandTotalRow`). Its `group.aggregates` is the
 * `totals` object itself, so updating the footer totals updates it too.
 */
export function grandTotalNode<T>(
  reuse: RowNode<T> | undefined,
  leaves: RowNode<T>[],
  totals: Record<string, unknown>,
  totalLabel?: (groupLabel: string | null) => string,
): RowNode<T> {
  const node: RowNode<T> = reuse ?? {
    id: '__grandTotal',
    data: {} as T,
    state: 'normal',
    level: 0,
    expanded: false,
    selected: false,
  };
  node.total = 'grand';
  node.group = {
    field: '',
    colId: '',
    key: null,
    label: totalLabel?.(null) ?? 'Total',
    leafCount: leaves.length,
    leaves,
    aggregates: totals,
  };
  return node;
}
