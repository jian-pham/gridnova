import type { CellRange, RowNode } from '../types';
import type { GridCore } from '../core/GridCore';
import type { CellHit } from '../ui/BodyView';
import { openCellMenu, openFillHandleMenu, rowNumberMenu } from '../ui/cellMenu';
import type { RowEditAction } from '../editing/CellEditing';
import { openCellLink } from '../export/links';

/** Keys that move the focus or close an editor: after one, the hover tint is hidden. */
const HOVER_KEYS = new Set([
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Enter',
  'Tab',
  'Escape',
  'PageUp',
  'PageDown',
  'Home',
  'End',
]);

/** Clicks, double clicks and drag-selection in the body. */
export class MouseHandler<T> {
  private dragging = false;
  /** The range a fill-handle drag started from, while it lasts. */
  private fillSource: CellRange | null = null;
  /** The row a press on a cell selects when it is released, while range selection is on. */
  private pendingRow: { node: RowNode<T>; toggle: boolean } | null = null;

  constructor(private readonly g: GridCore<T>) {}

  attach(): void {
    const { g } = this;
    // the body, and the band of frozen rows (freeze panes), which holds the body's first rows
    for (const body of [g.frame.body.el, g.frame.frozen.el]) {
      g.listeners.on<MouseEvent>(body, 'mousedown', (e) => this.onMouseDown(e));
      g.listeners.on<MouseEvent>(body, 'click', (e) => this.onClick(e));
      g.listeners.on<MouseEvent>(body, 'dblclick', (e) => this.onDblClick(e));
      g.listeners.on<MouseEvent>(body, 'auxclick', (e) => this.onLinkClick(e));
      g.listeners.on<MouseEvent>(body, 'contextmenu', (e) => this.onContextMenu(e));
      g.listeners.on<MouseEvent>(body, 'mouseover', (e) => {
        if (!g.owns(e.target)) return g.body.setHover(-1);
        const row = (e.target as Element).closest?.<HTMLElement>('.gn-row');
        g.body.setHover(row?.dataset.r ? Number(row.dataset.r) : -1);
      });
      g.listeners.on(body, 'mouseleave', () => g.body.setHover(-1));
      // browsers send a mousemove with no movement when content scrolls under a still pointer
      g.listeners.on<MouseEvent>(body, 'mousemove', (e) => {
        if (e.movementX || e.movementY) g.body.pauseHover(false);
      });
    }
    // a key that moves the focus, in the grid or in an open editor, hides the hover tint
    g.listeners.on<KeyboardEvent>(g.root, 'keydown', (e) => {
      if (HOVER_KEYS.has(e.key)) g.body.pauseHover(true);
    });
    g.listeners.on<MouseEvent>(document, 'mousemove', (e) => this.onDragMove(e));
    g.listeners.on<MouseEvent>(document, 'mouseup', (e) => this.endDrag(e));
    g.listeners.on(
      g.frame.scroller,
      'scroll',
      () => {
        g.renderer.schedule();
        const s = g.frame.scroller;
        g.events.emit('scroll', { top: s.scrollTop, left: s.scrollLeft });
      },
      { passive: true },
    );
  }

  /** Ends a range or fill drag. */
  endDrag(e: MouseEvent): void {
    this.dragging = false;
    const pending = this.pendingRow;
    this.pendingRow = null;
    if (pending && !this.g.selection.isMulti) {
      this.g.select.selectNodes([pending.node], true, pending.toggle);
    } else if (pending && !pending.toggle) {
      // a plain press replaces the row selection; dragged into a range, it selects no row
      this.g.select.followFocus();
    }
    this.g.select.endCheckDrag();
    if (this.fillSource) this.endFill(e);
  }

  /** Until then, a native double click is a repeat of a double tap already handled. */
  ignoreDblClickUntil = 0;

  onMouseDown(e: MouseEvent): void {
    const { g } = this;
    if (e.button !== 0 || !g.owns(e.target)) return;
    const target = e.target as Element;
    if (g.editing.current && target.closest('.gn-editor')) return;
    if (target.closest('.gn-range-handle') && g.selection.range) {
      e.preventDefault();
      if (g.editing.current && !g.editing.stop()) return;
      g.grid.focus({ preventScroll: true });
      this.fillSource = { ...g.selection.range };
      this.dragging = true;
      return;
    }
    const hit = g.body.cellAt(e.target, e.clientY);
    if (!hit) return;
    if (target.closest('.gn-children-retry')) {
      e.preventDefault();
      const parent = g.display.rows[hit.rowIndex]?.parent;
      if (parent) g.treeLoader.load(parent);
      return;
    }
    const action = target.closest<HTMLElement>('.gn-row-action')?.dataset.rowAction;
    if (action) {
      e.preventDefault();
      g.editing.rowAction(action as RowEditAction, hit.rowIndex);
      return;
    }
    // full-row editing: the edited row stays open; another row saves it, or stays when invalid
    if (g.editing.keepRow(hit.rowIndex, hit.colIndex)) {
      e.preventDefault();
      return;
    }
    if (g.editing.current && !g.editing.stop()) return;
    const node = g.display.rows[hit.rowIndex];
    const col = g.columns.displayed[hit.colIndex];
    e.preventDefault();
    g.grid.focus({ preventScroll: true });

    if (target.closest('.gn-detail-toggle')) {
      g.select.setFocus({ rowIndex: hit.rowIndex, colIndex: hit.colIndex }, false);
      g.details.set(node);
      return;
    }
    if (target.closest('.gn-toggle') && !target.closest('.gn-toggle-leaf')) {
      g.view.toggleNode(node);
      return;
    }
    if (col.special === 'check') {
      g.select.setFocus({ rowIndex: hit.rowIndex, colIndex: hit.colIndex }, false);
      g.select.startCheckDrag(hit.rowIndex, e.shiftKey);
      return;
    }
    if (col.special === 'rownum' && g.opts.enableRangeSelection) {
      const anchor = e.shiftKey && g.selection.anchor ? g.selection.anchor.rowIndex : hit.rowIndex;
      g.select.selectRowRange(anchor, hit.rowIndex);
      return;
    }
    g.select.setFocus(
      { rowIndex: hit.rowIndex, colIndex: hit.colIndex },
      e.shiftKey && g.opts.enableRangeSelection,
    );
    this.dragging = g.opts.enableRangeSelection;
    if (g.opts.rowSelection !== 'none' && !g.opts.checkboxColumn && !node.group) {
      const toggle = e.ctrlKey || e.metaKey;
      // With range selection the press may become a drag over several cells: the row is
      // selected on release, and only if the range is still one cell, so a dragged range
      // does not carry the row of the cell it started on.
      if (this.dragging) this.pendingRow = { node, toggle };
      else g.select.selectNodes([node], true, toggle);
    }
  }

  /** Extends the range while dragging, and scrolls when the pointer leaves the body. */
  onDragMove(e: MouseEvent): void {
    const { g } = this;
    const checking = g.select.checkDragging;
    if (!this.dragging && !checking) return;
    const s = g.frame.scroller;
    const rect = s.getBoundingClientRect();
    const top = rect.top + g.frame.bodyTop;
    const bottom = rect.bottom - g.frame.bodyBottom - (s.offsetHeight - s.clientHeight);
    // Auto-scroll only while the pointer is outside the grid. Over a pinned pane the pointer
    // is still inside: the range just extends into the pinned columns, nothing scrolls.
    // right to left the grid is mirrored: its scrollbar is at the left, scrolling runs backwards
    const rtl = g.rtl;
    const left = rtl ? rect.right - s.clientWidth : rect.left;
    const right = left + s.clientWidth;
    const dir = rtl ? -1 : 1;
    if (e.clientY > bottom) s.scrollTop += Math.min(40, e.clientY - bottom);
    else if (e.clientY < top) s.scrollTop -= Math.min(40, top - e.clientY);
    if (checking) {
      // only the row matters: read it at the pointer's height, whatever column it is over
      const y = Math.max(top + 1, Math.min(bottom - 2, e.clientY));
      const x = Math.max(left + 1, Math.min(right - 2, e.clientX));
      const hit = g.body.cellAt(document.elementFromPoint?.(x, y) ?? null, y);
      if (hit) g.select.moveCheckDrag(hit.rowIndex);
      return;
    }
    if (e.clientX > right) s.scrollLeft += dir * Math.min(40, e.clientX - right);
    else if (e.clientX < left) s.scrollLeft -= dir * Math.min(40, left - e.clientX);

    const x = Math.max(left + 1, Math.min(right - 2, e.clientX));
    const y = Math.max(top + 1, Math.min(bottom - 2, e.clientY));
    const hit = g.body.cellAt(document.elementFromPoint?.(x, y) ?? null, y);
    if (hit && this.fillSource) return this.previewFill(hit);
    if (!hit || g.columns.displayed[hit.colIndex]?.special) return;
    const f = g.selection.focus;
    if (f && f.rowIndex === hit.rowIndex && f.colIndex === hit.colIndex) return;
    g.selection.set({ rowIndex: hit.rowIndex, colIndex: hit.colIndex }, true);
    g.select.afterChange(false);
    // a plain press replaces the row selection, and a range selects no row: drop it as soon
    // as the drag leaves the first cell, not on release, so the old row is not shown meanwhile
    if (this.pendingRow && !this.pendingRow.toggle && g.selection.isMulti) g.select.followFocus();
  }

  /**
   * Shows the cells a fill drag will write: the side the pointer has moved furthest past
   * (down, up, right or left), as wide or tall as the source range.
   */
  private previewFill(hit: CellHit): void {
    const s = this.fillSource!;
    const down = hit.rowIndex - s.endRow;
    const up = s.startRow - hit.rowIndex;
    const right = hit.colIndex - s.endCol;
    const left = s.startCol - hit.colIndex;
    const v = Math.max(down, up, 0);
    const h = Math.max(right, left, 0);
    let p: CellRange | null = null;
    if (v > 0 && v >= h) {
      p =
        down > 0
          ? { ...s, startRow: s.endRow + 1, endRow: hit.rowIndex }
          : { ...s, startRow: hit.rowIndex, endRow: s.startRow - 1 };
    } else if (h > 0) {
      p =
        right > 0
          ? { ...s, startCol: s.endCol + 1, endCol: hit.colIndex }
          : { ...s, startCol: hit.colIndex, endCol: s.startCol - 1 };
    }
    const prev = this.g.body.fillPreview;
    if (JSON.stringify(prev) === JSON.stringify(p)) return;
    this.g.body.fillPreview = p;
    this.g.renderer.paint();
  }

  /** Writes the fill and selects the source and the filled cells together. */
  private endFill(e: MouseEvent): void {
    const { g } = this;
    const source = this.fillSource!;
    const target = g.body.fillPreview;
    this.fillSource = null;
    g.body.fillPreview = null;
    if (!target) {
      g.renderer.paint();
      return;
    }
    if (!g.edits.fill(source, target, e.ctrlKey || e.metaKey)) {
      g.renderer.paint();
      return;
    }
    g.selection.range = {
      startRow: Math.min(source.startRow, target.startRow),
      endRow: Math.max(source.endRow, target.endRow),
      startCol: Math.min(source.startCol, target.startCol),
      endCol: Math.max(source.endCol, target.endCol),
    };
    g.select.afterChange(false);
  }

  private onClick(e: MouseEvent): void {
    const { g } = this;
    this.onLinkClick(e);
    const hit = g.body.cellAt(e.target, e.clientY);
    if (!hit) return;
    const node = g.display.rows[hit.rowIndex];
    const col = g.columns.displayed[hit.colIndex];
    if (!node || !col || !col.isData || node.group) return;
    // a click on a boolean checkbox toggles it right away
    const onBox = (e.target as Element).closest('.gn-bool');
    if (
      onBox &&
      col.type === 'boolean' &&
      !col.def.editor &&
      g.isEditable(node, col, hit.rowIndex)
    ) {
      g.edits.apply([{ node, col, value: !col.getValue(node.data) }], 'edit');
    }
    g.events.emit('cellClick', { ...g.cellParams(node, col, hit.rowIndex), event: e });
  }

  /**
   * A click on a link in a cell: a plain click only selects the cell (the browser does not
   * follow it); Ctrl or Cmd+click, or a middle click, opens it through `beforeLinkOpen`.
   */
  private onLinkClick(e: MouseEvent): void {
    const link = (e.target as Element).closest?.('a.gn-link');
    if (!link || !this.g.owns(link)) return;
    e.preventDefault();
    const open = e.type === 'auxclick' ? e.button === 1 : e.ctrlKey || e.metaKey;
    const hit = open ? this.g.body.cellAt(e.target, e.clientY) : null;
    if (hit) openCellLink(this.g, hit.rowIndex, hit.colIndex);
  }

  onContextMenu(e: MouseEvent): void {
    const { g } = this;
    if (openFillHandleMenu(g, e)) return;
    const hit = g.body.cellAt(e.target, e.clientY);
    if (!hit) return;
    const node = g.display.rows[hit.rowIndex];
    const col = g.columns.displayed[hit.colIndex];
    if (!node || !col) return;
    const range = g.selection.range;
    if (col.special === 'rownum' && g.opts.enableRangeSelection && rowNumberMenu(g)) {
      // a row number outside the selected rows selects its row, as a sheet does
      if (!range || hit.rowIndex < range.startRow || hit.rowIndex > range.endRow)
        g.select.selectRowRange(hit.rowIndex, hit.rowIndex);
    } else if (!g.selection.inRange(hit.rowIndex, hit.colIndex)) {
      // right click outside the range moves the focus there first
      g.select.setFocus({ rowIndex: hit.rowIndex, colIndex: hit.colIndex }, false);
    }
    openCellMenu(g, hit.rowIndex, hit.colIndex, e);
  }

  onDblClick(e: MouseEvent): void {
    const { g } = this;
    if (e.type === 'dblclick' && Date.now() < this.ignoreDblClickUntil) return;
    const hit = g.body.cellAt(e.target, e.clientY);
    if (!hit || g.editing.rowSession?.rowIndex === hit.rowIndex) return;
    const node = g.display.rows[hit.rowIndex];
    const col = g.columns.displayed[hit.colIndex];
    if (!node || !col) return;
    // pivot drill-down: a value cell, of a pivot row, a subtotal or the grand total row
    if (g.pivot.active && g.opts.pivotDrillDown && g.pivot.drillDown(node, col.colId)) return;
    const treeToggle =
      g.hierarchical &&
      !node.group &&
      col === g.treeColumn &&
      g.canOpen(node) &&
      !g.isEditable(node, col, hit.rowIndex);
    if (node.group || treeToggle) {
      g.view.toggleNode(node);
      return;
    }
    if (col.isData)
      g.events.emit('cellDoubleClick', { ...g.cellParams(node, col, hit.rowIndex), event: e });
    if (col.type !== 'boolean' && !g.editing.start(hit.rowIndex, hit.colIndex))
      g.protection.check(hit.rowIndex, hit.colIndex, 'edit');
  }
}
