import type { GridCore } from '../core/GridCore';
import type { Column } from '../model/ColumnModel';
import type {
  AiColumnOptions,
  AiFillProgress,
  AiFillResult,
  AiServerFillRequest,
  RowData,
  RowNode,
} from '../types';
import { el } from '../ui/elements';
import { cssEscape, isBlank, setPath } from '../utils/value';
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
  /** Per column: a fill of every server row is running (`fillServer` without ids). */
  private whole = new Set<string>();
  /** Per column: rows the server was asked for and left blank: not asked again until a refill. */
  private asked = new Map<string, Set<string>>();
  /** Per column: rows whose fill was cancelled: not asked again until a fill or refill. */
  private held = new Map<string, Set<string>>();
  /** Per column: how far a fill of every server row is, while it runs. */
  private progress = new Map<string, AiFillProgress>();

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
      this.asked.clear();
      this.held.clear();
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

  /** True when the server fills the column (`fillServer` with a data source). */
  private remote(ai: AiColumnOptions<T>): boolean {
    return !!ai.fillServer && this.g.server.active;
  }

  /** True when the row needs a value from the hook. */
  private wants(col: Column<T>, node: RowNode<T>): boolean {
    if (node.group || node.loading || node.pinned || node.total || !col.field) return false;
    const ai = col.def.ai!;
    const remote = this.remote(ai);
    if (!ai.fill && !remote) return false;
    if (this.stateOf(col.colId).has(node.id)) return false;
    if (this.stale.get(col.colId)?.has(node.id)) return true;
    if (this.held.get(col.colId)?.has(node.id)) return false;
    // a server that left a row blank is not asked again for it (its rows load again after
    // each fill, and would ask forever)
    if (remote && this.asked.get(col.colId)?.has(node.id)) return false;
    return isBlank(col.getRaw(node.data));
  }

  /** Called for every cell drawn: queues rows without a value, and shows loading and errors. */
  decorate(cell: HTMLElement, node: RowNode<T>, col: Column<T>): void {
    if (!col.def.ai) return;
    if (this.wants(col, node)) {
      // a fill of every server row is on its way: this row's value comes with it
      if (this.whole.has(col.colId)) this.stateOf(col.colId).set(node.id, 'loading');
      else this.enqueue(col, node);
    }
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
    let result: AiFillResult | void | undefined;
    let failure: string | null = null;
    const remote = this.remote(ai);
    try {
      result = remote
        ? await ai.fillServer!(
            this.serverRequest(col, ai, controller.signal, {
              rowIds: nodes.map((n) => n.id),
              refill: nodes.some((n) => !isBlank(col.getRaw(n.data))),
            }),
          )
        : await ai.fill!({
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
    /** Rows the server filled without sending the value: read again from it. */
    let reload = false;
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
      if (remote) this.askedOf(colId).add(node.id);
      if (v === undefined) {
        // client: left for the next fill; server: it has the value
        if (remote) {
          reload = true;
          filled.push(node.id);
        }
        return;
      }
      setPath(node.data as RowData, col.field!, v);
      filled.push(node.id);
    });
    this.redraw();
    if (reload) g.server.refresh({ purge: false });
    g.events.emit('aiColumnFilled', { colId, rowIds: filled, errors });
    this.flush();
  }

  private askedOf(colId: string): Set<string> {
    let set = this.asked.get(colId);
    if (!set) this.asked.set(colId, (set = new Set()));
    return set;
  }

  private serverRequest(
    col: Column<T>,
    ai: AiColumnOptions<T>,
    signal: AbortSignal,
    rows: { rowIds?: string[]; refill: boolean },
    report?: (progress: AiFillProgress) => void,
  ): AiServerFillRequest {
    const { g } = this;
    const query: AiServerFillRequest['query'] = {
      sort: g.state.sort.map((x) => ({ ...x })),
      filter: structuredClone(g.state.filter),
      quickFilter: g.state.quickFilter,
      groupBy: g.server.groupCols.map((c) => c.colId),
    };
    if (g.state.advancedFilter) query.advancedFilter = structuredClone(g.state.advancedFilter);
    return {
      colId: col.colId,
      header: col.header,
      prompt: this.prompts.get(col.colId) ?? ai.prompt,
      field: col.field!,
      ...(rows.rowIds ? { rowIds: rows.rowIds } : {}),
      refill: rows.refill,
      query,
      columns: g.query.dataColumns().map(describeColumn),
      signal,
      ...(report ? { report } : {}),
    };
  }

  /**
   * A fill of every row of the server's query (`fillServer` without ids): the loaded rows
   * that wait for it show as loading, and the rows load again when it is done.
   */
  private async runWhole(col: Column<T>, ai: AiColumnOptions<T>, refill: boolean): Promise<void> {
    const { g } = this;
    const colId = col.colId;
    const states = this.stateOf(colId);
    this.whole.add(colId);
    for (const n of this.nodes())
      if (refill ? !n.group && !n.loading && !n.pinned && !n.total : this.wants(col, n))
        states.set(n.id, 'loading');
    this.running.set(colId, (this.running.get(colId) ?? 0) + 1);
    const controller = new AbortController();
    let set = this.controllers.get(colId);
    if (!set) this.controllers.set(colId, (set = new Set()));
    set.add(controller);
    // the bar in the header, until the fill ends; reports of an older fill are ignored
    const progress: AiFillProgress = { done: 0 };
    this.progress.set(colId, progress);
    this.paintHeader(colId);
    g.announcer.announce(g.text('aiFillStarted', { column: col.header || colId }));
    const report = (p: AiFillProgress) => {
      if (controller.signal.aborted || this.progress.get(colId) !== progress) return;
      const done = Number(p?.done);
      const total = Number(p?.total);
      progress.done = Number.isFinite(done) ? Math.max(0, done) : progress.done;
      if (Number.isFinite(total) && total > 0) progress.total = total;
      else delete progress.total;
      this.paintHeader(colId);
    };
    this.redraw();
    let result: AiFillResult | void | undefined;
    let failure: string | null = null;
    try {
      result = await ai.fillServer!(
        this.serverRequest(col, ai, controller.signal, { refill }, report),
      );
    } catch (err) {
      failure = err instanceof Error ? err.message : String(err);
    } finally {
      set.delete(controller);
      this.running.set(colId, Math.max(0, (this.running.get(colId) ?? 1) - 1));
      if (this.progress.get(colId) === progress) {
        this.progress.delete(colId);
        this.paintHeader(colId);
      }
    }
    if (controller.signal.aborted || g.destroyed) return this.flush();
    g.announcer.announce(
      g.text(failure === null ? 'aiFillDone' : 'aiFillFailed', { column: col.header || colId }),
    );
    this.whole.delete(colId);
    const errors: Array<{ rowId: string; error: string }> = [];
    const filled: string[] = [];
    const byId = result && !Array.isArray(result) ? (result as Record<string, unknown>) : {};
    for (const [id, st] of [...states]) {
      if (st !== 'loading') continue;
      const v = byId[id];
      const error =
        failure ??
        (v instanceof Error
          ? v.message
          : v && typeof v === 'object' && 'error' in v
            ? String((v as { error: unknown }).error)
            : null);
      if (error !== null) {
        states.set(id, { error });
        errors.push({ rowId: id, error });
        continue;
      }
      states.delete(id);
      this.askedOf(colId).add(id);
      filled.push(id);
      const node = this.nodes().find((n) => n.id === id);
      if (node && v !== undefined) setPath(node.data as RowData, col.field!, v);
    }
    this.stale.delete(colId);
    this.redraw();
    if (failure === null) g.server.refresh({ purge: false });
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
    this.whole.delete(colId);
    if (this.progress.delete(colId)) this.paintHeader(colId);
  }

  /** True while the column has rows queued or a fill running. */
  busy(colId: string): boolean {
    return !!this.queue.get(colId)?.length || (this.running.get(colId) ?? 0) > 0;
  }

  /**
   * Stops what the column is filling: the hook's signal aborts, rows waiting go back to
   * blank and are not asked again until `fill` or a refill. False when nothing was running.
   */
  cancel(colId: string): boolean {
    const col = this.g.columns.find(colId);
    if (!col?.def.ai || !this.busy(colId)) return false;
    const whole = this.whole.has(colId);
    this.abort(colId);
    const states = this.stateOf(colId);
    let held = this.held.get(colId);
    if (!held) this.held.set(colId, (held = new Set()));
    for (const [id, st] of [...states]) {
      if (typeof st !== 'string') continue;
      states.delete(id);
      held.add(id);
    }
    this.stale.delete(colId);
    this.redraw();
    if (whole)
      this.g.announcer.announce(this.g.text('aiFillCancelled', { column: col.header || colId }));
    this.settle();
    return true;
  }

  /** Draws the progress bar of a column's header again (`decorateHeader`). */
  private paintHeader(colId: string): void {
    const { g } = this;
    const col = g.columns.find(colId);
    if (!col) return;
    g.frame.header.el
      .querySelectorAll<HTMLElement>(`.gn-header-leaf[data-col-id="${cssEscape(colId)}"]`)
      .forEach((cell) => this.decorateHeader(cell, col));
  }

  /**
   * Called for every header cell drawn: an AI column filling every server row shows a thin
   * bar and how far it is ("120 of 1,000"). The bar is for the eye; the header says it is
   * busy, and the start and end are announced.
   */
  decorateHeader(cell: HTMLElement, col: Column<T>): void {
    cell.querySelector(':scope > .gn-ai-progress')?.remove();
    const p = this.progress.get(col.colId);
    cell.classList.toggle('gn-header-ai-busy', !!p);
    if (!p) {
      cell.removeAttribute('aria-busy');
      if (cell.dataset.gnAiProgress !== undefined) {
        if (cell.getAttribute('aria-description') === cell.dataset.gnAiProgress)
          cell.removeAttribute('aria-description');
        delete cell.dataset.gnAiProgress;
      }
      return;
    }
    const { g } = this;
    const nf = new Intl.NumberFormat(g.opts.locale);
    const text =
      p.total !== undefined
        ? g.text('aiFillProgress', { done: nf.format(p.done), total: nf.format(p.total) })
        : p.done > 0
          ? g.text('aiFillCount', { done: nf.format(p.done) })
          : g.text('aiLoading');
    const box = el('span', 'gn-ai-progress');
    box.setAttribute('aria-hidden', 'true');
    const track = el('span', 'gn-ai-progress-track', box);
    const bar = el('span', 'gn-ai-progress-bar', track);
    if (p.total !== undefined) bar.style.width = `${Math.min(100, (p.done / p.total) * 100)}%`;
    else track.classList.add('gn-ai-progress-indeterminate');
    el('span', 'gn-ai-progress-text', box).textContent = text;
    const resize = cell.querySelector(':scope > .gn-resize');
    cell.insertBefore(box, resize);
    cell.setAttribute('aria-busy', 'true');
    cell.setAttribute('aria-description', text);
    cell.dataset.gnAiProgress = text;
  }

  /** How far the column's fill of every server row is, or null when none runs. */
  progressOf(colId: string): AiFillProgress | null {
    const p = this.progress.get(colId);
    return p ? { ...p } : null;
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
      this.asked.delete(colId);
      this.held.delete(colId);
      // the server fills every row of its query again, in one call
      if (this.remote(col.def.ai)) {
        this.stale.delete(colId);
        void this.runWhole(col, col.def.ai, true).then(() => this.settle());
        return;
      }
    } else
      for (const id of rowIds) {
        this.asked.get(colId)?.delete(id);
        this.held.get(colId)?.delete(id);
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
    this.held.delete(colId);
    if (this.remote(col.def.ai)) {
      // every row of the server's query, not only the loaded ones
      if (!this.whole.has(colId)) void this.runWhole(col, col.def.ai, false);
    } else for (const node of this.nodes()) if (this.wants(col, node)) this.enqueue(col, node);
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
