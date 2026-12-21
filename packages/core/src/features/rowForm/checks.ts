import type { RowNode } from '../../types';
import type { Column } from '../../model/ColumnModel';
import type { GridCore } from '../../core/GridCore';
import { isBlank, isSame } from '../../utils/value';

/** Default `asyncValidationTimeout`, in milliseconds (as for cells). */
const DEFAULT_TIMEOUT = 15000;

/** `isSame`, and lists (a multi-select's value) with the same items. */
export function sameValue(a: unknown, b: unknown): boolean {
  if (isSame(a, b)) return true;
  return (
    Array.isArray(a) &&
    Array.isArray(b) &&
    a.length === b.length &&
    a.every((x, i) => isSame(x, b[i]))
  );
}

/** One answer: the value asked about and its message (null: valid). */
export interface FormAnswer {
  value: unknown;
  message: string | null;
}

/**
 * The row form's `asyncValidator` checks: run on save, before the form closes, on the draft
 * row. Answers are kept per field for the life of the form, so saving again does not ask about
 * a value twice; a value the grid already knows to be valid for the row is not asked about.
 */
export class RowFormChecks<T> {
  /** Answers by column id. */
  readonly answers = new Map<string, FormAnswer>();
  private controller: AbortController | null = null;

  constructor(
    private readonly g: GridCore<T>,
    private readonly node: RowNode<T> | null,
  ) {}

  /** The fields whose value still needs an answer. */
  pending(cols: Column<T>[], draft: T): Column<T>[] {
    return cols.filter((col) => {
      if (!col.def.asyncValidator) return false;
      const value = col.getValue(draft);
      if (isBlank(value)) return false;
      const known = this.answers.get(col.colId);
      if (known && sameValue(known.value, value)) return false;
      // unchanged and already found valid in the grid
      const { node } = this;
      if (node && sameValue(col.getValue(node.data), value)) {
        if (this.g.edits.async.known(node, col) === null) return false;
      }
      return true;
    });
  }

  /**
   * Asks every pending field at once and resolves with the messages, keyed by column id,
   * once all answered (a failed or timed-out check gives a message, as in cells). Resolves
   * with null when `stop` was called meanwhile.
   */
  async run(cols: Column<T>[], draft: T): Promise<Record<string, string> | null> {
    const { g } = this;
    this.stop();
    const controller = (this.controller = new AbortController());
    const { signal } = controller;
    const row = { ...draft } as T;
    const limit = g.opts.asyncValidationTimeout ?? DEFAULT_TIMEOUT;
    const ask = async (col: Column<T>): Promise<[Column<T>, unknown, string | null]> => {
      const value = col.getValue(draft);
      let asked: Promise<unknown>;
      try {
        asked = Promise.resolve(col.def.asyncValidator!(value, row, { signal }));
      } catch (error) {
        asked = Promise.reject(error);
      }
      const answered = asked.then(
        (out) => (typeof out === 'string' && out ? out : null),
        () => g.text('asyncValidationFailed', { column: col.header }),
      );
      const message: string | null =
        limit > 0
          ? await new Promise((resolve) => {
              const timer = setTimeout(
                () => resolve(g.text('asyncValidationTimedOut', { column: col.header })),
                limit,
              );
              signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
              void answered.then((m) => {
                clearTimeout(timer);
                resolve(m);
              });
            })
          : await answered;
      return [col, value, message];
    };
    const results = await Promise.all(cols.map(ask));
    if (signal.aborted || g.destroyed) return null;
    this.controller = null;
    const errors: Record<string, string> = {};
    for (const [col, value, message] of results) {
      this.answers.set(col.colId, { value, message });
      if (message) errors[col.colId] = message;
    }
    return errors;
  }

  /** The answers already got that still hold for the draft's values: messages by column. */
  known(cols: Column<T>[], draft: T): Record<string, string> {
    const out: Record<string, string> = {};
    for (const col of cols) {
      const a = this.answers.get(col.colId);
      if (a?.message && sameValue(a.value, col.getValue(draft))) out[col.colId] = a.message;
    }
    return out;
  }

  /**
   * Gives the grid the answers for the values about to be written to `node`, so the check that
   * follows the write does not ask again.
   */
  handOver(node: RowNode<T>, cols: Column<T>[], draft: T): void {
    for (const col of cols) {
      const a = this.answers.get(col.colId);
      if (a && sameValue(a.value, col.getValue(draft)))
        this.g.edits.async.remember(node, col, a.value, a.message);
    }
  }

  get running(): boolean {
    return !!this.controller;
  }

  /** Aborts the checks running (the form closed, or the user saves again). */
  stop(): void {
    this.controller?.abort();
    this.controller = null;
  }
}
