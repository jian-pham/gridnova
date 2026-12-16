import type { GridOptions, RowData } from '../types';
import { Grid } from './Grid';

/**
 * Creates a grid inside `container`. The container needs a height.
 *
 * ```ts
 * import { createGrid } from 'gridnova';
 * import 'gridnova/style.css';
 *
 * const grid = createGrid(document.getElementById('grid')!, {
 *   columns: [{ field: 'name', header: 'Name' }, { field: 'age', type: 'number' }],
 *   rowData: [{ name: 'Ann', age: 31 }],
 * });
 * ```
 */
export function createGrid<T = RowData>(container: HTMLElement, options: GridOptions<T>): Grid<T> {
  return new Grid<T>(container, options);
}
