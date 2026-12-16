import type { RowData } from '../types';
import type { Grid } from '../api/Grid';

/**
 * A plugin gets the grid API once, when the grid is created (or when passed to `grid.use`).
 * Return a function to clean up on destroy.
 *
 * ```ts
 * const highlightNegatives: GridPlugin = {
 *   name: 'highlight-negatives',
 *   init(grid) {
 *     grid.addHook('cell', (cell, p) => {
 *       if (typeof p.value === 'number' && p.value < 0) cell.classList.add('is-negative');
 *     });
 *   },
 * };
 * ```
 */
export interface GridPlugin<T = RowData> {
  name: string;
  init(grid: Grid<T>): void | (() => void);
}
