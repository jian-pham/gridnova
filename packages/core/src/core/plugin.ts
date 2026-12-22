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
  /** A name for the plugin, for your own logs and debugging; the grid does not read it. */
  name: string;
  /**
   * Called once with the grid API: at creation for the `plugins` option (before the first
   * render), or at `grid.use`. A function returned runs when the grid is destroyed.
   */
  init(grid: Grid<T>): void | (() => void);
}
