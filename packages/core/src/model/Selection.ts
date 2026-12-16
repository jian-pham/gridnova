import type { CellPosition, CellRange } from '../types';

/** Focused cell and the selected cell range, in display coordinates. */
export class Selection {
  focus: CellPosition | null = null;
  /** Anchor of the range: where the drag or shift-selection started. */
  anchor: CellPosition | null = null;
  range: CellRange | null = null;

  set(pos: CellPosition, extend = false): void {
    if (extend && this.anchor) {
      this.focus = pos;
      this.range = normalize(this.anchor, pos);
    } else {
      this.focus = pos;
      this.anchor = pos;
      this.range = normalize(pos, pos);
    }
  }

  setRange(range: CellRange, focus?: CellPosition): void {
    this.range = normalizeRange(range);
    this.anchor = { rowIndex: range.startRow, colIndex: range.startCol };
    this.focus = focus ?? this.anchor;
  }

  clear(): void {
    this.focus = null;
    this.anchor = null;
    this.range = null;
  }

  /** Keeps positions inside the grid after rows or columns go away. */
  clamp(rowCount: number, colCount: number): void {
    if (!rowCount || !colCount) {
      this.clear();
      return;
    }
    const c = (p: CellPosition | null) =>
      p && {
        rowIndex: Math.min(p.rowIndex, rowCount - 1),
        colIndex: Math.min(p.colIndex, colCount - 1),
      };
    this.focus = c(this.focus);
    this.anchor = c(this.anchor);
    if (this.range) {
      this.range = normalizeRange({
        startRow: Math.min(this.range.startRow, rowCount - 1),
        endRow: Math.min(this.range.endRow, rowCount - 1),
        startCol: Math.min(this.range.startCol, colCount - 1),
        endCol: Math.min(this.range.endCol, colCount - 1),
      });
    }
  }

  inRange(rowIndex: number, colIndex: number): boolean {
    const r = this.range;
    return (
      !!r &&
      rowIndex >= r.startRow &&
      rowIndex <= r.endRow &&
      colIndex >= r.startCol &&
      colIndex <= r.endCol
    );
  }

  /** True when more than one cell is selected. */
  get isMulti(): boolean {
    const r = this.range;
    return !!r && (r.startRow !== r.endRow || r.startCol !== r.endCol);
  }
}

export function normalize(a: CellPosition, b: CellPosition): CellRange {
  return {
    startRow: Math.min(a.rowIndex, b.rowIndex),
    endRow: Math.max(a.rowIndex, b.rowIndex),
    startCol: Math.min(a.colIndex, b.colIndex),
    endCol: Math.max(a.colIndex, b.colIndex),
  };
}

export function normalizeRange(r: CellRange): CellRange {
  return {
    startRow: Math.min(r.startRow, r.endRow),
    endRow: Math.max(r.startRow, r.endRow),
    startCol: Math.min(r.startCol, r.endCol),
    endCol: Math.max(r.startCol, r.endCol),
  };
}
