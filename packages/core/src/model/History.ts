/* eslint-disable @typescript-eslint/no-explicit-any */
import type { CellFormat, GridQuery, RowNode } from '../types';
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
  /** A view applied by `grid.ask`: sort, filters, grouping and pivot before and after. */
  | { kind: 'view'; before: GridQuery; after: GridQuery }
  /**
   * A change to the sheet itself (its columns, merged cells, names, other sheets' formulas),
   * replayed by the service that made it.
   */
  | {
      kind: 'sheet';
      undo: () => void;
      redo: () => void;
      /** Rewrites the formula texts the entry keeps (`History.rewriteFormulas`). */
      rewrite?: (fn: FormulaTextRewrite) => void;
    }
  /** Steps made as one (`History.batch`): undone last to first, redone first to last. */
  | { kind: 'batch'; entries: HistoryEntry[] }
  | {
      kind: 'delete';
      marked: RowNode<any>[];
      removed: Array<{ node: RowNode<any>; index: number }>;
    };

/**
 * Where a formula text kept by an undo entry lives: `owner` is the column model of its sheet
 * (default the grid whose history it is; null for the workbook's names), `colId` its column
 * (a cell value), `name` true for a name's formula.
 */
export interface FormulaTextPlace {
  owner?: unknown;
  colId?: string;
  name?: boolean;
}

/** Gives a kept formula text as it reads now, or the text itself when it is not to change. */
export type FormulaTextRewrite = (text: string, where: FormulaTextPlace) => string;

/** Undo / redo stacks. Entries are applied by the grid, which knows how to replay them. */
export class History {
  private undoStack: HistoryEntry[] = [];
  private redoStack: HistoryEntry[] = [];

  /** Where `batch` collects the entries pushed while it runs. */
  private collecting: HistoryEntry[] | null = null;

  constructor(private limit = 100) {}

  push(entry: HistoryEntry): void {
    if ('changes' in entry && !entry.changes.length) return;
    if (this.collecting) {
      this.collecting.push(entry);
      return;
    }
    this.undoStack.push(entry);
    if (this.undoStack.length > this.limit) this.undoStack.shift();
    this.redoStack = [];
  }

  /** Runs `run`; what it pushes becomes one undo step. */
  batch(run: () => void): void {
    const outer = this.collecting;
    const list: HistoryEntry[] = [];
    this.collecting = list;
    try {
      run();
    } finally {
      this.collecting = outer;
    }
    if (list.length) this.push(list.length === 1 ? list[0] : { kind: 'batch', entries: list });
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

  /** The entry `popUndo` would return, left in place. */
  peekUndo(): HistoryEntry | undefined {
    return this.undoStack[this.undoStack.length - 1];
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  /** Drops what refers to rows that are gone (taken out by a transaction). */
  forget(gone: Set<RowNode<any>>): void {
    // notes and formats are kept by row id, not by node
    const goneIds = new Set([...gone].map((n) => n.id));
    const keep = (e: HistoryEntry): HistoryEntry | null => {
      switch (e.kind) {
        case 'cells': {
          const changes = e.changes.filter((c) => !gone.has(c.node));
          return changes.length ? { ...e, changes } : null;
        }
        case 'add': {
          const entries = e.entries.filter((x) => !gone.has(x.node));
          return entries.length ? { ...e, entries } : null;
        }
        case 'move': {
          const from = e.from.filter((p) => !gone.has(p.node));
          const to = e.to.filter((p) => !gone.has(p.node));
          return from.length ? { ...e, from, to } : null;
        }
        case 'delete': {
          const marked = e.marked.filter((n) => !gone.has(n));
          const removed = e.removed.filter((x) => !gone.has(x.node));
          return marked.length || removed.length ? { ...e, marked, removed } : null;
        }
        case 'notes': {
          const changes = e.changes.filter((c) => !goneIds.has(c.rowId));
          return changes.length ? { ...e, changes } : null;
        }
        case 'formats': {
          const changes = e.changes.filter((c) => !goneIds.has(c.rowId));
          return changes.length ? { ...e, changes } : null;
        }
        case 'view':
        case 'sheet':
          return e;
        case 'batch': {
          const entries = e.entries.map(keep).filter((x): x is HistoryEntry => x !== null);
          return entries.length ? { ...e, entries } : null;
        }
      }
    };
    const clean = (list: HistoryEntry[]) =>
      list.map(keep).filter((e): e is HistoryEntry => e !== null);
    this.undoStack = clean(this.undoStack);
    this.redoStack = clean(this.redoStack);
  }

  /**
   * Rewrites the formula texts the entries keep, before and after, after a change that is not
   * an undo step moved what they point at (rows the server added or removed): an undo then
   * writes each reference as it stands now. `fn` decides which texts change.
   */
  rewriteFormulas(fn: FormulaTextRewrite): void {
    const visit = (e: HistoryEntry): void => {
      if (e.kind === 'cells') {
        for (const c of e.changes) {
          if (typeof c.oldValue === 'string') c.oldValue = fn(c.oldValue, { colId: c.colId });
          if (typeof c.newValue === 'string') c.newValue = fn(c.newValue, { colId: c.colId });
        }
      } else if (e.kind === 'sheet') e.rewrite?.(fn);
      else if (e.kind === 'batch') e.entries.forEach(visit);
    };
    this.undoStack.forEach(visit);
    this.redoStack.forEach(visit);
  }

  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
  }
}
