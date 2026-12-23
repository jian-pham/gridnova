import type {
  CellFormat,
  CellFormatEntry,
  CellFormatPatch,
  CellMetaSource,
  CellRange,
  RowNode,
} from '../types';
import type { GridCore } from '../core/GridCore';
import type { FormatChange } from '../model/History';
import { CellStore } from '../model/CellStore';
import { alive, redrawRows } from './NoteService';
import { cellImages } from '../export/cellLook';
import { textOnFill } from '../utils/color';

type CellId = { rowId: string; colId: string };

const ALIGNS = new Set(['left', 'center', 'right']);

/**
 * Cell formats set by the user or by code (bold, italic, underline, colors, alignment),
 * keyed by row id and column id like notes. Not row data: formatting does not mark a row
 * changed.
 */
export class FormatService<T> {
  readonly store = new CellStore<CellFormat>();

  constructor(private readonly g: GridCore<T>) {
    for (const e of g.opts.cellFormats ?? []) {
      const format = normalize(e.format);
      if (format) this.store.set(String(e.rowId), e.colId, format);
    }
  }

  get(rowId: string, colId: string): CellFormat | null {
    const f = this.store.get(rowId, colId);
    return f ? { ...f } : null;
  }

  /** The format of a rendered cell. Group, pinned and pivot rows have none. */
  of(node: RowNode<T>, colId: string): CellFormat | undefined {
    if (node.group || node.pinned || node.loading || this.g.pivot.active) return undefined;
    if (!this.store.hasRow(node.id)) return undefined;
    return this.store.get(node.id, colId);
  }

  /**
   * Changes the format of cells (`null` clears it) as one undo step, redraws them and emits
   * `cellFormatChanged` once. Returns what changed.
   */
  set(cells: CellId[], patch: CellFormatPatch | null, source: CellMetaSource): FormatChange[] {
    const changes: FormatChange[] = [];
    for (const { rowId, colId } of cells) {
      const oldFormat = this.get(rowId, colId);
      const newFormat = patch ? normalize({ ...oldFormat, ...patch }) : null;
      if (!sameFormat(oldFormat, newFormat)) changes.push({ rowId, colId, oldFormat, newFormat });
    }
    return this.commit(changes, source);
  }

  /**
   * Gives each cell its own whole format (`null` clears it), as one undo step: a paste with
   * formats. Returns what changed.
   */
  replace(
    cells: Array<CellId & { format: CellFormat | null }>,
    source: CellMetaSource,
  ): FormatChange[] {
    const changes: FormatChange[] = [];
    for (const { rowId, colId, format } of cells) {
      const oldFormat = this.get(rowId, colId);
      const newFormat = normalize(format);
      if (!sameFormat(oldFormat, newFormat)) changes.push({ rowId, colId, oldFormat, newFormat });
    }
    return this.commit(changes, source);
  }

  private commit(changes: FormatChange[], source: CellMetaSource): FormatChange[] {
    this.write(changes, source);
    if (source !== 'undo' && source !== 'redo') this.g.history.push({ kind: 'formats', changes });
    if (changes.length) this.g.edits.emitHistory();
    return changes;
  }

  /** Undo or redo of a `formats` history entry. */
  replay(changes: FormatChange[], undo: boolean): void {
    this.write(
      changes.map((c) => ({
        ...c,
        oldFormat: undo ? c.newFormat : c.oldFormat,
        newFormat: undo ? c.oldFormat : c.newFormat,
      })),
      undo ? 'undo' : 'redo',
    );
  }

  private write(changes: FormatChange[], source: CellMetaSource): void {
    const { g } = this;
    if (!changes.length) return;
    for (const c of changes) this.store.set(c.rowId, c.colId, c.newFormat ?? undefined);
    redrawRows(g, changes);
    g.events.emit('cellFormatChanged', {
      changes: changes.map((c) => ({
        rowId: c.rowId,
        colId: c.colId,
        oldFormat: c.oldFormat && { ...c.oldFormat },
        format: c.newFormat && { ...c.newFormat },
      })),
      source,
    });
  }

  /**
   * Bold, italic or underline on the selected range, on or off as the focused cell is not or
   * is (as Excel does).
   */
  toggle(key: 'bold' | 'italic' | 'underline'): void {
    if (!this.g.protection.allows('allowFormatCells')) return;
    const cells = this.selectedCells();
    if (!cells.length) return;
    const f = this.g.selection.focus;
    const node = f && this.g.display.rows[f.rowIndex];
    const col = f && this.g.columns.displayed[f.colIndex];
    const on = !!(node && col && this.of(node, col.colId)?.[key]);
    this.set(cells, { [key]: on ? null : true }, 'edit');
  }

  /** The formattable cells of the selected range, or of the focused cell. */
  selectedCells(): CellId[] {
    const { g } = this;
    const f = g.selection.focus;
    const range =
      g.selection.range ??
      (f
        ? { startRow: f.rowIndex, endRow: f.rowIndex, startCol: f.colIndex, endCol: f.colIndex }
        : null);
    return range ? this.cellsIn(range) : [];
  }

  /** Data cells of data rows in a range of display positions. */
  cellsIn(range: CellRange): CellId[] {
    const { g } = this;
    if (g.pivot.active) return [];
    const out: CellId[] = [];
    const r0 = Math.min(range.startRow, range.endRow);
    const r1 = Math.max(range.startRow, range.endRow);
    const c0 = Math.min(range.startCol, range.endCol);
    const c1 = Math.max(range.startCol, range.endCol);
    for (let r = r0; r <= r1; r++) {
      const node = g.display.rows[r];
      if (!node || node.group || node.pinned || node.loading) continue;
      for (let c = c0; c <= c1; c++) {
        const col = g.columns.displayed[c];
        if (col?.isData) out.push({ rowId: node.id, colId: col.colId });
      }
    }
    return out;
  }

  /** Every format of a row that still exists. */
  list(): CellFormatEntry[] {
    return this.store
      .entries()
      .filter((e) => alive(this.g, e.rowId))
      .map((e) => ({ rowId: e.rowId, colId: e.colId, format: { ...e.value } }));
  }

  /** Forgets the formats of rows that are gone (after new row data or a commit). */
  prune(): void {
    if (!this.g.server.active) this.store.prune((id) => !!this.g.rows.get(id));
  }
}

/** The parts of a format that are text of their own: a number format, borders, a font, a gradient. */
const TEXT_PARTS = [
  'numberFormat',
  'borderTop',
  'borderRight',
  'borderBottom',
  'borderLeft',
  'borderDiagonalUp',
  'borderDiagonalDown',
  'fontFamily',
  'gradient',
] as const;

/** Keeps only the parts that say something; null when nothing is left. */
export function normalize(f: CellFormatPatch | null | undefined): CellFormat | null {
  if (!f) return null;
  const out: CellFormat = {};
  if (f.bold) out.bold = true;
  if (f.italic) out.italic = true;
  if (f.underline) out.underline = true;
  if (typeof f.color === 'string' && f.color) out.color = f.color;
  if (typeof f.background === 'string' && f.background) out.background = f.background;
  if (f.align && ALIGNS.has(f.align)) out.align = f.align;
  for (const k of TEXT_PARTS) {
    const v = f[k];
    if (typeof v === 'string' && v) out[k] = v;
  }
  if (typeof f.fontSize === 'number' && f.fontSize > 0 && Number.isFinite(f.fontSize))
    out.fontSize = f.fontSize;
  // locked is the default (as in Excel): only an unlocked cell says so
  if (f.locked === false) out.locked = false;
  return Object.keys(out).length ? out : null;
}

function sameFormat(a: CellFormat | null, b: CellFormat | null): boolean {
  if (!a || !b) return a === b;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]) as Set<keyof CellFormat>;
  for (const k of keys) if (a[k] !== b[k]) return false;
  return true;
}

/** Sets a format's inline styles on a cell (alignment is a class, set by the caller). */
export function applyFormat(cell: HTMLElement, f: CellFormat): void {
  const s = cell.style;
  if (f.bold) s.fontWeight = '700';
  if (f.italic) s.fontStyle = 'italic';
  if (f.underline) s.textDecoration = 'underline';
  if (f.color) s.color = f.color;
  if (f.background) {
    s.backgroundColor = f.background;
    // a fill picked on a light theme keeps its text readable on a dark one, and the reverse
    const text = f.color ? null : textOnFill(f.background);
    if (text) s.color = text;
  }
  if (f.borderTop) s.borderTop = f.borderTop;
  if (f.borderRight) s.borderRight = f.borderRight;
  if (f.borderBottom) s.borderBottom = f.borderBottom;
  if (f.borderLeft) s.borderLeft = f.borderLeft;
  if (f.fontFamily) s.fontFamily = f.fontFamily;
  if (f.fontSize) s.fontSize = `${f.fontSize}pt`;
  // the gradient and the diagonal borders, over the background color
  const images = cellImages(f);
  if (images) s.backgroundImage = images;
}
