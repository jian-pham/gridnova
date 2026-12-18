import type { RowNode } from '../types';
import type { GridCore } from '../core/GridCore';
import { PANES, type PaneSet } from './Frame';
import { createCell } from './CellView';
import { clear, el } from './elements';

export type PinnedSide = 'top' | 'bottom';

/**
 * Rows pinned above or below the scrolling rows (`pinnedTopRowData`, `pinnedBottomRowData`):
 * they stay in view, are not sorted, filtered, paged, selected or edited, and draw with the
 * columns' renderers and formats.
 */
export class PinnedRows<T> {
  private nodes: Record<PinnedSide, RowNode<T>[]> = { top: [], bottom: [] };

  constructor(private readonly g: GridCore<T>) {}

  /** Replaces the rows of one side. */
  set(side: PinnedSide, rows: T[] | undefined): void {
    this.nodes[side] = (rows ?? []).map((data, i) => ({
      id: `__pinned_${side}_${i}`,
      data,
      state: 'normal',
      level: 0,
      expanded: false,
      selected: false,
      pinned: side,
    }));
  }

  rows(side: PinnedSide): RowNode<T>[] {
    return this.nodes[side];
  }

  count(side: PinnedSide): number {
    return this.nodes[side].length;
  }

  height(side: PinnedSide): number {
    return this.nodes[side].length * this.g.rowHeight;
  }

  render(): void {
    this.renderSide('top', this.g.frame.pinnedTop);
    this.renderSide('bottom', this.g.frame.pinnedBottom);
  }

  private renderSide(side: PinnedSide, set: PaneSet): void {
    const { g } = this;
    const nodes = this.nodes[side];
    const rh = g.rowHeight;
    // after the header row and, at the bottom, after the scrolling rows
    const head = g.frame.headerRows + 1;
    const first = side === 'top' ? head : head + this.count('top') + g.pipeline.rows.length;
    let offset = 0;
    for (const p of PANES) {
      const pane = set[p];
      const cols = g.columns.panes[p];
      g.mounts.disposeWithin(pane);
      clear(pane);
      pane.style.height = `${nodes.length * rh}px`;
      if (!cols.length) continue;
      nodes.forEach((node, i) => {
        const row = el('div', `gn-row gn-row-pinned gn-row-pinned-${side}`, pane);
        row.style.transform = `translateY(${i * rh}px)`;
        row.style.height = `${rh}px`;
        row.style.width = `${g.columns.widths[p]}px`;
        row.dataset.rowId = String(node.id);
        row.setAttribute('role', 'row');
        row.setAttribute('aria-rowindex', String(first + i));
        const extra = g.opts.rowClass?.(node);
        if (extra) row.className += ` ${extra}`;
        cols.forEach((col, ci) => {
          const index = offset + ci;
          // checkboxes, row numbers and status belong to the scrolling rows
          const cell = col.special
            ? el('div', `gn-cell gn-cell-${col.special}`)
            : createCell(g, node, col, -1, index);
          if (col.special) {
            cell.dataset.colId = col.colId;
            cell.style.left = `${col.left}px`;
            cell.style.width = `${col.width}px`;
            cell.setAttribute('role', 'gridcell');
            cell.setAttribute('aria-colindex', String(index + 1));
          }
          row.appendChild(cell);
        });
      });
      offset += cols.length;
    }
  }
}
