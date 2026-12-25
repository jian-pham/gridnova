// Cells that a module draws (`contributes.exportCells`) in exports: they have no value of their
// own, so a file gets a text for each row and, where it can draw (Excel, PDF, print), a bar.
import type { GridCore } from '../core/GridCore';
import type { Column } from '../model/ColumnModel';
import type { RowNode } from '../types';

/** Where a row's bar lies in its cell, as shares of the cell's width (0 to 1). */
export interface DrawnBar {
  from: number;
  to: number;
  /** The bar's colour, when it is a safe CSS colour; else the default. */
  color: string | null;
  milestone: boolean;
  /** A tree parent's bar, from its children's dates. */
  summary: boolean;
}

/** A drawn cell in an export: its text for people, and its bar (none out of range). */
export interface DrawnCell {
  text: string;
  bar: DrawnBar | null;
}

/** The colour exports draw a bar in when the column sets none: the theme's accent. */
export const BAR_COLOR = '#4f46e5';

/**
 * The columns among `cols` that a module writes to files, each with a function from a row to
 * its cell. The module gets the rows exported, so an axis can run over them.
 */
export function drawnCells<T>(
  g: GridCore<T>,
  cols: readonly Column<T>[],
  rows: readonly RowNode<T>[],
): Map<Column<T>, (node: RowNode<T>) => DrawnCell> {
  const out = new Map<Column<T>, (node: RowNode<T>) => DrawnCell>();
  for (const c of cols) {
    const name = c.def.renderer;
    const cellOf = typeof name === 'string' && g.namedExportCells.get(name)?.(g, c, rows);
    if (cellOf) out.set(c, cellOf);
  }
  return out;
}
