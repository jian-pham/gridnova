import type { DataSourceParams, DataSourceResult, RowNode } from '../types';
import type { Column } from '../model/ColumnModel';
import type { GridCore } from '../core/GridCore';
import { isBlank } from '../utils/value';

interface Block<T> {
  nodes: RowNode<T>[];
  /** Last time the block was on screen, for dropping the oldest blocks first. */
  used: number;
}

/**
 * The rows of one level: the top level, or the children of one open group.
 * Loaded in blocks; the rest are placeholders.
 */
interface Store<T> {
  /** The group these rows belong to; none for the top level. */
  parent?: RowNode<T>;
  /** Keys of the groups above, from the top. Empty for the top level. */
  keys: unknown[];
  /** `keys.length`. Below `groupBy.length` the rows are groups, else data rows. */
  level: number;
  /** Tree data: the id of the row whose children these are. */
  parentId?: string;
  blocks: Map<number, Block<T>>;
  pending: Map<number, AbortController>;
  failed: Set<number>;
  /** Total rows, once known. */
  rowCount: number | null;
  /** Rows known to exist while the total is unknown. */
  seen: number;
}

/** A run of `rows` that comes from one store: rows [start, start + to - from) = store [from, to). */
interface Segment<T> {
  start: number;
  store: Store<T>;
  from: number;
  to: number;
}

/**
 * Server-side rows (`dataSource`): loads blocks of rows as they scroll into view, with the
 * sort, filters and quick filter sent to the server. Rows not loaded yet show as placeholders.
 *
 * With `groupBy` the server sends group rows level by level: opening a group loads its
 * children (subgroups, or data rows at the last level) the same way.
 *
 * Loaded data rows are normal nodes in the row model, so editing, undo, change tracking and
 * save work on them. Changed rows are kept across reloads until they are saved or reverted.
 */
export class ServerRows<T> {
  /** Rows in display order: rows added on the client first, then the server's rows. */
  rows: RowNode<T>[] = [];
  /** Data rows in `rows` (not groups or placeholders), with the added ones. */
  leaves: RowNode<T>[] = [];
  totals: Record<string, unknown> = {};
  /** Row numbers for `rows`: position among its level's data rows, 0 for groups. */
  rowNumbers: number[] = [];

  /** Stands in for every row that has not loaded yet. Never selected or edited. */
  readonly placeholder: RowNode<T> = {
    id: '__loading',
    data: {} as T,
    state: 'normal',
    level: 0,
    expanded: false,
    selected: false,
    loading: true,
  };

  private root: Store<T> = this.newStore([]);
  /** Child stores of groups, by group id. Kept while the group is out of memory. */
  private stores = new Map<string, Store<T>>();
  /** Group rows by id, so a group keeps its open state when it loads again. */
  private groups = new Map<string, RowNode<T>>();
  /** Groups to open when they load (a restored state), instead of `groupDefaultExpanded`. */
  private openIds: Set<string> | null = null;
  private segments: Segment<T>[] = [];
  private queue: Array<{ store: Store<T>; b: number }> = [];
  private requests = 0;
  /** Bumped by every reset: answers to older requests are dropped. */
  private generation = 0;
  /** The query the cache was loaded with. */
  private key: string | null = null;
  private groupKey = '';
  private redrawWhenEdited = false;

  constructor(private readonly g: GridCore<T>) {
    const after = () => {
      if (!this.redrawWhenEdited) return;
      this.redrawWhenEdited = false;
      queueMicrotask(() => this.redraw());
    };
    g.events.on('editStop', after);
    g.events.on('rowEditStop', after);
  }

  get active(): boolean {
    return !!this.g.opts.dataSource;
  }

  private get blockSize(): number {
    return Math.max(1, this.g.opts.serverBlockSize ?? 100);
  }

  /** The grouped columns. The server gets their ids. */
  get groupCols(): Column<T>[] {
    const { columns, opts } = this.g;
    return opts.groupBy
      .map((id) => columns.get(id) ?? columns.all.find((c) => c.field === id))
      .filter((c): c is Column<T> => !!c);
  }

  /**
   * Tree data from the server: `treeData` with `isParent`, no grouping or pivot. Rows that
   * can open load their children with `parentId`.
   */
  get isTree(): boolean {
    const t = this.g.opts.treeData;
    return (
      this.active &&
      !!t &&
      typeof t === 'object' &&
      !!t.isParent &&
      !this.g.opts.groupBy.length &&
      !this.g.pivot.active
    );
  }

  private newStore(keys: unknown[], parent?: RowNode<T>, level = keys.length): Store<T> {
    return {
      parent,
      keys,
      level,
      blocks: new Map(),
      pending: new Map(),
      failed: new Set(),
      rowCount: null,
      seen: 0,
    };
  }

  private allStores(): Store<T>[] {
    return [this.root, ...this.stores.values()];
  }

  /** Called by the view before each render: reloads when the query changed. */
  sync(): void {
    const { state } = this.g;
    const groupBy = this.groupCols.map((c) => c.colId).join('\u0000');
    const pivot = this.g.pivot.serverParams();
    const key = JSON.stringify([
      state.sort,
      state.filter,
      state.quickFilter,
      state.advancedFilter,
      groupBy,
      pivot,
    ]);
    if (key !== this.key) {
      this.key = key;
      // another grouping has other groups: forget which were open
      if (groupBy !== this.groupKey) this.groups.clear();
      this.groupKey = groupBy;
      this.reset();
    }
    this.rebuild();
  }

  /** Loads every level again, keeping open groups, row counts and the scroll position. */
  refresh(): void {
    this.generation++;
    this.requests = 0;
    for (const store of this.allStores()) {
      for (const c of store.pending.values()) c.abort();
      store.pending.clear();
      store.blocks.clear();
      store.failed.clear();
    }
    this.g.frame.setStatus(null);
    this.queue = [{ store: this.root, b: 0 }];
    queueMicrotask(() => this.pump());
    this.redraw();
  }

  /** A new query: every level starts over. */
  private reset(): void {
    this.generation++;
    this.requests = 0;
    for (const store of this.allStores()) for (const c of store.pending.values()) c.abort();
    this.root = this.newStore([]);
    this.stores.clear();
    this.queue = [{ store: this.root, b: 0 }];
    this.totals = {};
    this.g.frame.setStatus(null);
    queueMicrotask(() => this.pump());
  }

  private count(store: Store<T>): number {
    return store.rowCount ?? store.seen + this.blockSize;
  }

  /** Builds `rows` from the added rows and every open level, with placeholders. */
  private rebuild(): void {
    const { g } = this;
    const added = g.rows.roots.filter((n) => n.state === 'added');
    const rows: RowNode<T>[] = [...added];
    const numbers: number[] = added.map(() => 0);
    const leaves: RowNode<T>[] = [...added];
    const segments: Segment<T>[] = [];
    const size = this.blockSize;
    const dataLevel = this.groupCols.length;
    const tree = this.isTree;

    const walk = (store: Store<T>) => {
      const count = this.count(store);
      const numbered = store.level >= dataLevel;
      let runStart = rows.length;
      let runFrom = 0;
      for (let b = 0; b * size < count; b++) {
        const block = store.blocks.get(b);
        const end = Math.min(count, (b + 1) * size);
        if (!block) {
          for (let i = b * size; i < end; i++) {
            rows.push(this.placeholder);
            numbers.push(numbered ? i + 1 : 0);
          }
          continue;
        }
        for (let i = b * size; i < end; i++) {
          const node = block.nodes[i - b * size] ?? this.placeholder;
          rows.push(node);
          numbers.push(numbered ? i + 1 : 0);
          if (node.loading) continue;
          if (!node.group) {
            leaves.push(node);
            // a tree row that is open: its children follow it
            if (!tree || !node.expanded || !g.canOpen(node)) continue;
          }
          if (!node.expanded) continue;
          segments.push({ start: runStart, store, from: runFrom, to: i + 1 });
          walk(this.storeOf(node));
          runStart = rows.length;
          runFrom = i + 1;
        }
      }
      segments.push({ start: runStart, store, from: runFrom, to: count });
    };
    walk(this.root);

    // rows changed on the client stay in the model (for save) even when not loaded
    const inView = new Set(leaves);
    const kept = g.rows.roots.filter(
      (n) => n.state !== 'normal' && n.state !== 'added' && !inView.has(n),
    );
    g.rows.setRoots([...leaves, ...kept]);
    this.rows = rows;
    this.rowNumbers = numbers;
    this.leaves = leaves;
    this.segments = segments;
  }

  /** The child store of an open group, made on first use. */
  private storeOf(node: RowNode<T>): Store<T> {
    let store = this.stores.get(node.id);
    if (!store && !node.group) {
      // tree data: the children of an open row
      store = this.newStore([], node, node.level + 1);
      store.parentId = node.id;
      const count = this.g.opts.getChildCount?.(node.data);
      if (typeof count === 'number' && count >= 0) store.rowCount = count;
      this.stores.set(node.id, store);
    }
    if (!store) {
      const keys: unknown[] = [];
      for (let n: RowNode<T> | undefined = node; n?.group; n = n.parent) keys.unshift(n.group.key);
      store = this.newStore(keys, node);
      // the server's child count sizes the scrollbar of the last level before the rows come
      const count = node.group?.leafCount ?? -1;
      if (store.level === this.groupCols.length && count >= 0) store.rowCount = count;
      this.stores.set(node.id, store);
    }
    return store;
  }

  /** The rows on screen are [first, last) of `rows`: loads the blocks they need. */
  want(first: number, last: number): void {
    if (!this.active) return;
    const size = this.blockSize;
    const now = Date.now();
    const missing: Array<{ store: Store<T>; b: number }> = [];
    for (const seg of this.segments) {
      const length = seg.to - seg.from;
      if (seg.start + length <= first || seg.start >= last) continue;
      const from = seg.from + Math.max(0, first - seg.start);
      const to = seg.from + Math.min(length, last - seg.start);
      for (let b = Math.floor(from / size); b * size < to; b++) {
        const block = seg.store.blocks.get(b);
        if (block) block.used = now;
        else if (!seg.store.pending.has(b) && !seg.store.failed.has(b))
          missing.push({ store: seg.store, b });
      }
    }
    // what is on screen now goes first; blocks scrolled past are not loaded any more
    this.queue = missing;
    this.pump();
  }

  private pump(): void {
    const max = Math.max(1, this.g.opts.serverMaxRequests ?? 2);
    while (this.requests < max && this.queue.length) {
      const { store, b } = this.queue.shift()!;
      if (!store.blocks.has(b) && !store.pending.has(b)) this.load(store, b);
    }
  }

  private load(store: Store<T>, b: number): void {
    const { g } = this;
    const source = g.opts.dataSource;
    if (!source || g.destroyed) return;
    const size = this.blockSize;
    const generation = this.generation;
    const control = new AbortController();
    store.pending.set(b, control);
    this.requests++;
    const params: DataSourceParams = {
      startRow: b * size,
      endRow: (b + 1) * size,
      sort: g.state.sort.map((s) => ({ ...s })),
      filter: structuredClone(g.state.filter),
      quickFilter: g.state.quickFilter,
      groupBy: this.groupCols.map((c) => c.colId),
      groupKeys: [...store.keys],
      signal: control.signal,
    };
    if (store.parentId !== undefined) params.parentId = store.parentId;
    if (g.state.advancedFilter) params.advancedFilter = structuredClone(g.state.advancedFilter);
    const pivot = g.pivot.serverParams();
    if (pivot) params.pivot = pivot;
    const done = () => {
      // a block asked for again (refreshChildren) has a new request in its place
      if (store.pending.get(b) === control) store.pending.delete(b);
      this.requests = Math.max(0, this.requests - 1);
    };
    Promise.resolve()
      // a request already overtaken by a new query is never sent
      .then(() =>
        control.signal.aborted ? Promise.reject(control.signal.reason) : source.getRows(params),
      )
      .then(
        (result) => {
          if (generation !== this.generation || g.destroyed) return;
          done();
          if (control.signal.aborted) return;
          this.receive(store, b, result);
        },
        (error: unknown) => {
          if (generation !== this.generation || g.destroyed) return;
          done();
          if (control.signal.aborted) return;
          store.failed.add(b);
          g.frame.setStatus(g.text('serverError'));
          g.events.emit('rowsLoadError', {
            startRow: params.startRow,
            endRow: params.endRow,
            groupKeys: params.groupKeys,
            ...(store.parentId !== undefined ? { parentId: store.parentId } : {}),
            error,
          });
        },
      )
      .finally(() => {
        if (generation === this.generation) this.pump();
      });
  }

  private receive(store: Store<T>, b: number, result: DataSourceResult<T>): void {
    const { g } = this;
    const size = this.blockSize;
    const start = b * size;
    const data = (result.rows ?? []).slice(0, size);
    const groupCols = this.groupCols;
    let nodes: RowNode<T>[];
    if (store.level < groupCols.length) {
      nodes = data.map((row) => this.groupNode(store, row, groupCols[store.level]));
    } else if (g.pivot.active) {
      nodes = data.map((row) => g.pivot.serverNode(row, store.level));
    } else {
      nodes = g.rows.adopt(data);
      for (const n of nodes) n.level = store.level;
    }
    if (result.pivotKeys && store === this.root) g.pivot.receiveKeys(result.pivotKeys);
    store.blocks.set(b, { nodes, used: Date.now() });
    if (typeof result.rowCount === 'number') store.rowCount = Math.max(0, result.rowCount);
    else if (data.length < size) store.rowCount = start + data.length;
    else store.seen = Math.max(store.seen, start + data.length);
    if (result.totals && store === this.root) this.totals = { ...result.totals };
    this.evict();
    g.frame.setStatus(null);
    this.redraw();
    g.events.emit('rowsLoaded', {
      startRow: start,
      endRow: start + data.length,
      rowCount: store.rowCount,
      groupKeys: [...store.keys],
      ...(store.parentId !== undefined ? { parentId: store.parentId } : {}),
    });
  }

  /** The node of a group row from the server: its key, count and totals. */
  private groupNode(store: Store<T>, row: T, col: Column<T>): RowNode<T> {
    const { g } = this;
    const key = col.getValue(row);
    const id = `__sgroup:${JSON.stringify([...store.keys, key])}`;
    let node = this.groups.get(id);
    if (!node) {
      const def = g.opts.groupDefaultExpanded;
      const expanded = this.openIds
        ? this.openIds.has(id)
        : def === true || (typeof def === 'number' && store.level < def);
      node = { id, data: row, state: 'normal', level: store.level, expanded, selected: false };
      this.groups.set(id, node);
    }
    node.data = row;
    node.level = store.level;
    node.parent = store.parent;
    const aggregates: Record<string, unknown> = {};
    for (const c of g.columns.all) {
      if (!c.def.aggregate) continue;
      // the server's total under the column id wins over a valueGetter (qty × avg price ≠ sum)
      const own = (row as Record<string, unknown>)[c.colId];
      aggregates[c.colId] = own !== undefined ? own : c.getValue(row);
    }
    const count = g.opts.getChildCount?.(row);
    node.group = {
      field: col.field ?? col.colId,
      colId: col.colId,
      key,
      label: isBlank(key) ? '(blank)' : col.format(key, { value: key } as never, g.opts.locale),
      leafCount: typeof count === 'number' ? count : -1,
      leaves: [],
      aggregates,
    };
    return node;
  }

  /** A group row by id (for `toggleNode('id')`). */
  group(id: string): RowNode<T> | undefined {
    return this.groups.get(id);
  }

  /** Ids of the open groups that have loaded, and of open tree rows. */
  expandedIds(): string[] {
    const out = [...this.groups.values()].filter((n) => n.expanded).map((n) => n.id);
    for (const [id, store] of this.stores) {
      if (store.parentId !== undefined && this.g.rows.get(id)?.expanded) out.push(id);
    }
    return out;
  }

  /**
   * Loads the children of an open group or tree row again (`refreshChildren`), and forgets
   * the levels below it. False when the row has no loaded children.
   */
  refreshChildren(id: string): boolean {
    const store = this.stores.get(id);
    if (!store) return false;
    const drop = (s: Store<T>) => {
      for (const c of s.pending.values()) c.abort();
      s.pending.clear();
      for (const block of s.blocks.values())
        for (const n of block.nodes) {
          const child = this.stores.get(n.id);
          if (child && child !== s) {
            drop(child);
            this.stores.delete(n.id);
          }
        }
      s.blocks.clear();
      s.failed.clear();
    };
    drop(store);
    store.rowCount = null;
    store.seen = 0;
    this.redraw();
    return true;
  }

  /** Opens the listed groups (also ones that load later) and closes the others. */
  setExpanded(ids: Set<string> | null): void {
    this.openIds = ids;
    if (ids) for (const n of this.groups.values()) n.expanded = ids.has(n.id);
  }

  /** `expandAll()` / `collapseAll()`: every loaded group, and the default for new ones. */
  setAllExpanded(expanded: boolean): void {
    this.openIds = null;
    for (const n of this.groups.values()) n.expanded = expanded;
  }

  /** Drops the blocks seen longest ago once there are more than `serverMaxBlocks`. */
  private evict(): void {
    const max = Math.max(1, this.g.opts.serverMaxBlocks ?? 100);
    const all: Array<{ store: Store<T>; b: number; used: number }> = [];
    for (const store of this.allStores())
      for (const [b, block] of store.blocks) all.push({ store, b, used: block.used });
    if (all.length <= max) return;
    all.sort((a, b) => a.used - b.used);
    for (const { store, b } of all.slice(0, all.length - max)) store.blocks.delete(b);
  }

  /** Shows newly loaded rows. Waits while a cell is being edited. */
  private redraw(): void {
    const { g } = this;
    if (g.destroyed || !g.started) return;
    if (g.editing.current) {
      this.redrawWhenEdited = true;
      return;
    }
    g.view.compute();
    g.renderer.redrawBody();
  }

  /** A new or no data source: the next render loads from scratch. */
  forget(): void {
    this.key = null;
    this.groups.clear();
    this.totals = {};
    if (!this.active) this.dispose();
  }

  dispose(): void {
    this.generation++;
    for (const store of this.allStores()) for (const c of store.pending.values()) c.abort();
    this.queue = [];
    this.requests = 0;
  }
}
