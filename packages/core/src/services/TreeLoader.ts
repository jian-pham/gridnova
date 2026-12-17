import type { RowNode, TreeDataOptions } from '../types';
import type { GridCore } from '../core/GridCore';

/**
 * Lazy tree children (`treeData.getChildren`): loads a row's children when it opens, shows a
 * loading row and, on failure, an error row with a retry button under it. The children are
 * the server's rows, not the user's changes: no row states, no undo step.
 */
export class TreeLoader<T> {
  private pending = new Map<RowNode<T>, AbortController>();
  /** Loading and error rows, one per parent, kept so a parent shows the same node each pass. */
  private stand = new Map<RowNode<T>, RowNode<T>>();
  /** `expandAll()` is in force: rows that load open too, until `collapseAll()` or new data. */
  allOpen = false;

  constructor(private readonly g: GridCore<T>) {}

  private get options(): TreeDataOptions<T> | null {
    const t = this.g.opts.treeData;
    return t && typeof t === 'object' ? t : null;
  }

  /** Lazy children are on: tree data with `getChildren`, rows in memory. */
  get active(): boolean {
    return !!this.options?.getChildren && !this.g.server.active;
  }

  /** The row says it has children (`isParent`) that the grid does not have yet. */
  needsLoad(node: RowNode<T>): boolean {
    if (!this.active || node.group || node.loading || node.children?.length) return false;
    if (node.childrenState) return false;
    return !!this.options?.isParent?.(node.data);
  }

  /** The loading or error row shown under an open parent, if any. */
  standIn(node: RowNode<T>): RowNode<T> | undefined {
    if (node.childrenState !== 'loading' && node.childrenState !== 'error') return undefined;
    let row = this.stand.get(node);
    if (!row) {
      row = {
        id: `${node.id}/__children`,
        data: {} as T,
        state: 'normal',
        level: node.level + 1,
        parent: node,
        expanded: false,
        selected: false,
        loading: true,
      };
      this.stand.set(node, row);
    }
    row.level = node.level + 1;
    return row;
  }

  /** Loads (or loads again) a row's children. */
  load(node: RowNode<T>): void {
    const { g } = this;
    const get = this.options?.getChildren;
    if (!get || g.destroyed || node.group || node.loading) return;
    this.pending.get(node)?.abort();
    const control = new AbortController();
    this.pending.set(node, control);
    node.childrenState = 'loading';
    this.later();
    Promise.resolve()
      .then(() => get(node.data, { node, signal: control.signal }))
      .then(
        (rows) => {
          if (control.signal.aborted || g.destroyed) return;
          this.pending.delete(node);
          this.stand.delete(node);
          const children = this.replace(node, Array.isArray(rows) ? rows : []);
          node.childrenState = 'loaded';
          g.renderer.refresh();
          g.events.emit('childrenLoaded', { node, children });
        },
        (error: unknown) => {
          if (control.signal.aborted || g.destroyed) return;
          this.pending.delete(node);
          node.childrenState = 'error';
          g.renderer.refresh();
          g.events.emit('childrenLoadError', { node, error });
        },
      );
  }

  /** Puts the loaded rows in place of the row's earlier children. */
  private replace(node: RowNode<T>, rows: T[]): RowNode<T>[] {
    const { g } = this;
    const old = node.children ? [...node.children] : [];
    if (old.length) {
      const gone = new Set<RowNode<T>>();
      const collect = (n: RowNode<T>) => {
        gone.add(n);
        n.children?.forEach(collect);
      };
      old.forEach(collect);
      g.rows.remove(old);
      for (const n of gone) {
        n.selected = false;
        this.forget(n);
      }
      g.history.forget(gone);
    }
    const added = rows.length ? g.rows.add(rows, undefined, node.id, 'normal') : [];
    // after expandAll() the new rows open as well (and load at the next pass)
    if (this.allOpen) for (const n of added) if (this.needsLoad(n)) n.expanded = true;
    g.view.forgetText();
    return added;
  }

  /** Loads the open rows whose children are wanted and not there (default-open rows). */
  loadOpen(rows: RowNode<T>[]): void {
    if (!this.active) return;
    for (const n of rows) if (n.expanded && this.needsLoad(n)) this.load(n);
  }

  /** `refreshChildren(id)`: loads the row's children again. */
  refresh(node: RowNode<T>): void {
    if (!this.active) return;
    node.expanded = true;
    this.load(node);
  }

  /** Drops what is kept for a row that went away. */
  private forget(node: RowNode<T>): void {
    this.pending.get(node)?.abort();
    this.pending.delete(node);
    this.stand.delete(node);
  }

  /** New data: every request is dropped. */
  reset(): void {
    this.allOpen = false;
    for (const c of this.pending.values()) c.abort();
    this.pending.clear();
    this.stand.clear();
  }

  dispose(): void {
    this.reset();
  }

  private scheduled = false;

  /** Redraws after the current pass (load may start while the rows are being computed). */
  private later(): void {
    if (this.scheduled) return;
    this.scheduled = true;
    queueMicrotask(() => {
      this.scheduled = false;
      if (!this.g.destroyed && this.g.started) this.g.renderer.refresh();
    });
  }
}
