import type { Type } from '@angular/core';
import type {
  CellParams,
  CellRendererResult,
  Column,
  ColumnDef,
  DetailParams,
  GridOptions,
  RowData,
} from 'gridnova';

const CELL = Symbol.for('gridnova-angular.cell');

/** An Angular component to show in a cell, a header or a detail panel. See `ngCell()`. */
export interface NgCell {
  readonly [CELL]: true;
  component: Type<unknown>;
  inputs: Record<string, unknown>;
}

/**
 * Shows an Angular component in a cell: return `ngCell(StatusBadgeComponent, { value: p.value })`
 * from a `renderer`, `headerRenderer` or `detailRenderer`. Inputs are set with `setInput`, and
 * the component gets its dependencies from where `<gn-grid>` sits in your app.
 */
export function ngCell(component: Type<unknown>, inputs: Record<string, unknown> = {}): NgCell {
  return { [CELL]: true, component, inputs };
}

export function isNgCell(value: unknown): value is NgCell {
  return typeof value === 'object' && value !== null && CELL in value;
}

/** A column whose renderers may also return `ngCell(Component, inputs)`. */
export type NgColumnDef<T = RowData> = Omit<
  ColumnDef<T>,
  'renderer' | 'headerRenderer' | 'children'
> & {
  renderer?: string | ((params: CellParams<T>) => CellRendererResult | NgCell);
  headerRenderer?: (column: Column<T>) => CellRendererResult | NgCell;
  children?: NgColumnDef<T>[];
};

/** The `options` input: every grid option but `columns` and `rowData`, which are inputs. */
export type NgGridOptions<T = RowData> = Partial<
  Omit<GridOptions<T>, 'columns' | 'rowData' | 'detailRenderer'>
> & {
  detailRenderer?: (params: DetailParams<T>) => CellRendererResult | NgCell;
};
