import type { GridOptions } from '../types';

export const DEFAULT_OPTIONS = {
  rowHeight: 34,
  headerHeight: 38,
  rowBuffer: 6,
  editable: false,
  rowSelection: 'multiple' as const,
  filterRow: false,
  groupBy: [] as string[],
  groupDefaultExpanded: false as boolean | number,
  hideDeletedRows: false,
  undoLimit: 100,
  enableRangeSelection: true,
  enableClipboard: true,
  fitColumns: true,
};

/** Options with every default filled in. */
export type ResolvedOptions<T> = GridOptions<T> & {
  [K in keyof typeof DEFAULT_OPTIONS]-?: NonNullable<GridOptions<T>[K]>;
};

export function resolveOptions<T>(options: GridOptions<T>): ResolvedOptions<T> {
  return { ...DEFAULT_OPTIONS, ...options } as ResolvedOptions<T>;
}
