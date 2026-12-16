import type { CellMetaSource, CellNote, RowNode } from '../types';
import type { GridCore } from '../core/GridCore';
import type { NoteChange } from '../model/History';
import { CellStore } from '../model/CellStore';

/**
 * Cell notes: text kept beside the data, keyed by row id and column id. Not row data: a note
 * does not mark its row changed and is not sent by `save()`.
 */
export class NoteService<T> {
  readonly store = new CellStore<string>();

  constructor(private readonly g: GridCore<T>) {
    for (const n of g.opts.cellNotes ?? []) {
      const text = clean(n.text);
      if (text !== null) this.store.set(String(n.rowId), n.colId, text);
    }
  }

  get(rowId: string, colId: string): string | null {
    return this.store.get(rowId, colId) ?? null;
  }

  /** The note of a rendered cell, or null. Group, pinned and pivot rows have none. */
  of(node: RowNode<T>, colId: string): string | null {
    if (node.group || node.pinned || node.loading || this.g.pivot.active) return null;
    if (!this.store.hasRow(node.id)) return null;
    return this.store.get(node.id, colId) ?? null;
  }

  /**
   * Sets notes (null or blank text deletes) as one undo step, redraws their rows and emits
   * `noteChanged` for each. Returns what changed.
   */
  set(items: Array<{ rowId: string; colId: string; text: string | null }>, source: CellMetaSource) {
    const changes: NoteChange[] = [];
    for (const { rowId, colId, text } of items) {
      const oldText = this.get(rowId, colId);
      const newText = clean(text);
      if (oldText !== newText) changes.push({ rowId, colId, oldText, newText });
    }
    this.write(changes, source);
    if (source !== 'undo' && source !== 'redo') this.g.history.push({ kind: 'notes', changes });
    if (changes.length) this.g.edits.emitHistory();
    return changes;
  }

  /** Undo or redo of a `notes` history entry. */
  replay(changes: NoteChange[], undo: boolean): void {
    this.write(
      changes.map((c) => ({
        ...c,
        oldText: undo ? c.newText : c.oldText,
        newText: undo ? c.oldText : c.newText,
      })),
      undo ? 'undo' : 'redo',
    );
  }

  private write(changes: NoteChange[], source: CellMetaSource): void {
    const { g } = this;
    if (!changes.length) return;
    for (const c of changes) this.store.set(c.rowId, c.colId, c.newText ?? undefined);
    redrawRows(g, changes);
    for (const c of changes)
      g.events.emit('noteChanged', {
        rowId: c.rowId,
        colId: c.colId,
        oldText: c.oldText,
        text: c.newText,
        source,
      });
  }

  /** Every note of a row that still exists. */
  list(): CellNote[] {
    return this.store
      .entries()
      .filter((e) => alive(this.g, e.rowId))
      .map((e) => ({ rowId: e.rowId, colId: e.colId, text: e.value }));
  }

  /** Forgets the notes of rows that are gone (after new row data or a commit). */
  prune(): void {
    if (!this.g.server.active) this.store.prune((id) => !!this.g.rows.get(id));
  }
}

/** Blank text means no note. */
function clean(text: string | null | undefined): string | null {
  if (text === null || text === undefined) return null;
  const s = String(text);
  return s.trim() ? s : null;
}

/**
 * True when a row id names a row of the grid. With a data source rows come and go as they
 * load, so every id counts.
 */
export function alive<T>(g: GridCore<T>, rowId: string): boolean {
  return g.server.active || !!g.rows.get(rowId);
}

/** Redraws the rows of the cells given, or everything when one is not found. */
export function redrawRows<T>(g: GridCore<T>, cells: Array<{ rowId: string }>): void {
  const nodes: RowNode<T>[] = [];
  for (const c of cells) {
    const node = g.rows.get(c.rowId);
    if (!node) return g.renderer.invalidate();
    nodes.push(node);
  }
  g.renderer.invalidateRows(nodes);
}
