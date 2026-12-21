import type { CellPosition, CellRange, RowNode } from '../types';
import type { GridCore } from '../core/GridCore';
import { normalizeRange } from '../model/Selection';

/** Focused cell, cell range and row selection. */
export class SelectionService<T> {
  /** Last focus and range told to listeners, to emit only on change. */
  private lastFocus = 'null';
  private lastRange = 'null';

  constructor(private readonly g: GridCore<T>) {}

  /**
   * Moves the focus (or with `extend` the end of the range). `sideways` is the direction of a
   * one-column keyboard step (arrows, Tab): it steps past a row span instead of onto it.
   */
  setFocus(pos: CellPosition, extend: boolean, sideways?: 1 | -1): void {
    const span = this.g.body.colSpanAt(pos.rowIndex, pos.colIndex);
    if (span && !extend && pos.colIndex !== span[0]) {
      // inside a spanning cell: moving right steps past it, anything else lands on it
      const prev = this.g.selection.focus;
      const right = !!prev && prev.rowIndex === pos.rowIndex && pos.colIndex > prev.colIndex;
      const after = span[1] + 1;
      pos = {
        rowIndex: pos.rowIndex,
        colIndex: right && after < this.g.columns.displayed.length ? after : span[0],
      };
    }
    if (!extend) pos = this.outOfRowSpan(pos, sideways);
    this.g.selection.set(pos, extend);
    this.afterChange();
  }

  /**
   * A position under a row span (`column.rowSpan`) lands on the span's first row: the span is
   * one cell. A sideways step along a row the span covers steps past it instead, so Tab and the
   * arrows keep to that row (and Tab cannot loop back to the span's row forever).
   */
  private outOfRowSpan(pos: CellPosition, dir?: 1 | -1): CellPosition {
    const { g } = this;
    const span = g.body.rowSpanAt(pos.rowIndex, pos.colIndex);
    if (!span || span[0] === pos.rowIndex) return pos;
    if (dir) {
      const cols = g.columns.displayed.length;
      for (let c = pos.colIndex + dir; c >= 0 && c < cols; c += dir) {
        if (!g.body.rowSpanCovered(pos.rowIndex, c)) {
          const wide = g.body.colSpanAt(pos.rowIndex, c);
          return { rowIndex: pos.rowIndex, colIndex: wide ? wide[0] : c };
        }
      }
      // nothing past it on this row: stay where the focus was
      return g.selection.focus ?? { rowIndex: span[0], colIndex: pos.colIndex };
    }
    return { rowIndex: span[0], colIndex: pos.colIndex };
  }

  /** Repaints after the focus or range changed and tells listeners. */
  afterChange(scroll = true): void {
    const { g } = this;
    const sel = g.selection;
    // a range that touches a merged cell takes all of it
    if (sel.range && sel.isMulti) sel.range = g.body.expandToMerges(sel.range);
    const f = sel.focus;
    // a cell took the focus: the header lets go of the keyboard
    g.headerKeys.focus = null;
    if (scroll && f) g.frame.ensureVisible(f.rowIndex, f.colIndex);
    g.body.render();
    g.renderer.paint();
    // only when they really changed (clicking the focused cell again changes nothing)
    const focus = JSON.stringify(g.selection.focus);
    const range = JSON.stringify(g.selection.range);
    if (focus !== this.lastFocus) {
      this.lastFocus = focus;
      g.events.emit('focusChanged', { position: g.selection.focus && { ...g.selection.focus } });
    }
    if (range !== this.lastRange) {
      this.lastRange = range;
      g.events.emit('rangeChanged', { range: g.selection.range && { ...g.selection.range } });
    }
  }

  /** Tab / Shift+Tab: next cell, wrapping to the next or previous row. */
  moveTab(back: boolean): void {
    const { g } = this;
    const f = g.selection.focus;
    if (!f) return;
    const cols = g.columns.displayed.length;
    const first = g.firstDataCol();
    let { rowIndex, colIndex } = f;
    colIndex += back ? -1 : 1;
    if (colIndex >= cols) {
      colIndex = first;
      rowIndex++;
    } else if (colIndex < first) {
      colIndex = cols - 1;
      rowIndex--;
    }
    if (rowIndex < 0 || rowIndex >= g.display.rows.length) return;
    this.setFocus({ rowIndex, colIndex }, false, back ? -1 : 1);
    this.followFocus();
  }

  /**
   * Without a checkbox column a click on a cell selects its row; a key that moves the focus
   * (arrows, Tab, Enter out of an editor) does the same, so the selected row is the one with
   * the focused cell and is not left behind on the row last clicked. A range of cells selects
   * no row: the tint would read as part of the range.
   */
  followFocus(): void {
    const { g } = this;
    if (g.opts.rowSelection === 'none' || g.opts.checkboxColumn) return;
    const f = g.selection.focus;
    const node = f && !g.selection.isMulti ? g.display.rows[f.rowIndex] : undefined;
    if (node?.group || node?.loading) return;
    const selected = this.selectedNodes();
    if (!node) {
      if (selected.length) this.deselectAll();
    } else if (selected.length !== 1 || selected[0] !== node) {
      this.selectNodes([node], true, false);
    }
  }

  /** Selects whole rows from `fromRow` to `toRow` (row-number column clicks). */
  selectRowRange(fromRow: number, toRow: number): void {
    const { g } = this;
    const first = g.firstDataCol();
    g.selection.setRange(
      { startRow: fromRow, endRow: toRow, startCol: first, endCol: g.columns.displayed.length - 1 },
      { rowIndex: toRow, colIndex: first },
    );
    g.selection.anchor = { rowIndex: fromRow, colIndex: first };
    this.afterChange();
  }

  selectAllCells(): void {
    const { g } = this;
    const rows = g.display.rows.length;
    const cols = g.columns.displayed.length;
    if (!rows || !cols) return;
    g.selection.setRange(
      { startRow: 0, endRow: rows - 1, startCol: g.firstDataCol(), endCol: cols - 1 },
      g.selection.focus ?? undefined,
    );
    this.afterChange();
  }

  getFocused(): (CellPosition & { colId: string; rowId: string }) | null {
    const { g } = this;
    const f = g.selection.focus;
    if (!f) return null;
    const node = g.display.rows[f.rowIndex];
    const col = g.columns.displayed[f.colIndex];
    return node && col ? { ...f, colId: col.colId, rowId: node.id } : null;
  }

  setFocused(rowIndex: number, col: string | number): void {
    const { g } = this;
    const ci =
      typeof col === 'number' ? col : g.columns.displayed.findIndex((c) => c.colId === col);
    if (ci < 0 || rowIndex < 0 || rowIndex >= g.display.rows.length) return;
    this.setFocus({ rowIndex, colIndex: ci }, false);
    g.grid.focus({ preventScroll: true });
  }

  getRange(): CellRange | null {
    const r = this.g.selection.range;
    return r ? { ...r } : null;
  }

  setRange(range: CellRange | null): void {
    if (!range) this.g.selection.clear();
    else this.g.selection.setRange(normalizeRange(range));
    this.afterChange();
  }

  // ------------------------------------------------------------ row selection

  /** Selects or deselects rows. `additive` keeps the current selection. */
  selectNodes(nodes: RowNode<T>[], value?: boolean, additive = true): void {
    const { g } = this;
    const mode = g.opts.rowSelection;
    nodes = nodes.filter((n) => !n.loading);
    if (mode === 'none' || !nodes.length) return;
    const target = value ?? !nodes.every((n) => n.selected);
    if (mode === 'single' || !additive) {
      for (const n of g.rows.allNodes()) if (!nodes.includes(n)) n.selected = false;
    }
    for (const n of mode === 'single' ? nodes.slice(0, 1) : nodes) n.selected = target;
    this.emitRows();
  }

  /** A drag down the checkbox column: where it started, what it sets, what rows had before. */
  private checkDrag: {
    from: number;
    to: number;
    value: boolean;
    before: Set<RowNode<T>>;
  } | null = null;
  /** Last row clicked in the checkbox column, for Shift+click. */
  private checkAnchor = -1;

  /**
   * A press on a row's checkbox: toggles the row (or with Shift, sets every row from the
   * last one clicked to this one like that one) and starts a drag that sets the rows it
   * passes over the same way. Group rows toggle all their rows and do not drag.
   */
  startCheckDrag(rowIndex: number, shift = false): void {
    const { g } = this;
    const node = g.display.rows[rowIndex];
    if (!node) return;
    if (node.group || g.opts.rowSelection !== 'multiple') {
      this.selectNodes(node.group ? node.group.leaves : [node], undefined, true);
      this.checkAnchor = rowIndex;
      return;
    }
    const before = new Set(this.selectedNodes());
    const anchor = shift ? g.display.rows[this.checkAnchor] : undefined;
    if (anchor && !anchor.group) {
      this.checkDrag = {
        from: this.checkAnchor,
        to: this.checkAnchor,
        value: !!anchor.selected,
        before,
      };
    } else {
      this.checkDrag = { from: rowIndex, to: rowIndex, value: !node.selected, before };
      this.checkAnchor = rowIndex;
    }
    this.checkDrag.to = -1; // forces the first paint
    this.moveCheckDrag(rowIndex);
    if (shift) this.checkDrag = null;
  }

  /** The drag reached `rowIndex`: rows between its start and there take its value. */
  moveCheckDrag(rowIndex: number): void {
    const d = this.checkDrag;
    if (!d || rowIndex === d.to) return;
    const rows = this.g.display.rows;
    const lo = Math.min(d.from, rowIndex);
    const hi = Math.max(d.from, rowIndex);
    const oldLo = d.to < 0 ? lo : Math.min(d.from, d.to);
    const oldHi = d.to < 0 ? hi : Math.max(d.from, d.to);
    d.to = rowIndex;
    for (let r = Math.min(lo, oldLo); r <= Math.max(hi, oldHi); r++) {
      const n = rows[r];
      if (!n || n.group || n.loading) continue;
      // rows the drag left again get back what they had
      n.selected = r >= lo && r <= hi ? d.value : d.before.has(n);
    }
    this.emitRows();
  }

  /** True while a drag down the checkbox column lasts. */
  get checkDragging(): boolean {
    return this.checkDrag !== null;
  }

  endCheckDrag(): void {
    this.checkDrag = null;
  }

  selectAll(): void {
    if (this.g.opts.rowSelection !== 'multiple') return;
    for (const n of this.g.display.leaves) n.selected = true;
    this.emitRows();
  }

  deselectAll(): void {
    for (const n of this.g.rows.allNodes()) n.selected = false;
    this.emitRows();
  }

  selectedNodes(): RowNode<T>[] {
    return this.g.rows.allNodes().filter((n) => n.selected);
  }

  private emitRows(): void {
    this.g.renderer.paint();
    this.g.events.emit('selectionChanged', { selected: this.selectedNodes().map((n) => n.data) });
  }
}
