import type { Component } from 'svelte';
import type {
  CellParams,
  CellRendererResult,
  ChartHandle,
  ChartOptions,
  Column,
  ColumnDef,
  DetailParams,
  Grid,
  GridEvents,
  GridIconName,
  GridOptions,
  RowData,
} from 'gridnova';
import type { SvelteIconSpec } from './icons';

const CELL = Symbol.for('gridnova-svelte.cell');

/** A Svelte component to show in a cell, a header or a detail panel. See `cell()`. */
export interface SvelteCell {
  readonly [CELL]: true;
  component: Component<Record<string, unknown>>;
  props: Record<string, unknown>;
}

/**
 * Shows a Svelte component in a cell: return `cell(StatusBadge, { value: p.value })` from a
 * `renderer`, `headerRenderer` or `detailRenderer`. The component is mounted with the
 * contexts of `<GridNova>`'s parents (`setContext` above it works inside).
 */
export function cell<P extends Record<string, unknown>>(
  component: Component<P>,
  props: NoInfer<P> = {} as P,
): SvelteCell {
  return { [CELL]: true, component: component as Component<Record<string, unknown>>, props };
}

export function isCell(value: unknown): value is SvelteCell {
  return typeof value === 'object' && value !== null && CELL in value;
}

/** `onCellValueChanged`, `onSaveEnd`, … one prop per grid event. */
export type GridEventProps<T> = {
  [K in keyof GridEvents<T> as `on${Capitalize<K & string>}`]?: (event: GridEvents<T>[K]) => void;
};

/** A column whose renderers may also return `cell(Component, props)`. */
export type SvelteColumnDef<T = RowData> = Omit<
  ColumnDef<T>,
  'renderer' | 'headerRenderer' | 'children'
> & {
  renderer?: string | ((params: CellParams<T>) => CellRendererResult | SvelteCell);
  headerRenderer?: (column: Column<T>) => CellRendererResult | SvelteCell;
  children?: SvelteColumnDef<T>[];
};

export type GridNovaProps<T = RowData> = Omit<
  GridOptions<T>,
  'columns' | 'detailRenderer' | 'icons'
> &
  GridEventProps<T> & {
    columns: SvelteColumnDef<T>[];
    /** The grid's icons: strings, elements, Svelte components or `cell(Icon, props)`. */
    icons?: Partial<Record<GridIconName, SvelteIconSpec>>;
    detailRenderer?: (params: DetailParams<T>) => CellRendererResult | SvelteCell;
    /** The grid API, once mounted: `<GridNova bind:api />`. */
    api?: Grid<T> | null;
    class?: string;
    style?: string;
  };

export type GridNovaChartProps<R = Record<string, unknown>> = ChartOptions<R> & {
  /** The chart's handle, once mounted: `<GridNovaChart bind:chart />`. */
  chart?: ChartHandle<R> | null;
  class?: string;
  style?: string;
};
