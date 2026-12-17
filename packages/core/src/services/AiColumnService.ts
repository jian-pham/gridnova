import type { GridCore } from '../core/GridCore';
import type { Column } from '../model/ColumnModel';
import type { AiColumnOptions, AiFillResult, RowNode } from '../types';
import { el } from '../ui/elements';
import { isBlank, setPath } from '../utils/value';
import { describeColumn } from './QueryService';

/** A cell of an AI column that is not a plain value: on its way, or failed. */
type CellState = 'queued' | 'loading' | { error: string };

/**
 * AI columns (`ColumnDef.ai`): rows that come into view without a value are queued, sent to
 * the column's `fill` hook in batches, and the values written to the row's `field`. A row with
 * a value is not asked again until a column it depends on changes, or the column is filled
 * again (`refill`).
 */
export class AiColumnService<T> {
  /** Per column: rows queued, loading or failed. */
  private states = new Map<string, Map<string, CellState>>();
  /** Per column: rows to ask again although they have a value. */
  private stale = new Map<string, Set<string>>();
  /** Per column: rows waiting for a batch, in the order they came into view. */
  private queue = new Map<string, RowNode<T>[]>();
  private running = new Map<string, number>();
  private controllers = new Map<string, Set<AbortController>>();
  private prompts = new Map<string, string>();
  /** Promises of `fill()` calls, settled when their column has nothing left to do. */
  private waiting = new Map<string, Array<() => void>>();
  private flushQueued = false;

  constructor(private readonly g: GridCore<T>) {
    g.events.on('cellValuesChanged', ({ changes, source }) => {
      if (source === 'import') return;
      for (const col of this.columns()) {
        const deps = col.def.ai!.dependsOn;
        const ids = changes
          .filter((c) => c.colId !== col.colId && (!deps || deps.includes(c.colId)))
          .map((c) => c.node.id);
        if (ids.length) this.refill(col.colId, ids, false);
      }
    });
    g.events.on('rowDataChanged', () => {
      for (const col of this.columns()) this.abort(col.colId);
      this.states.clear();
      this.stale.clear();
      this.queue.clear();
    });
  }

  /** Every row: the grid's own, and with a data source the rows it holds now. */
  private nodes(): RowNode<T>[] {
    const seen = new Set<string>();
    const out: RowNode<T>[] = [];
    for (const n of [...this.g.rows.allNodes(), ...this.g.display.rows]) {
      if (seen.has(n.id)) continue;
      seen.add(n.id);
      out.push(n);
    }
    return out;
  }

  private columns(): Column<T>[] {
    return this.g.columns.all.filter((c) => c.def.ai);
  }

  private stateOf(colId: string): Map<string, CellState> {
    let m = this.states.get(colId);
    if (!m) this.states.set(colId, (m = new Map()));
    return m;
  }

  /** True when the row needs a value from the hook. */
  private wants(col: Column<T>, node: RowNode<T>): boolean {
    if (node.group || node.loading || node.pinned || node.total || !col.field) return false;
    if (this.stateOf(col.colId).has(node.id)) return false;
    return !!this.stale.get(col.colId)?.has(node.id) || isBlank(col.getRaw(node.data));
  }

  /** Called for every cell drawn: queues rows without a value, and shows loading and errors. */
  decorate(cell: HTMLElement, node: RowNode<T>, col: Column<T>): void {
    if (!col.def.ai) return;
    if (this.wants(col, node)) this.enqueue(col, node);
    const st = this.stateOf(col.colId).get(node.id);
    // cells are reused: take off what an error left on this one
    const left = cell.dataset.gnAiError;
    if (left !== undefined && (st === undefined || typeof st === 'string')) {
      delete cell.dataset.gnAiError;
      cell.removeAttribute('title');
      if (cell.getAttribute('aria-description') === left) cell.removeAttribute('aria-description');
    }
    if (st === undefined) return;
    if (st === 'queued' || st === 'loading') {
      cell.classList.add('gn-cell-ai-loading');
      cell.setAttribute('aria-busy', 'true');
      // a stale value stays readable while the new one is on its way
      if (!cell.textContent) {
        const bar = el('span', 'gn-skeleton gn-ai-skeleton', cell);
        bar.setAttribute('role', 'img');
        bar.setAttribute('aria-label', this.g.text('aiLoading'));
      }
      return;
    }
    cell.classList.add('gn-cell-ai-error');
    cell.replaceChildren();
    const text = el('span', 'gn-ai-error', cell);
    text.textContent = this.g.text('aiError');
    cell.title = st.error;
    cell.dataset.gnAiError = st.error;
    cell.setAttribute('aria-description', st.error);
  }

  private enqueue(col: Column<T>, node: RowNode<T>): void {
    this.stateOf(col.colId).set(node.id, 'queued');
    let q = this.queue.get(col.colId);
    if (!q) this.queue.set(col.colId, (q = []));
    q.push(node);
    if (this.flushQueued) return;
    this.flushQueued = true;
    // cells of one redraw end up in the same batches
    queueMicrotask(() => {
      this.flushQueued = false;
      this.flush();
    });
  }

  private flush(): void {
    if (this.g.destroyed) return;
    for (const [colId, q] of this.queue) {
      const col = this.g.columns.find(colId);
      const ai = col?.def.ai;
      if (!col || !ai) {
        this.queue.delete(colId);
        continue;
      }
      const size = Math.max(1, ai.batchSize ?? 20);
      const most = Math.max(1, ai.concurrency ?? 2);
      while (q.length && (this.running.get(colId) ?? 0) < most) {
        void this.run(col, ai, q.splice(0, size));
      }
      if (!q.length) this.queue.delete(colId);
    }
    this.settle();
  }

  private async run(col: Column<T>, ai: AiColumnOptions<T>, nodes: RowNode<T>[]): Promise<void> {
    const { g } = this;
    const colId = col.colId;
    const states = this.stateOf(colId);
    for (const n of nodes) states.set(n.id, 'loading');
    this.running.set(colId, (this.running.get(colId) ?? 0) + 1);
    const controller = new AbortController();
    let set = this.controllers.get(colId);
    if (!set) this.controllers.set(colId, (set = new Set()));
    set.add(controller);
    let result: AiFillResult | undefined;
    let failure: string | null = null;
    try {
      result = await ai.fill({
        colId,
        header: col.header,
        prompt: this.prompts.get(colId) ?? ai.prompt,
        rows: nodes.map((n) => ({ id: n.id, data: n.data })),
        columns: g.query.dataColumns().map(describeColumn),
        signal: controller.signal,
      });
    } catch (err) {
      failure = err instanceof Error ? err.message : String(err);
    } finally {
      set.delete(controller);
      this.running.set(colId, (this.running.get(colId) ?? 1) - 1);
    }
    if (controller.signal.aborted || g.destroyed) return this.flush();
    const filled: string[] = [];
    const errors: Array<{ rowId: string; error: string }> = [];
    nodes.forEach((node, i) => {
      if (states.get(node.id) !== 'loading') return; // asked again meanwhile
      if (failure !== null) {
        states.set(node.id, { error: failure });
        errors.push({ rowId: node.id, error: failure });
        return;
      }
      const v = Array.isArray(result)
        ? result[i]
        : (result as Record<string, unknown> | undefined)?.[node.id];
      const error =
        v instanceof Error
          ? v.message
          : v && typeof v === 'object' && 'error' in v
            ? String((v as { error: unknown }).error)
            : null;
      if (error !== null) {
        states.set(node.id, { error });
        errors.push({ rowId: node.id, error });
        return;
      }
      states.delete(node.id);
      this.stale.get(colId)?.delete(node.id);
      if (v === undefined) return; // left for the next fill
      setPath(node.data, col.field!, v);
      filled.push(node.id);
    });
    this.redraw();
    g.events.emit('aiColumnFilled', { colId, rowIds: filled, errors });
    this.flush();
  }

  /** Draws the column's cells again, with their new values and states. */
  private redraw(): void {
    const { g } = this;
    g.view.forgetText();
    g.renderer.invalidate();
  }

  /** Resolves the `fill()` promises of columns with nothing queued or running. */
  private settle(): void {
    for (const [colId, list] of this.waiting) {
      if (this.queue.get(colId)?.length || (this.running.get(colId) ?? 0) > 0) continue;
      this.waiting.delete(colId);
      list.forEach((f) => f());
    }
  }

  private abort(colId: string): void {
    for (const c of this.controllers.get(colId) ?? []) c.abort();
    this.controllers.delete(colId);
    this.queue.delete(colId);
    this.running.delete(colId);
  }

  /**
   * Asks the hook again: for the rows given, else for every row. Values stay shown until the
   * new ones come. `now`: queue them at once instead of when they are next drawn.
   */
  refill(colId: string, rowIds?: string[], now = false): void {
    const col = this.g.columns.find(colId);
    if (!col?.def.ai) return;
    if (!rowIds) {
      this.abort(colId);
      this.states.delete(colId);
    }
    let stale = this.stale.get(colId);
    if (!stale) this.stale.set(colId, (stale = new Set()));
    const ids = rowIds ?? this.nodes().map((n) => n.id);
    const states = this.stateOf(colId);
    for (const id of ids) {
      stale.add(id);
      states.delete(id);
    }
    if (now) {
      for (const id of ids) {
        const node = this.g.rows.get(id) ?? this.g.display.rows.find((n) => n.id === id);
        if (node && this.wants(col, node)) this.enqueue(col, node);
      }
    }
    this.redraw();
  }

  /** Fills every row that needs a value, in view or not; resolves when the column is done. */
  fill(colId: string): Promise<void> {
    const col = this.g.columns.find(colId);
    if (!col?.def.ai) return Promise.resolve();
    for (const node of this.nodes()) if (this.wants(col, node)) this.enqueue(col, node);
    return new Promise((resolve) => {
      let list = this.waiting.get(colId);
      if (!list) this.waiting.set(colId, (list = []));
      list.push(resolve);
      queueMicrotask(() => this.settle());
    });
  }

  setPrompt(colId: string, prompt: string): void {
    this.prompts.set(colId, prompt);
    this.refill(colId);
  }

  /** The cell's state: `loading`, the error message, or null when it holds a value. */
  stateOfCell(colId: string, rowId: string): 'loading' | string | null {
    const st = this.states.get(colId)?.get(rowId);
    if (st === undefined) return null;
    return typeof st === 'string' ? 'loading' : st.error;
  }

  dispose(): void {
    for (const colId of this.controllers.keys()) this.abort(colId);
    for (const list of this.waiting.values()) list.forEach((f) => f());
    this.waiting.clear();
  }
}
