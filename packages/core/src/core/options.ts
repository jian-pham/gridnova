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
  autoSizeFill: true,
};

/** Options with every default filled in. */
export type ResolvedOptions<T> = GridOptions<T> & {
  [K in keyof typeof DEFAULT_OPTIONS]-?: NonNullable<GridOptions<T>[K]>;
};

/** A fresh copy of an option's default (arrays copied, so grids never share one). */
function defaultOf(key: keyof typeof DEFAULT_OPTIONS): unknown {
  const value = DEFAULT_OPTIONS[key];
  return Array.isArray(value) ? [...value] : value;
}

/**
 * Lays `options` over `target`. An option given as `undefined` means "not set": one that has a
 * default goes back to it, instead of the undefined replacing the default (`{ fitColumns:
 * undefined }` keeps fitting the columns, and `groupBy: undefined` stays an array).
 */
export function assignOptions<T>(
  target: ResolvedOptions<T>,
  options: Partial<GridOptions<T>>,
): void {
  const out = target as unknown as Record<string, unknown>;
  for (const [key, value] of Object.entries(options)) {
    out[key] =
      value === undefined && key in DEFAULT_OPTIONS
        ? defaultOf(key as keyof typeof DEFAULT_OPTIONS)
        : value;
  }
}

export function resolveOptions<T>(options: GridOptions<T>): ResolvedOptions<T> {
  const out = {} as ResolvedOptions<T>;
  for (const key of Object.keys(DEFAULT_OPTIONS) as Array<keyof typeof DEFAULT_OPTIONS>)
    (out as unknown as Record<string, unknown>)[key] = defaultOf(key);
  assignOptions(out, options);
  return out;
}
