import type { ChangeSet, RowData, RowNode, RowState, SaveRow, TreeDataOptions } from '../types';
import type { Column } from './ColumnModel';
import { cloneRow, valuesEqual } from '../utils/value';
import { RowPipeline } from './rowPipeline/RowPipeline';
import type { ChangedRows, PipelineInput, PipelineResult } from './rowPipeline/types';

let autoId = 0;

/** A row read and written by key: tree fields, the parent id, values compared one by one. */
const fields = (row: unknown) => row as Record<string, unknown>;

/**
 * Owns the row data: node ids, tree structure and edit state (added / changed / deleted).
 * `compute` derives what is displayed: filter, sort, group, flatten.
 */
/** A row's place in the data: parent (none at the top) and index among its siblings. */
export interface RowPlace<T> {
  node: RowNode<T>;
  parent: RowNode<T> | undefined;
  index: number;
}

export class RowModel<T = RowData> {
  roots: RowNode<T>[] = [];
  private byId = new Map<string, RowNode<T>>();
  /** Group rows by id, kept with their open state from one pass to the next. */
  readonly groupCache = new Map<string, RowNode<T>>();
  private getRowId?: (row: T) => string | number;
  /** Tree data options (`configure`); null: flat rows. */
  tree: TreeDataOptions<T> | null = null;
  private treeDefaultExpanded: boolean | number = false;
  /**
   * Restored open rows (`setExpanded`): group and tree rows made from now on open when listed
   * and stay closed otherwise. Kept across new data, so a saved state survives a later load.
   */
  private openIds: Set<string> | null = null;
  /** Works out the rows shown: filter, sort, group, flatten. */
  readonly pipeline = new RowPipeline<T>(this);

  configure(
    getRowId: ((row: T) => string | number) | undefined,
    tree: TreeDataOptions<T> | boolean | undefined,
  ): void {
    this.getRowId = getRowId;
    if (tree) {
      this.tree = tree === true ? {} : tree;
      this.treeDefaultExpanded = this.tree.defaultExpanded ?? false;
    } else {
      this.tree = null;
    }
  }

  /** Forgets group rows (and their expanded state). */
  /**
   * Bumped by every change to rows or their values. The quick-filter narrowing below
   * reuses the last filtered rows only while this is unchanged.
   */
  private version = 0;
  /** Changes whenever rows or values change; lets views cache work per data state. */
  get dataVersion(): number {
    return this.version;
  }

  /** Call when row objects were changed outside the model (e.g. mutated in place). */
  touch(): void {
    this.version++;
  }

  /**
   * Tells the next pass that only the values of these rows changed since `dataVersion` was
   * `from` (call it after the change and its `touch`). When the pass before saw `from`
   * and nothing else changed since, a flat list moves just these rows: each is taken out,
   * tested against the filters again and put back by binary search. Otherwise the pass
   * runs in full as before.
   */
  noteChanged(change: Omit<ChangedRows<T>, 'to'>): void {
    this.pipeline.changed = { ...change, to: this.version };
  }

  clearGroupCache(): void {
    this.groupCache.clear();
  }

  /** Ids of the open group and tree rows. */
  expandedIds(): string[] {
    const out: string[] = [];
    for (const [id, g] of this.groupCache) if (g.expanded) out.push(id);
    for (const n of this.allNodes()) if (n.expanded && n.children?.length) out.push(n.id);
    return out;
  }

  /** Opens the listed group and tree rows and closes the others; `null` goes back to defaults. */
  setExpanded(ids: Set<string> | null): void {
    this.openIds = ids;
    this.groupCache.clear();
    if (ids) for (const n of this.allNodes()) if (n.children?.length) n.expanded = ids.has(n.id);
  }

  defaultOpen(id: string, level: number, def: boolean | number): boolean {
    if (this.openIds) return this.openIds.has(id);
    return def === true || (typeof def === 'number' && level < def);
  }

  /** Tree data whose parent rows show the totals of the rows below them. */
  get parentTotals(): boolean {
    return !!this.tree?.aggregateParents;
  }

  get isTree(): boolean {
    return !!this.tree;
  }

  private get childrenField(): string {
    return this.tree?.childrenField ?? 'children';
  }

  private makeNode(
    data: T,
    level: number,
    parent: RowNode<T> | undefined,
    state: RowNode['state'],
  ): RowNode<T> {
    let id = this.getRowId ? String(this.getRowId(data)) : '';
    if (!id || this.byId.has(id)) id = `r${++autoId}`;
    const expanded = this.defaultOpen(id, level, this.treeDefaultExpanded);
    const node: RowNode<T> = { id, data, state, level, parent, expanded, selected: false };
    this.byId.set(id, node);
    return node;
  }

  setData(rows: T[]): void {
    this.version++;
    // what was kept for pushes is for rows that are gone
    this.pipeline.columnTotals = null;
    this.pipeline.grouped = null;
    this.byId.clear();
    this.groupCache.clear();
    this.roots = this.build(rows, 'normal');
  }

  private build(rows: T[], state: RowNode['state']): RowNode<T>[] {
    const tree = this.tree;
    if (!tree) return rows.map((r) => this.makeNode(r, 0, undefined, state));

    if (tree.parentIdField) {
      const idField = tree.idField ?? 'id';
      const pf = tree.parentIdField;
      const nodes = rows.map((r) => this.makeNode(r, 0, undefined, state));
      const byKey = new Map<unknown, RowNode<T>>();
      nodes.forEach((n) => byKey.set(fields(n.data)[idField], n));
      const roots: RowNode<T>[] = [];
      for (const n of nodes) {
        const parent = byKey.get(fields(n.data)[pf]);
        if (parent && parent !== n) {
          n.parent = parent;
          (parent.children ??= []).push(n);
        } else roots.push(n);
      }
      const setLevel = (list: RowNode<T>[], level: number) => {
        for (const n of list) {
          n.level = level;
          n.expanded = this.defaultOpen(n.id, level, this.treeDefaultExpanded);
          if (n.children) setLevel(n.children, level + 1);
        }
      };
      setLevel(roots, 0);
      return roots;
    }

    const cf = this.childrenField;
    const walk = (list: T[], level: number, parent?: RowNode<T>): RowNode<T>[] =>
      list.map((r) => {
        const n = this.makeNode(r, level, parent, state);
        const kids = fields(r)[cf];
        if (Array.isArray(kids) && kids.length) n.children = walk(kids, level + 1, n);
        return n;
      });
    return walk(rows, 0);
  }

  /**
   * Nodes for rows from a data source. A row whose id is already known keeps its node:
   * changed rows keep their edits, other rows take the new data.
   */
  adopt(rows: T[]): RowNode<T>[] {
    this.version++;
    return rows.map((data) => {
      const id = this.getRowId ? String(this.getRowId(data)) : '';
      const known = id ? this.byId.get(id) : undefined;
      if (known && !known.loading) {
        if (known.state === 'normal') known.data = data;
        return known;
      }
      return this.makeNode(data, 0, undefined, 'normal');
    });
  }

  /** Sets the top-level nodes as they are (data source rows). */
  setRoots(nodes: RowNode<T>[]): void {
    this.version++;
    this.roots = nodes;
    this.byId.clear();
    for (const n of nodes) this.byId.set(n.id, n);
  }

  get(id: string): RowNode<T> | undefined {
    return this.byId.get(id) ?? this.groupCache.get(id);
  }

  /** Every data node, depth first. */
  allNodes(): RowNode<T>[] {
    const out: RowNode<T>[] = [];
    const walk = (list: RowNode<T>[]) => {
      for (const n of list) {
        out.push(n);
        if (n.children) walk(n.children);
      }
    };
    walk(this.roots);
    return out;
  }

  /** Current data in source order. Nested for tree data with a children field. */
  getData(includeDeleted = true): T[] {
    if (this.tree && !this.tree.parentIdField) {
      return this.roots.filter((n) => includeDeleted || n.state !== 'deleted').map((n) => n.data);
    }
    return this.allNodes()
      .filter((n) => includeDeleted || n.state !== 'deleted')
      .map((n) => n.data);
  }

  private siblings(node: RowNode<T>): RowNode<T>[] {
    return node.parent ? (node.parent.children ??= []) : this.roots;
  }

  /**
   * Adds rows as `added` (or `state`: `normal` for rows the server sent). Without `index`
   * they go to the end of the parent's children.
   */
  add(rows: T[], index?: number, parentId?: string, state: RowState = 'added'): RowNode<T>[] {
    this.version++;
    const parent = parentId ? this.byId.get(parentId) : undefined;
    const level = parent ? parent.level + 1 : 0;
    const nodes = this.build(rows, state);
    const setParent = (list: RowNode<T>[], lvl: number, p?: RowNode<T>) => {
      for (const n of list) {
        n.parent = p;
        n.level = lvl;
        if (n.children) setParent(n.children, lvl + 1, n);
      }
    };
    setParent(nodes, level, parent);
    const list = parent ? (parent.children ??= []) : this.roots;
    const at = index === undefined || index < 0 || index > list.length ? list.length : index;
    list.splice(at, 0, ...nodes);
    if (parent) {
      // the user's new rows show; the server's do not open the user's tree
      if (state === 'added') parent.expanded = true;
      this.syncTreeData(parent);
    }
    if (this.tree?.parentIdField && parent) {
      const idField = this.tree.idField ?? 'id';
      for (const n of nodes) fields(n.data)[this.tree.parentIdField] = fields(parent.data)[idField];
    }
    return nodes;
  }

  /** Keeps a nested `children` array in step with the node tree. */
  private syncTreeData(parent: RowNode<T>): void {
    if (!this.tree || this.tree.parentIdField) return;
    fields(parent.data)[this.childrenField] = (parent.children ?? []).map((c) => c.data);
  }

  /** Inserts nodes back at given positions (used by undo). */
  restore(entries: Array<{ node: RowNode<T>; index: number }>): void {
    this.version++;
    for (const { node, index } of [...entries].sort((a, b) => a.index - b.index)) {
      const list = this.siblings(node);
      list.splice(Math.min(index, list.length), 0, node);
      this.register(node);
      if (node.parent) this.syncTreeData(node.parent);
    }
  }

  private register(node: RowNode<T>): void {
    this.byId.set(node.id, node);
    node.children?.forEach((c) => this.register(c));
  }

  private unregister(node: RowNode<T>): void {
    this.byId.delete(node.id);
    node.children?.forEach((c) => this.unregister(c));
  }

  /** Removes nodes from the data. Returns where they were, for undo. */
  remove(nodes: RowNode<T>[]): Array<{ node: RowNode<T>; index: number }> {
    this.version++;
    const out: Array<{ node: RowNode<T>; index: number }> = [];
    for (const node of nodes) {
      const list = this.siblings(node);
      const index = list.indexOf(node);
      if (index < 0) continue;
      list.splice(index, 1);
      this.unregister(node);
      if (node.parent) this.syncTreeData(node.parent);
      out.push({ node, index });
    }
    return out;
  }

  /** Marks rows deleted. Rows that were added and never saved are removed instead. */
  markDeleted(nodes: RowNode<T>[]): {
    marked: RowNode<T>[];
    removed: Array<{ node: RowNode<T>; index: number }>;
  } {
    this.version++;
    const marked: RowNode<T>[] = [];
    const toRemove: RowNode<T>[] = [];
    const visit = (n: RowNode<T>) => {
      if (n.group) return;
      if (n.state === 'added') toRemove.push(n);
      else if (n.state !== 'deleted') {
        n.stateBeforeDelete = n.state;
        n.state = 'deleted';
        marked.push(n);
        n.children?.forEach(visit);
      }
    };
    nodes.forEach(visit);
    const removed = this.remove(toRemove.filter((n) => !toRemove.includes(n.parent as RowNode<T>)));
    return { marked, removed };
  }

  unmarkDeleted(nodes: RowNode<T>[]): void {
    this.version++;
    for (const n of nodes) {
      if (n.state !== 'deleted') continue;
      n.state = n.stateBeforeDelete ?? 'normal';
      n.stateBeforeDelete = undefined;
    }
  }

  // ---------------------------------------------------------------- moving rows

  /** Where a node sits: its parent (none at the top) and its index among its siblings. */
  positionOf(node: RowNode<T>): RowPlace<T> {
    return { node, parent: node.parent, index: this.siblings(node).indexOf(node) };
  }

  /**
   * Moves rows before or after `target`, or into it as its last children (tree data).
   * Rows inside other moved rows go along with them. Returns where the rows were and where
   * they went, for undo.
   */
  move(
    nodes: RowNode<T>[],
    target: RowNode<T>,
    position: 'before' | 'after' | 'inside',
  ): { from: RowPlace<T>[]; to: RowPlace<T>[] } {
    this.version++;
    const moving = new Set(nodes);
    const top = nodes.filter((n) => {
      for (let p = n.parent; p; p = p.parent) if (moving.has(p)) return false;
      return true;
    });
    const from = top.map((n) => this.positionOf(n));
    for (const n of top) this.detach(n);
    const parent = position === 'inside' ? target : target.parent;
    const list = parent ? (parent.children ??= []) : this.roots;
    let at =
      position === 'inside' ? list.length : list.indexOf(target) + (position === 'after' ? 1 : 0);
    if (at < 0) at = list.length;
    const to: RowPlace<T>[] = [];
    for (const n of top) {
      this.attach(n, parent, at);
      to.push({ node: n, parent, index: at++ });
    }
    if (position === 'inside') target.expanded = true;
    return { from, to };
  }

  /** Puts rows back at recorded places (undo / redo of a move). */
  place(places: RowPlace<T>[]): void {
    this.version++;
    for (const p of places) this.detach(p.node);
    for (const p of [...places].sort((a, b) => a.index - b.index))
      this.attach(p.node, p.parent, p.index);
  }

  private detach(node: RowNode<T>): void {
    const list = this.siblings(node);
    const i = list.indexOf(node);
    if (i >= 0) list.splice(i, 1);
    if (node.parent) this.syncTreeData(node.parent);
  }

  private attach(node: RowNode<T>, parent: RowNode<T> | undefined, index: number): void {
    const list = parent ? (parent.children ??= []) : this.roots;
    list.splice(Math.max(0, Math.min(index, list.length)), 0, node);
    const parentChanged = node.parent !== parent;
    node.parent = parent;
    const setLevel = (n: RowNode<T>, level: number) => {
      n.level = level;
      n.children?.forEach((c) => setLevel(c, level + 1));
    };
    setLevel(node, parent ? parent.level + 1 : 0);
    if (parent) this.syncTreeData(parent);
    const pf = this.tree?.parentIdField;
    if (pf && parentChanged) {
      // flat tree data keeps the parent in a field: that is a change to save
      const idField = this.tree?.idField ?? 'id';
      const value = parent ? fields(parent.data)[idField] : null;
      if (fields(node.data)[pf] !== value) {
        if (node.state === 'normal') {
          node.original = cloneRow(node.data);
          node.state = 'changed';
        }
        fields(node.data)[pf] = value;
      }
    }
  }

  /** Sets a value and updates the row state. Returns the previous value. */
  setValue(node: RowNode<T>, col: Column<T>, value: unknown): unknown {
    this.version++;
    // a typed formula compares as its text: writing its result over it is a change
    const old = col.getStored(node.data);
    if (valuesEqual(old, value)) return old;
    if (node.state === 'normal') {
      node.original = cloneRow(node.data);
      node.state = 'changed';
    }
    col.setValue(node.data, value);
    // again after the write: reading the old value above may have cached formula results
    this.version++;
    if (node.conflicts) {
      // the user wrote the cell again: their new value settles it
      delete node.conflicts[col.colId];
      if (!Object.keys(node.conflicts).length) node.conflicts = undefined;
    }
    if (node.state === 'changed' && node.original && rowsEqual(node.data, node.original)) {
      node.state = 'normal';
      node.original = undefined;
    }
    return old;
  }

  getChanges(): ChangeSet<T> {
    const out: ChangeSet<T> = { added: [], changed: [], deleted: [] };
    for (const n of this.allNodes()) {
      if (n.state === 'added') out.added.push(n.data);
      else if (n.state === 'changed') out.changed.push(n.data);
      else if (n.state === 'deleted') out.deleted.push(n.original ?? n.data);
    }
    return out;
  }

  /** Changed rows as one list with a `_status` of I, U or D. */
  getSaveData(): SaveRow<T>[] {
    const code = { added: 'I', changed: 'U', deleted: 'D' } as const;
    return this.allNodes()
      .filter((n) => n.state !== 'normal')
      .map((n) => ({ ...fields(n.data), _status: code[n.state as 'added'] }) as SaveRow<T>);
  }

  hasChanges(): boolean {
    return this.allNodes().some((n) => n.state !== 'normal');
  }

  /** Accepts all changes: deleted rows go away, the rest become `normal`. */
  commit(): void {
    this.version++;
    const deleted = this.allNodes().filter((n) => n.state === 'deleted');
    this.remove(deleted.filter((n) => !deleted.includes(n.parent as RowNode<T>)));
    for (const n of this.allNodes()) {
      n.state = 'normal';
      n.original = undefined;
      n.stateBeforeDelete = undefined;
      n.errors = undefined;
      n.conflicts = undefined;
    }
  }

  /** Throws away all changes since the last commit. */
  revert(): void {
    this.version++;
    const added = this.allNodes().filter((n) => n.state === 'added');
    this.remove(added.filter((n) => !added.includes(n.parent as RowNode<T>)));
    for (const n of this.allNodes()) {
      if (n.state === 'deleted') n.state = n.stateBeforeDelete ?? 'normal';
      if (n.original) {
        const data = fields(n.data);
        for (const k of Object.keys(data)) if (!(k in fields(n.original))) delete data[k];
        Object.assign(data, cloneRow(n.original));
      }
      n.state = 'normal';
      n.original = undefined;
      n.stateBeforeDelete = undefined;
      n.errors = undefined;
      n.conflicts = undefined;
    }
  }

  // ---------------------------------------------------------------- pipeline

  compute(input: PipelineInput<T>): PipelineResult<T> {
    return this.pipeline.compute(input);
  }
}

export function rowsEqual(a: unknown, b: unknown): boolean {
  if (valuesEqual(a, b)) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (a instanceof Date || b instanceof Date) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) if (!rowsEqual(fields(a)[k], fields(b)[k])) return false;
  return true;
}
