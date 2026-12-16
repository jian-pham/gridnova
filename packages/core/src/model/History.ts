/* eslint-disable @typescript-eslint/no-explicit-any */
import type { CellFormat, RowNode } from '../types';
import type { RowPlace } from './RowModel';

export interface CellChange {
  node: RowNode<any>;
  colId: string;
  oldValue: any;
  newValue: any;
}

/** A note before and after (null: none). */
export interface NoteChange {
  rowId: string;
  colId: string;
  oldText: string | null;
  newText: string | null;
}

/** A cell format before and after (null: none). */
export interface FormatChange {
  rowId: string;
  colId: string;
  oldFormat: CellFormat | null;
  newFormat: CellFormat | null;
}

export type HistoryEntry =
  | { kind: 'cells'; changes: CellChange[] }
  | { kind: 'add'; entries: Array<{ node: RowNode<any>; index: number }> }
  | { kind: 'move'; from: RowPlace<any>[]; to: RowPlace<any>[] }
  | { kind: 'notes'; changes: NoteChange[] }
  | { kind: 'formats'; changes: FormatChange[] }
  | {
      kind: 'delete';
      marked: RowNode<any>[];
      removed: Array<{ node: RowNode<any>; index: number }>;
    };

/** Undo / redo stacks. Entries are applied by the grid, which knows how to replay them. */
export class History {
  private undoStack: HistoryEntry[] = [];
  private redoStack: HistoryEntry[] = [];

  constructor(private limit = 100) {}

  push(entry: HistoryEntry): void {
    if ('changes' in entry && !entry.changes.length) return;
    this.undoStack.push(entry);
    if (this.undoStack.length > this.limit) this.undoStack.shift();
    this.redoStack = [];
  }

  popUndo(): HistoryEntry | undefined {
    const e = this.undoStack.pop();
    if (e) this.redoStack.push(e);
    return e;
  }

  popRedo(): HistoryEntry | undefined {
    const e = this.redoStack.pop();
    if (e) this.undoStack.push(e);
    return e;
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
  }
}
