import type { RowNode } from '../../types';
import type { GridCore } from '../../core/GridCore';
import type { FeatureService } from '../../core/modules';

declare module '../../core/modules' {
  interface FeatureServices<T> {
    /** Live values for the rows in view (`viewportSource`). */
    liveViewport: LiveViewport<T>;
  }
}

/**
 * Live viewport data (`viewportSource`): subscribes for the rows on screen and applies the
 * values the source pushes. Pushes are merged by row and applied once per frame, redrawing
 * only the rows they change (no sort or filter pass per tick).
 */
export class LiveViewport<T> implements FeatureService {
  /** Ids in view when the grid last looked, to notice a change. */
  private seen = '';
  /** Ids the current subscription is for. */
  private subscribed = '';
  private timer: ReturnType<typeof setTimeout> | undefined;
  private off: (() => void) | null = null;
  /** Bumped by every new subscription: pushes of older ones are dropped. */
  private token = 0;
  private queue = new Map<string, Record<string, unknown>>();
  private frame = 0;

  constructor(private readonly g: GridCore<T>) {
    // values for a row that was being edited were held back: apply them now
    const after = () => queueMicrotask(() => this.flush());
    g.events.on('editStop', after);
    g.events.on('rowEditStop', after);
  }

  get active(): boolean {
    return !!this.g.opts.viewportSource;
  }

  painted(): void {
    this.check();
  }

  optionsChanging(options: Readonly<Record<string, unknown>>): void {
    if ('viewportSource' in options) this.reset();
  }

  destroy(): void {
    this.dispose();
  }

  /** After each paint: subscribes again once the rows in view stay the same for a moment. */
  check(): void {
    const { g } = this;
    if (!this.active || g.destroyed) {
      if (this.off || this.timer) this.stop();
      return;
    }
    const key = this.visible()
      .nodes.map((n) => n.id)
      .join('\u0001');
    if (key === this.seen) return;
    this.seen = key;
    clearTimeout(this.timer);
    this.timer = setTimeout(
      () => {
        this.timer = undefined;
        this.subscribe();
      },
      Math.max(0, g.opts.viewportDebounce ?? 100),
    );
  }

  /** The data rows on screen (with the render buffer), and their display range. */
  private visible(): { first: number; last: number; nodes: RowNode<T>[] } {
    const { g } = this;
    const [r0, r1] = g.frame.visibleRowRange();
    const nodes: RowNode<T>[] = [];
    for (let i = r0; i < r1; i++) {
      const n = g.display.rows[i];
      if (n && !n.group && !n.loading && !n.pinned) nodes.push(n);
    }
    const offset = g.opts.pagination ? g.state.page * g.state.pageSize : 0;
    return { first: r0 + offset, last: Math.max(r0, r1 - 1) + offset, nodes };
  }

  private subscribe(): void {
    const { g } = this;
    const source = g.opts.viewportSource;
    if (!source || g.destroyed) return;
    const { first, last, nodes } = this.visible();
    const key = nodes.map((n) => n.id).join('\u0001');
    if (key === this.subscribed && this.off) return;
    this.unsubscribe();
    this.subscribed = key;
    const token = ++this.token;
    const push = (changes: Array<Partial<T>>) => {
      if (token !== this.token || g.destroyed || !Array.isArray(changes)) return;
      this.enqueue(changes);
    };
    try {
      const off = source.subscribe(
        {
          firstRow: first,
          lastRow: last,
          rowIds: nodes.map((n) => n.id),
          rows: nodes.map((n) => n.data),
        },
        push,
      );
      this.off = typeof off === 'function' ? off : null;
    } catch (error) {
      console.error('gridnova: viewportSource.subscribe failed', error);
    }
  }

  private enqueue(changes: Array<Partial<T>>): void {
    const getRowId = this.g.opts.getRowId;
    if (!getRowId) return;
    for (const change of changes) {
      if (!change || typeof change !== 'object') continue;
      const id = getRowId(change as T);
      if (id === undefined || id === null || id === '') continue;
      const key = String(id);
      const merged = this.queue.get(key);
      if (merged) Object.assign(merged, change);
      else this.queue.set(key, { ...(change as Record<string, unknown>) });
    }
    if (this.queue.size && !this.frame) {
      const raf =
        typeof requestAnimationFrame === 'function'
          ? requestAnimationFrame
          : (fn: () => void) => setTimeout(fn, 16) as unknown as number;
      this.frame = raf(() => {
        this.frame = 0;
        this.flush();
      });
    }
  }

  /** Applies the pushed values gathered since the last frame. */
  flush(): void {
    const { g } = this;
    if (!this.queue.size || g.destroyed) return;
    // a row with an open editor keeps its values until the editor closes, so closing it
    // does not write the old value back over the new one
    const editing = new Set<string>();
    if (g.editing.rowSession) editing.add(g.editing.rowSession.node.id);
    if (g.editing.current) editing.add(g.editing.current.node.id);
    const update: Array<Partial<T>> = [];
    for (const [id, change] of this.queue) {
      if (editing.has(id)) continue;
      update.push(change as Partial<T>);
      this.queue.delete(id);
    }
    if (update.length) g.transactions.apply({ update }, {}, undefined, true);
  }

  private unsubscribe(): void {
    this.token++;
    const off = this.off;
    this.off = null;
    this.subscribed = '';
    if (off) {
      try {
        off();
      } catch (error) {
        console.error('gridnova: viewportSource unsubscribe failed', error);
      }
    }
  }

  /** A new source (or none): the next paint subscribes from scratch. */
  reset(): void {
    this.stop();
  }

  private stop(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.unsubscribe();
    this.seen = '';
    this.queue.clear();
  }

  dispose(): void {
    this.stop();
  }
}
