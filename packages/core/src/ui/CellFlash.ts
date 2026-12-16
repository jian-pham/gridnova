import type { RowNode } from '../types';
import type { GridCore } from '../core/GridCore';
import type { Column } from '../model/ColumnModel';
import { toNumber } from '../utils/value';

export type FlashKind = 'up' | 'down' | 'change';

interface Mark {
  kind: FlashKind;
  at: number;
}

/**
 * Cells that light up for a moment after their value changed (`flashChanges`, column
 * `flash`, or `grid.flashCells`): green when a number went up, red when it went down, the
 * accent color otherwise. A cell drawn again while it flashes (scrolling, a redraw)
 * continues where it was.
 */
export class CellFlash<T> {
  private marks = new Map<RowNode<T>, Map<string, Mark>>();
  private sweep: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly g: GridCore<T>) {
    g.events.on('cellValuesChanged', ({ changes }) => {
      for (const c of changes) {
        const col = g.dataColumn(c.colId);
        if (!col || !(col.def.flash ?? g.opts.flashChanges)) continue;
        this.mark(c.node as RowNode<T>, c.colId, kindOf(c.oldValue, c.newValue));
      }
    });
  }

  get duration(): number {
    return Math.max(0, this.g.opts.flashDuration ?? 1000);
  }

  /** Flashes one cell now (and when it is drawn again while the flash lasts). */
  mark(node: RowNode<T>, colId: string, kind: FlashKind = 'change'): void {
    if (!this.duration) return;
    let cols = this.marks.get(node);
    if (!cols) this.marks.set(node, (cols = new Map()));
    cols.set(colId, { kind, at: now() });
    const ci = this.g.columns.displayed.findIndex((c) => c.colId === colId);
    const cell = ci >= 0 ? this.g.body.renderedCell(node, ci) : undefined;
    if (cell) {
      // start the animation again on a cell that is already flashing
      cell.classList.remove('gn-cell-flash', 'gn-flash-up', 'gn-flash-down', 'gn-flash-change');
      void cell.offsetWidth;
      this.decorateEl(cell, node, colId);
    }
    this.scheduleSweep();
  }

  /** Adds the flash classes to a cell being drawn, if its flash is still running. */
  decorate(node: RowNode<T>, col: Column<T>, classes: string[], cell: HTMLElement): void {
    if (!this.marks.size) return;
    const m = this.marks.get(node)?.get(col.colId);
    if (!m) return;
    const elapsed = now() - m.at;
    if (elapsed >= this.duration) return;
    classes.push('gn-cell-flash', `gn-flash-${m.kind}`);
    cell.style.setProperty('--gn-flash-delay', `${-Math.round(elapsed)}ms`);
    cell.style.setProperty('--gn-flash-duration', `${this.duration}ms`);
  }

  private decorateEl(cell: HTMLElement, node: RowNode<T>, colId: string): void {
    const col = this.g.columns.get(colId);
    if (!col) return;
    const classes: string[] = [];
    this.decorate(node, col, classes, cell);
    cell.classList.add(...classes);
  }

  /** Drops finished flashes, so the map does not keep rows alive. */
  private scheduleSweep(): void {
    if (this.sweep) return;
    this.sweep = setTimeout(() => {
      this.sweep = null;
      const limit = now() - this.duration;
      for (const [node, cols] of this.marks) {
        for (const [id, m] of cols) if (m.at <= limit) cols.delete(id);
        if (!cols.size) this.marks.delete(node);
      }
      if (this.marks.size) this.scheduleSweep();
    }, this.duration + 50);
  }

  destroy(): void {
    if (this.sweep) clearTimeout(this.sweep);
    this.marks.clear();
  }
}

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export function kindOf(before: unknown, after: unknown): FlashKind {
  const a = typeof before === 'number' ? before : toNumber(before);
  const b = typeof after === 'number' ? after : toNumber(after);
  if (a === null || b === null || a === b) return 'change';
  return b > a ? 'up' : 'down';
}
