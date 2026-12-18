/* eslint-disable @typescript-eslint/no-explicit-any */
import type { RowNode } from '../types';
import type { Column } from '../model/ColumnModel';
import type { GridCore } from '../core/GridCore';
import { isBlank, isSame } from '../utils/value';

/** Answers kept per cell. */
const KEPT_ANSWERS = 8;
/** Default `asyncValidationTimeout`, in milliseconds. */
const DEFAULT_TIMEOUT = 15000;

interface Answer {
  value: any;
  message: string | null;
}

interface Check {
  value: any;
  controller: AbortController;
  done: Promise<void>;
}

/**
 * Runs columns' `asyncValidator`s. A check starts when a cell's value passes its other checks;
 * the cell is marked when the answer comes back, if it still holds that value. Answers are
 * kept per cell and value, so checking the same value again does not ask again.
 */
export class AsyncValidation<T> {
  private readonly running = new Map<RowNode<T>, Map<string, Check>>();
  /**
   * Recent answers for each cell, newest first: the value asked about and its message (null:
   * valid). A few are kept so undo and redo do not ask again.
   */
  private readonly answers = new WeakMap<RowNode<T>, Map<string, Answer[]>>();

  constructor(private readonly g: GridCore<T>) {}

  /** Whether any column has an `asyncValidator`. */
  get used(): boolean {
    return this.g.columns.all.some((c) => c.def.asyncValidator);
  }

  /** Whether any check is still waiting for its answer. */
  get busy(): boolean {
    return this.running.size > 0;
  }

  isPending(node: RowNode<T>, colId: string): boolean {
    return !!this.running.get(node)?.has(colId);
  }

  /**
   * The answer known for the cell's current value: a message, null when valid, undefined
   * when it has not been asked yet.
   */
  known(node: RowNode<T>, col: Column<T>): string | null | undefined {
    const value = this.valueOf(node, col);
    return this.answers
      .get(node)
      ?.get(col.colId)
      ?.find((a) => isSame(a.value, value))?.message;
  }

  /**
   * Checks the cell's current value. Uses the known answer when there is one and `fresh` is
   * false (`fresh`: something else on the row changed, so ask again). A blank cell is left to
   * `required`: any running check is dropped.
   */
  check(node: RowNode<T>, col: Column<T>, fresh = false): void {
    if (!col.def.asyncValidator) return;
    const value = this.valueOf(node, col);
    if (isBlank(value)) {
      this.cancel(node, col.colId);
      return;
    }
    // the row changed under the answers: they may no longer hold
    if (fresh) this.answers.get(node)?.delete(col.colId);
    const answer = fresh ? undefined : this.known(node, col);
    if (answer !== undefined) {
      this.cancel(node, col.colId);
      this.mark(node, col.colId, answer);
      return;
    }
    const current = this.running.get(node)?.get(col.colId);
    if (current && !fresh && isSame(current.value, value)) return;
    this.start(node, col, value);
  }

  /**
   * Keeps an answer got elsewhere (the row form checks before it writes), so the check that
   * follows the write uses it instead of asking again.
   */
  remember(node: RowNode<T>, col: Column<T>, value: any, message: string | null): void {
    let answers = this.answers.get(node);
    if (!answers) this.answers.set(node, (answers = new Map()));
    const kept = (answers.get(col.colId) ?? []).filter((x) => !isSame(x.value, value));
    answers.set(col.colId, [{ value, message }, ...kept].slice(0, KEPT_ANSWERS));
  }

  /** Drops the running check of a cell, if any. */
  cancel(node: RowNode<T>, colId: string): void {
    const checks = this.running.get(node);
    const current = checks?.get(colId);
    if (!current) return;
    current.controller.abort();
    checks!.delete(colId);
    if (!checks!.size) this.running.delete(node);
    this.g.renderer.invalidateRows([node]);
  }

  /** Drops every running check of a row (the row is gone). */
  drop(node: RowNode<T>): void {
    const checks = this.running.get(node);
    if (!checks) return;
    for (const c of checks.values()) c.controller.abort();
    this.running.delete(node);
  }

  /** Resolves once no check is running, including checks started while waiting. */
  async settle(): Promise<void> {
    while (this.running.size) {
      const all = [...this.running.values()].flatMap((m) => [...m.values()].map((c) => c.done));
      await Promise.all(all);
    }
  }

  dispose(): void {
    for (const checks of this.running.values())
      for (const c of checks.values()) c.controller.abort();
    this.running.clear();
  }

  private start(node: RowNode<T>, col: Column<T>, value: any): void {
    const { g } = this;
    this.running.get(node)?.get(col.colId)?.controller.abort();
    const controller = new AbortController();
    const { signal } = controller;
    const row = node.data;
    // called now, so the request leaves with the write; a throw counts as a failed check
    let asked: Promise<unknown>;
    try {
      asked = Promise.resolve(col.def.asyncValidator!(value, row, { signal }));
    } catch (error) {
      asked = Promise.reject(error);
    }
    const answered = asked.then(
      (out) => (typeof out === 'string' && out ? out : null),
      // a check that could not run must not let the row through
      () => g.text('asyncValidationFailed', { column: col.header }),
    );
    const limit = g.opts.asyncValidationTimeout ?? DEFAULT_TIMEOUT;
    let timedOut = false;
    // a server that never answers must not hold save() forever
    const outcome: Promise<string | null> =
      limit > 0
        ? new Promise((resolve) => {
            const timer = setTimeout(() => {
              timedOut = true;
              resolve(g.text('asyncValidationTimedOut', { column: col.header }));
            }, limit);
            signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
            void answered.then((message) => {
              clearTimeout(timer);
              resolve(message);
            });
          })
        : answered;
    const done = outcome.then((message) => {
      if (signal.aborted || g.destroyed) return;
      // nobody waits for this answer any more: let the request stop
      if (timedOut) controller.abort(new DOMException('Validation timed out', 'TimeoutError'));
      const checks = this.running.get(node);
      checks?.delete(col.colId);
      if (checks && !checks.size) this.running.delete(node);
      let answers = this.answers.get(node);
      if (!answers) this.answers.set(node, (answers = new Map()));
      const kept = (answers.get(col.colId) ?? []).filter((x) => !isSame(x.value, value));
      answers.set(col.colId, [{ value, message }, ...kept].slice(0, KEPT_ANSWERS));
      // the cell may have changed while waiting: then a newer check owns it
      if (isSame(this.valueOf(node, col), value)) {
        this.mark(node, col.colId, message);
        if (message) {
          g.events.emit('validationError', {
            node,
            colId: col.colId,
            message,
            value,
            rejected: false,
          });
        }
      }
      g.renderer.invalidateRows([node]);
    });
    let checks = this.running.get(node);
    if (!checks) this.running.set(node, (checks = new Map()));
    checks.set(col.colId, { value, controller, done });
    g.renderer.invalidateRows([node]);
  }

  private mark(node: RowNode<T>, colId: string, message: string | null): void {
    if (message) (node.errors ??= {})[colId] = message;
    else if (node.errors) delete node.errors[colId];
  }

  /** The value checks see: what a typed formula gives, as for the other checks. */
  private valueOf(node: RowNode<T>, col: Column<T>): any {
    const value = col.getValue(node.data);
    return col.isFormulaText(value) ? col.evaluate(value.slice(1), node.data) : value;
  }
}
