import type { GridOptions, RowData } from '../types';
import { Grid } from './Grid';

/**
 * Creates a grid inside `container` and returns its API ({@link Grid}). The container needs a
 * height: the grid fills it and scrolls inside it. Throws when an option needs a module the
 * grid does not have (the `gridnova` entry registers every module).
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
