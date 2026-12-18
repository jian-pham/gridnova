/* eslint-disable @typescript-eslint/no-explicit-any */
import type {
  AdvancedFilter,
  AggregateContext,
  AggregateFn,
  ChangeSet,
  FilterModel,
  GroupInfo,
  RowData,
  RowNode,
  RowState,
  SaveRow,
  SortItem,
  TreeDataOptions,
} from '../types';
import type { Column, ColumnModel } from './ColumnModel';
import { ColumnTotals, computeAggregates } from './aggregate';
import { matches, matchesAdvanced, pruneAdvanced } from './filter';
import { cloneRow, compareValues, isBlank, valuesEqual } from '../utils/value';
import { compareNodes, numberLike, sortNodes, sortOrder, type SortMode, type Sorter } from './sort';

/** More changed rows than this and a push sorts all rows again: each moved row costs a few copies of the list. */
export const MOVE_LIMIT = 64;

/**
 * Rows whose values alone changed (`noteChanged`): the next pass may move just them instead
 * of filtering and sorting every row again.
 */
export interface ChangedRows<T> {
  nodes: Set<RowNode<T>>;
  /** `dataVersion` before the change, and after it. */
  from: number;
  to: number;
  /** The rows' data before the change (shallow copies), to find where they were. */
  before?: Map<RowNode<T>, T>;
}

/** What `moveChanged` leaves: the filtered and sorted lists, and the changed rows' places. */
interface MovedRows<T> {
  source: RowNode<T>[];
  data: RowNode<T>[];
  /** Each `source` row's index in `roots`; null: `source` is all roots, in order. */
  idx: number[] | null;
  /** The changed rows that were or are in `source`: index in `roots`, counted in totals now. */
  counted: Array<{ node: RowNode<T>; index: number; counted: boolean }>;
}

/** Rows that passed a flat filter pass, with their indexes in `roots` (null: all roots, in order). */
interface Passed<T> {
  key: string;
  quick: string[];
  passed: RowNode<T>[];
  idx: number[] | null;
}

/** The last flat sort. `data` is `source` sorted; `dataIdx` each row's index in `roots`. */
interface Sorted<T> {
  key: string;
  source: RowNode<T>[];
  data: RowNode<T>[];
  /** Positions into `source` in sorted order; null when not sorted (`data` is `source`). */
  order: Uint32Array | null;
  modes: SortMode[];
  dataIdx?: number[];
}

/**
 * `list` without the items at `drop` (positions, ascending) and with each `add` value put in
 * before the item at its `at` (positions into `list`, ascending; equal ones in order). Built
 * from slices: one copy of the list, where a splice per row would move it each time.
 */
function rebuild<V>(list: V[], drop: number[], add: Array<{ at: number; value: V }>): V[] {
  const parts: V[][] = [];
  let from = 0;
  let d = 0;
  let a = 0;
  while (d < drop.length || a < add.length) {
    const nextDrop = d < drop.length ? drop[d] : Infinity;
    const nextAdd = a < add.length ? add[a].at : Infinity;
    if (nextAdd <= nextDrop) {
      parts.push(list.slice(from, nextAdd), [add[a++].value]);
      from = nextAdd;
    } else {
      parts.push(list.slice(from, nextDrop));
      from = nextDrop + 1;
      d++;
    }
  }
  parts.push(list.slice(from));
  return ([] as V[]).concat(...parts);
}

/** The first index in an ascending list not below `value`. */
function lowerBound(list: number[], value: number): number {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (list[mid] < value) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** What a custom aggregate is told about the grand total: no group. */
const grandContext = (): AggregateContext => ({ groupColIds: [], groupKeys: [] });

/** What a custom aggregate is told about a group at `depth`: its columns and their values. */
function groupContext<T>(
  groupCols: Column<T>[],
  depth: number,
  nodes: RowNode<T>[],
): AggregateContext {
  const cols = groupCols.slice(0, depth + 1);
  const first = nodes[0]?.data;
  return {
    groupColIds: cols.map((c) => c.colId),
    groupKeys: cols.map((c) => (first === undefined ? undefined : c.read(first))),
  };
}

export interface PipelineInput<T> {
  columns: ColumnModel<T>;
  sort: SortItem[];
  filter: FilterModel;
  quickFilter: string;
  /** Cross-column filter: rows must pass it too. Conditions on unknown columns are ignored. */
  advancedFilter?: AdvancedFilter | null;
  groupBy: string[];
  groupDefaultExpanded: boolean | number;
  /** With group by, filters on aggregated columns test each group's aggregate. */
  groupAggFiltering?: boolean;
  /** With group by, keeps only the groups this returns true for. */
  groupFilter?: (group: GroupInfo<T>, level: number) => boolean;
  hideDeleted: boolean;
  /**
   * Ids of rows hidden by `hideRows`: left out like filtered rows (with their tree children),
   * but not a filter. `hiddenVersion` changes whenever the set does.
   */
  hidden?: ReadonlySet<string>;
  hiddenVersion?: number;
  /** `'bottom'`: a total row under the rows of each open group. */
  groupTotalRow?: 'top' | 'bottom';
  /** `'top'` / `'bottom'`: a grand total row first or last in the list. */
  grandTotalRow?: 'top' | 'bottom' | 'pinnedBottom';
  /** Lazy tree children: the loading or error row to show under an open row without children. */
  standIn?: (node: RowNode<T>) => RowNode<T> | undefined;
  /** Label of a total row: of a group (its label), or of every row (null). */
  totalLabel?: (groupLabel: string | null) => string;
  /** Named aggregates (built-in and registered). */
  aggregates?: Record<string, AggregateFn<any>>;
  /** Text of a cell, as shown to the user. Used for text filters. */
  textOf: (col: Column<T>, node: RowNode<T>) => string;
  /** Lower-cased text of all `cols` for the quick filter (may be cached). */
  quickTextOf?: (node: RowNode<T>, cols: Column<T>[]) => string;
}

export interface PipelineResult<T> {
  /** Rows to display, in order. */
  rows: RowNode<T>[];
  /** Row number shown for each displayed row (0 for group rows). */
  rowNumbers: number[];
  /** Data rows that passed the filter, deleted rows excluded. */
  leaves: RowNode<T>[];
  /** Footer aggregates keyed by column id. */
  totals: Record<string, any>;
}

let autoId = 0;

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
  private groupCache = new Map<string, RowNode<T>>();
  private getRowId?: (row: T) => string | number;
  private tree: TreeDataOptions<T> | null = null;
  private treeDefaultExpanded: boolean | number = false;
  /**
   * Restored open rows (`setExpanded`): group and tree rows made from now on open when listed
   * and stay closed otherwise. Kept across new data, so a saved state survives a later load.
   */
  private openIds: Set<string> | null = null;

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
  /** What the last flat filter pass saw, and the rows that passed it. */
  private lastFilter: Passed<T> | null = null;
  /** The last flat sorted list, reused while rows, filters and sort are unchanged (e.g. ungrouping). */
  private lastSorted: Sorted<T> | null = null;
  /** Set by `noteChanged`, taken by the next pass. */
  private changed: ChangedRows<T> | null = null;
  /** The kept column numbers behind the last flat totals of a push (`movedTotals`). */
  private columnTotals: {
    key: string;
    cols: Column<T>[];
    aggregates: unknown;
    size: number;
    totals: ColumnTotals<T>;
  } | null = null;
  /** The last flat totals: a new sort of the same rows keeps them. */
  private lastTotals: {
    key: string;
    cols: Column<T>[];
    aggregates: unknown;
    totals: Record<string, any>;
  } | null = null;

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
    this.changed = { ...change, to: this.version };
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

  private defaultOpen(id: string, level: number, def: boolean | number): boolean {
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
      const byKey = new Map<any, RowNode<T>>();
      nodes.forEach((n) => byKey.set((n.data as any)[idField], n));
      const roots: RowNode<T>[] = [];
      for (const n of nodes) {
        const parent = byKey.get((n.data as any)[pf]);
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
        const kids = (r as any)[cf];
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
      for (const n of nodes)
        (n.data as any)[this.tree.parentIdField] = (parent.data as any)[idField];
    }
    return nodes;
  }

  /** Keeps a nested `children` array in step with the node tree. */
  private syncTreeData(parent: RowNode<T>): void {
    if (!this.tree || this.tree.parentIdField) return;
    (parent.data as any)[this.childrenField] = (parent.children ?? []).map((c) => c.data);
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
      const value = parent ? (parent.data as any)[idField] : null;
      if ((node.data as any)[pf] !== value) {
        if (node.state === 'normal') {
          node.original = cloneRow(node.data);
          node.state = 'changed';
        }
        (node.data as any)[pf] = value;
      }
    }
  }

  /** Sets a value and updates the row state. Returns the previous value. */
  setValue(node: RowNode<T>, col: Column<T>, value: any): any {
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
      .map((n) => ({ ...(n.data as any), _status: code[n.state as 'added'] }));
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
        const data = n.data as any;
        for (const k of Object.keys(data)) if (!(k in (n.original as any))) delete data[k];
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
    const { columns } = input;
    const filters = Object.entries(input.filter)
      .map(([colId, cond]) => ({ col: columns.get(colId), cond }))
      .filter((f): f is { col: Column<T>; cond: FilterModel[string] } => !!f.col && !!f.cond);
    const quick = input.quickFilter.trim().toLowerCase().split(/\s+/).filter(Boolean);
    // what the user sees, with columns `responsive` hid for lack of room
    const quickCols = columns.shown.filter((c) => c.isData);
    const groupCols = this.tree
      ? []
      : input.groupBy.map((g) => columns.find(g)).filter((c): c is Column<T> => !!c);
    // with groupAggFiltering, filters on aggregated columns test groups (like SQL HAVING),
    // the others test rows (like WHERE)
    const groupFilters =
      input.groupAggFiltering && groupCols.length ? filters.filter((f) => f.col.def.aggregate) : [];
    const rowFilters = groupFilters.length
      ? filters.filter((f) => !groupFilters.includes(f))
      : filters;
    // the advanced filter always tests rows (WHERE), also with groupAggFiltering
    const advanced = pruneAdvanced(input.advancedFilter, (c) => !!columns.get(c.colId));

    const hidden = input.hidden?.size ? input.hidden : null;
    const passes = (n: RowNode<T>): boolean => {
      if (input.hideDeleted && n.state === 'deleted') return false;
      if (hidden?.has(n.id)) return false;
      for (const { col, cond } of rowFilters) {
        if (!matches(col, col.getValue(n.data), cond, () => input.textOf(col, n))) return false;
      }
      if (
        advanced &&
        !matchesAdvanced(advanced, (c) => {
          const col = columns.get(c.colId)!;
          return matches(col, col.getValue(n.data), c, () => input.textOf(col, n));
        })
      )
        return false;
      if (quick.length) {
        const text = input.quickTextOf
          ? input.quickTextOf(n, quickCols)
          : quickCols
              .map((c) => input.textOf(c, n))
              .join('\u0001')
              .toLowerCase();
        if (!quick.every((q) => text.includes(q))) return false;
      }
      return true;
    };

    const sorters = input.sort
      .map((s) => ({ col: columns.get(s.colId), dir: s.dir === 'desc' ? -1 : 1 }))
      .filter((s): s is { col: Column<T>; dir: number } => !!s.col);
    const sortList = (list: RowNode<T>[]) => sortNodes(list, sorters);
    const filterActive = filters.length > 0 || quick.length > 0 || !!advanced;

    let rows: RowNode<T>[] = [];
    let leaves: RowNode<T>[] = [];
    // set by the flat path, which knows them without reading every row again
    let rowNumbers: number[] | null = null;
    let totals: Record<string, any> | null = null;
    // totals do not depend on order; reading rows in data order is much faster than sorted order
    let totalSource: RowNode<T>[] | null = null;

    if (this.tree) {
      // a node is shown if it or one of its descendants passes; matching branches open up
      const visible = new Map<RowNode<T>, RowNode<T>[]>();
      const keep = (n: RowNode<T>): boolean => {
        if (hidden?.has(n.id)) return false; // a hidden parent hides its children too
        const kids = (n.children ?? []).filter(keep);
        const self = passes(n);
        if (self || kids.length) {
          visible.set(n, kids);
          return true;
        }
        return false;
      };
      const top = this.roots.filter(keep);
      if (this.tree.aggregateParents) {
        const aggCols = columns.all.filter((c) => c.def.aggregate);
        // totals of the leaf rows under each parent; the footer counts leaves only
        const below = (n: RowNode<T>): RowNode<T>[] => {
          const kids = visible.get(n);
          if (!kids?.length || !n.children?.length) {
            n.aggregates = undefined;
            return n.state !== 'deleted' && passes(n) ? [n] : [];
          }
          const list: RowNode<T>[] = [];
          for (const k of kids) for (const x of below(k)) list.push(x);
          if (aggCols.length) {
            const out: Record<string, any> = {};
            computeAggregates(aggCols, list, input.aggregates, out);
            n.aggregates = out;
          } else n.aggregates = undefined;
          return list;
        };
        const all: RowNode<T>[] = [];
        for (const n of top) for (const x of below(n)) all.push(x);
        totalSource = all;
      }
      const flatten = (list: RowNode<T>[]) => {
        for (const n of sortList(list)) {
          rows.push(n);
          if (n.state !== 'deleted' && passes(n)) leaves.push(n);
          const kids = visible.get(n) ?? [];
          const open = n.expanded || (filterActive && kids.length > 0);
          if (open && kids.length) flatten(kids);
          else if (!open) collectLeaves(kids);
          else if (n.expanded && !n.children?.length) {
            const stand = input.standIn?.(n);
            if (stand) rows.push(stand);
          }
        }
      };
      const collectLeaves = (list: RowNode<T>[]) => {
        for (const n of list) {
          if (n.state !== 'deleted' && passes(n)) leaves.push(n);
          collectLeaves(visible.get(n) ?? []);
        }
      };
      flatten(top);
    } else {
      const changed = this.changed;
      this.changed = null;
      // Typing more of a search only removes rows: when nothing else changed since the
      // last pass, filter what passed last time instead of every row.
      const rest = [
        input.hideDeleted,
        hidden ? (input.hiddenVersion ?? -1) : 0,
        JSON.stringify(input.filter),
        advanced ? JSON.stringify(advanced) : '',
        quickCols.map((c) => c.colId).join(','),
        groupFilters.map((f) => f.col.colId).join(','),
      ].join('|');
      const key = `${this.version}|${rest}`;
      const sortRest = `${rest}|${quick.join(' ')}|${JSON.stringify(input.sort)}`;
      // nothing to test: a copy is much cheaper than calling `passes` a million times
      const plain = !filterActive && !input.hideDeleted && !groupFilters.length && !hidden;
      // only some rows' values changed since the last pass: move just those rows
      const moved =
        changed && !groupCols.length
          ? this.moveChanged(changed, rest, sortRest, quick, plain, passes, sorters)
          : null;
      let filtered: RowNode<T>[];
      if (moved) filtered = moved.source;
      else {
        const prev = this.lastFilter;
        const narrow =
          !!prev && prev.key === key && prev.quick.every((o) => quick.some((q) => q.includes(o)));
        let idx: number[] | null = null;
        if (plain) filtered = this.roots.slice();
        else {
          // the rows' indexes in `roots` come along, so a later push can put a row back
          const from = narrow ? prev!.passed : this.roots;
          const fromIdx = narrow ? prev!.idx : null;
          filtered = [];
          idx = [];
          for (let i = 0; i < from.length; i++) {
            const n = from[i];
            if (!passes(n)) continue;
            filtered.push(n);
            idx.push(fromIdx ? fromIdx[i] : i);
          }
        }
        this.lastFilter = { key, quick, passed: filtered, idx };
      }
      if (groupCols.length) {
        // Group the rows in data order and sort only the rows of open groups: reading
        // 100k rows in sorted (scattered) order is several times slower.
        const kept =
          groupFilters.length || input.groupFilter
            ? this.keepGroups(filtered, groupCols, input, groupFilters)
            : filtered;
        for (const n of kept) if (n.state !== 'deleted') leaves.push(n);
        totalSource = leaves;
        this.group(kept, groupCols, input, rows, sorters, sortList);
      } else {
        const sortKey = `${this.version}|${sortRest}`;
        const cached = this.lastSorted;
        let data: RowNode<T>[];
        if (moved) data = moved.data;
        else if (cached && cached.key === sortKey && cached.source.length === filtered.length) {
          data = cached.data;
          cached.source = filtered;
        } else if (sorters.length && filtered.length >= 2) {
          const { order, modes } = sortOrder(filtered, sorters);
          data = new Array<RowNode<T>>(order.length);
          for (let i = 0; i < order.length; i++) data[i] = filtered[order[i]];
          this.lastSorted = { key: sortKey, source: filtered, data, order, modes };
        } else {
          data = filtered;
          this.lastSorted = { key: sortKey, source: filtered, data, order: null, modes: [] };
        }
        // Rows in sorted order are scattered in memory: reading a field of each is slow at a
        // million rows. Count the deleted ones in data order and skip the per-row reads when
        // there are none, which is the usual case.
        let deleted = 0;
        for (let i = 0; i < filtered.length; i++) if (filtered[i].state === 'deleted') deleted++;
        if (deleted) {
          for (const n of data) if (n.state !== 'deleted') leaves.push(n);
          totalSource = filtered.filter((n) => n.state !== 'deleted');
        } else {
          leaves = data.slice();
          totalSource = filtered;
        }
        rows = data.slice();
        const numbers = new Array<number>(rows.length);
        for (let i = 0; i < numbers.length; i++) numbers[i] = i + 1;
        rowNumbers = numbers;
        // totals do not depend on the order: a new sort keeps them
        const aggCols = columns.all.filter((c) => c.def.aggregate);
        const totalsKey = `${key}|${quick.join(' ')}`;
        const last = this.lastTotals;
        // moved rows: the kept column numbers move by the difference where that is exact,
        // else add up again without reading the rows (same order, same rounding)
        const kept = moved
          ? this.movedTotals(moved, aggCols, input, {
              from: `${changed!.from}|${rest}|${quick.join(' ')}`,
              to: totalsKey,
              count: totalSource.length,
            })
          : null;
        if (!moved && this.columnTotals?.key !== totalsKey) this.columnTotals = null;
        if (kept) totals = kept;
        else if (
          last &&
          last.key === totalsKey &&
          last.aggregates === input.aggregates &&
          last.cols.length === aggCols.length &&
          last.cols.every((c, i) => c === aggCols[i])
        )
          totals = { ...last.totals };
        else {
          totals = {};
          if (aggCols.length)
            computeAggregates(aggCols, totalSource, input.aggregates, totals, grandContext);
          this.lastTotals = {
            key: totalsKey,
            cols: aggCols,
            aggregates: input.aggregates,
            totals: { ...totals },
          };
        }
      }
    }

    if (!totals) {
      totals = {};
      const aggCols = columns.all.filter((c) => c.def.aggregate);
      if (aggCols.length)
        computeAggregates(
          aggCols,
          totalSource ?? leaves,
          input.aggregates,
          totals,
          this.tree ? undefined : grandContext,
        );
    }
    const grand = input.grandTotalRow;
    const withGrand = grand === 'top' || grand === 'bottom';
    if (withGrand) {
      const node = grandTotalNode(this.grandNode, leaves, totals, input.totalLabel);
      this.grandNode = node;
      if (grand === 'top') rows.unshift(node);
      else rows.push(node);
    }
    if (!rowNumbers) {
      rowNumbers = [];
      let no = 0;
      for (const r of rows) rowNumbers.push(r.group || r.loading ? 0 : ++no);
    } else if (withGrand) {
      // the flat path numbered the rows before the grand total row went in
      rowNumbers = grand === 'top' ? [0, ...rowNumbers] : [...rowNumbers, 0];
    }
    return { rows, rowNumbers, leaves, totals };
  }

  /**
   * The flat pass for rows whose values alone changed (`noteChanged`): each changed row is
   * taken out of the last sorted list (found by binary search on its values before the
   * change), tested against the filters again and put back by binary search on its new
   * values, ties broken by its place in `roots` as the stable full sort does. Updates the
   * cached filter and sort results. Null when that is not known to give the same rows as a
   * full pass, which then runs instead.
   */
  private moveChanged(
    changed: ChangedRows<T>,
    rest: string,
    sortRest: string,
    quick: string[],
    plain: boolean,
    passes: (n: RowNode<T>) => boolean,
    sorters: Sorter<T>[],
  ): MovedRows<T> | null {
    const pf = this.lastFilter;
    const ps = this.lastSorted;
    const { from, nodes } = changed;
    // the last pass saw the rows just before this change, and nothing else changed since
    if (changed.to !== this.version || !pf || !ps || nodes.size > MOVE_LIMIT) return null;
    if (pf.key !== `${from}|${rest}` || ps.key !== `${from}|${sortRest}`) return null;
    if (pf.passed !== ps.source || (!plain && !pf.idx)) return null;
    const source = ps.source;
    const sorted = !!ps.order;
    if (sorters.length && !sorted) return null; // fewer than two rows: a full pass is cheap
    const list = [...nodes];
    if (sorted) {
      // a text column holding only numbers compares them as numbers, else as text: the mode
      // of the last sort must still hold after the change
      for (let s = 0; s < sorters.length; s++) {
        const { col } = sorters[s];
        const mode = ps.modes[s];
        if (mode === 'numbers' && !list.every((n) => numberLike(col.read(n.data)))) return null;
        if (mode === 'text' && list.every((n) => numberLike(col.read(n.data)))) return null;
      }
    }
    const { modes } = ps;
    const srcIdx = pf.idx;
    let dataIdx = ps.dataIdx;
    if (sorted && !dataIdx) {
      // each sorted row's index in `roots`: the tie-break of the stable sort
      const order = ps.order!;
      dataIdx = [];
      for (let i = 0; i < order.length; i++) dataIdx.push(srcIdx ? srcIdx[order[i]] : order[i]);
    }
    const data = ps.data;
    const before = changed.before;
    const old = (n: RowNode<T>): T => before?.get(n) ?? n.data;
    const rootIdx = new Map<RowNode<T>, number>();

    // where the changed rows are now, found by their old values
    const out = new Set<number>();
    for (const c of list) {
      let pos: number;
      if (sorted) {
        const oc = old(c);
        let lo = 0;
        let hi = data.length;
        while (lo < hi) {
          const mid = (lo + hi) >>> 1;
          const x = data[mid];
          if (compareNodes(sorters, modes, x, old(x), c, oc) < 0) lo = mid + 1;
          else hi = mid;
        }
        pos = data.indexOf(c, lo);
        if (pos < 0 && lo > 0) pos = data.lastIndexOf(c, lo - 1);
      } else pos = plain ? -1 : source.indexOf(c);
      if (pos < 0) continue;
      rootIdx.set(c, sorted ? dataIdx![pos] : srcIdx![pos]);
      if (sorted) out.add(pos);
    }

    // test them against the filters again: rows leave or join the filtered list
    const back: RowNode<T>[] = [];
    const leave: number[] = [];
    const join: Array<{ at: number; value: RowNode<T>; r: number }> = [];
    const counted: MovedRows<T>['counted'] = [];
    for (const c of list) {
      const was = plain || rootIdx.has(c);
      const now = plain || passes(c);
      if (!was && !now) continue;
      if (!rootIdx.has(c)) {
        const r = this.roots.indexOf(c);
        if (r < 0) return null; // not a top-level row any more: a full pass sorts it out
        rootIdx.set(c, r);
      }
      counted.push({ node: c, index: rootIdx.get(c)!, counted: now && c.state !== 'deleted' });
      if (was !== now) {
        const r = rootIdx.get(c)!;
        const at = lowerBound(srcIdx!, r);
        if (now) join.push({ at, value: c, r });
        else if (source[at] === c) leave.push(at);
        else return null;
      }
      if (now && sorted) back.push(c);
    }
    let newSource = source;
    let newSrcIdx = srcIdx;
    if (leave.length || join.length) {
      leave.sort((a, b) => a - b);
      join.sort((a, b) => a.r - b.r);
      newSource = rebuild(source, leave, join);
      newSrcIdx = rebuild(
        srcIdx!,
        leave,
        join.map((j) => ({ at: j.at, value: j.r })),
      );
    }

    let newData = newSource;
    let newDataIdx = dataIdx;
    if (sorted) {
      // where their new values go, among the rows that stay; ties by place in `roots`
      const r = (c: RowNode<T>) => rootIdx.get(c)!;
      back.sort((a, b) => compareNodes(sorters, modes, a, a.data, b, b.data) || r(a) - r(b));
      const put = back.map((c) => {
        const rc = r(c);
        let lo = 0;
        let hi = data.length;
        while (lo < hi) {
          const mid = (lo + hi) >>> 1;
          // a row taken out reads as the nearest row before it that stays (none: not below)
          let at = mid;
          while (at >= 0 && out.has(at)) at--;
          const x = data[at];
          const below =
            at >= 0 &&
            (compareNodes(sorters, modes, x, x.data, c, c.data) || dataIdx![at] - rc) < 0;
          if (below) lo = mid + 1;
          else hi = mid;
        }
        return { at: lo, value: c, r: rc };
      });
      const gone = [...out].sort((a, b) => a - b);
      newData = rebuild(data, gone, put);
      newDataIdx = rebuild(
        dataIdx!,
        gone,
        put.map((p) => ({ at: p.at, value: p.r })),
      );
    }

    const key = `${this.version}|${rest}`;
    this.lastFilter = { key, quick, passed: newSource, idx: newSrcIdx };
    this.lastSorted = {
      key: `${this.version}|${sortRest}`,
      source: newSource,
      data: newData,
      order: ps.order,
      modes,
      dataIdx: newDataIdx,
    };
    return { source: newSource, data: newData, idx: newSrcIdx, counted };
  }

  /**
   * Footer totals after `moveChanged`, from the column numbers kept since the last push
   * (`ColumnTotals`): the same numbers a full pass gives, without reading every row. The
   * first push after any other change reads the rows once to keep them. Null when a column
   * has a custom aggregate: the full pass runs.
   */
  private movedTotals(
    moved: MovedRows<T>,
    aggCols: Column<T>[],
    input: PipelineInput<T>,
    keys: { from: string; to: string; count: number },
  ): Record<string, any> | null {
    if (!aggCols.length) return null;
    const size = this.roots.length;
    const kept = this.columnTotals;
    let totals: ColumnTotals<T> | null;
    if (
      kept &&
      kept.key === keys.from &&
      kept.size === size &&
      kept.aggregates === input.aggregates &&
      kept.cols.length === aggCols.length &&
      kept.cols.every((c, i) => c === aggCols[i])
    ) {
      totals = kept.totals;
      totals.update(moved.counted);
    } else {
      const { source, idx } = moved;
      totals = ColumnTotals.build(aggCols, input.aggregates, size, (visit) => {
        for (let i = 0; i < source.length; i++) {
          const n = source[i];
          if (n.state !== 'deleted') visit(n, idx ? idx[i] : i);
        }
      });
    }
    if (!totals) {
      this.columnTotals = null;
      return null;
    }
    this.columnTotals = {
      key: keys.to,
      cols: aggCols,
      aggregates: input.aggregates,
      size,
      totals,
    };
    const out: Record<string, any> = {};
    totals.write(out, keys.count);
    this.lastTotals = {
      key: keys.to,
      cols: aggCols,
      aggregates: input.aggregates,
      totals: { ...out },
    };
    return out;
  }

  /** The grand total row, kept so it is the same node from one pass to the next. */
  private grandNode: RowNode<T> | undefined;

  /**
   * Drops the rows of groups that fail the group filters (SQL HAVING). Works bottom-up: the
   * deepest groups are tested first, and a parent is tested on what its kept children leave,
   * so every aggregate shown matches the rows shown.
   */
  private keepGroups(
    data: RowNode<T>[],
    groupCols: Column<T>[],
    input: PipelineInput<T>,
    conds: Array<{ col: Column<T>; cond: FilterModel[string] }>,
  ): RowNode<T>[] {
    const aggCols = input.columns.all.filter((c) => c.def.aggregate);
    const visit = (list: RowNode<T>[], depth: number): RowNode<T>[] => {
      const col = groupCols[depth];
      const buckets = new Map<unknown, { key: any; nodes: RowNode<T>[] }>();
      const read = col.read;
      for (const n of list) {
        const key = read(n.data);
        const k = isBlank(key) ? undefined : typeof key === 'string' ? key : String(key);
        let b = buckets.get(k);
        if (!b) buckets.set(k, (b = { key, nodes: [] }));
        b.nodes.push(n);
      }
      const kept: RowNode<T>[] = [];
      for (const b of buckets.values()) {
        const nodes = depth + 1 < groupCols.length ? visit(b.nodes, depth + 1) : b.nodes;
        if (!nodes.length) continue;
        const aggregates: Record<string, any> = {};
        const leafCount = aggCols.length
          ? computeAggregates(aggCols, nodes, input.aggregates, aggregates, () =>
              groupContext(groupCols, depth, nodes),
            )
          : nodes.reduce((k, n) => k + (n.state === 'deleted' ? 0 : 1), 0);
        const ok =
          conds.every(({ col: c, cond }) => {
            const v = aggregates[c.colId];
            return matches(c, v, cond, isBlank(v) ? '' : String(v));
          }) &&
          (!input.groupFilter ||
            input.groupFilter(
              {
                field: col.field ?? col.colId,
                colId: col.colId,
                key: b.key,
                label: isBlank(b.key) ? '(blank)' : col.format(b.key, { value: b.key } as any),
                leafCount,
                leaves: nodes,
                aggregates,
              },
              depth,
            ));
        if (ok) for (const n of nodes) kept.push(n);
      }
      return kept;
    };
    return visit(data, 0);
  }

  private group(
    data: RowNode<T>[],
    groupCols: Column<T>[],
    input: PipelineInput<T>,
    out: RowNode<T>[],
    sorters: Array<{ col: Column<T>; dir: number }>,
    sortList: (list: RowNode<T>[]) => RowNode<T>[],
  ): void {
    const aggCols = input.columns.all.filter((c) => c.def.aggregate);
    const used = new Set<string>();
    const build = (list: RowNode<T>[], depth: number, path: string, parent?: RowNode<T>) => {
      const col = groupCols[depth];
      const buckets = new Map<string, { key: any; nodes: RowNode<T>[] }>();
      const read = col.read;
      for (const n of list) {
        const key = read(n.data);
        const k = isBlank(key) ? '\u0000' : typeof key === 'string' ? key : String(key);
        let b = buckets.get(k);
        if (!b) buckets.set(k, (b = { key, nodes: [] }));
        b.nodes.push(n);
      }
      const sorter = sorters.find((s) => s.col === col);
      const groups = [...buckets.values()].sort(
        (a, b) => compareValues(a.key, b.key, col.type) * (sorter?.dir ?? 1),
      );
      for (const b of groups) {
        const id = `__group:${path}/${col.colId}=${isBlank(b.key) ? '' : String(b.key)}`;
        used.add(id);
        let g = this.groupCache.get(id);
        if (!g) {
          const def = input.groupDefaultExpanded;
          g = {
            id,
            data: {} as T,
            state: 'normal',
            level: depth,
            expanded: this.defaultOpen(id, depth, def),
            selected: false,
          };
          this.groupCache.set(id, g);
        }
        g.parent = parent;
        g.level = depth;
        const aggregatesOut: Record<string, any> = {};
        const liveCount = aggCols.length
          ? computeAggregates(aggCols, b.nodes, input.aggregates, aggregatesOut, () =>
              groupContext(groupCols, depth, b.nodes),
            )
          : b.nodes.reduce((k, n) => k + (n.state === 'deleted' ? 0 : 1), 0);
        const label = isBlank(b.key) ? '(blank)' : col.format(b.key, { value: b.key } as any);
        g.group = {
          field: col.field ?? col.colId,
          colId: col.colId,
          key: b.key,
          label,
          leafCount: liveCount,
          leaves: b.nodes,
          aggregates: aggregatesOut,
        };
        out.push(g);
        if (depth + 1 < groupCols.length) {
          if (g.expanded) build(b.nodes, depth + 1, id, g);
          else markUsed(b.nodes, depth + 1, id);
        } else if (g.expanded) {
          for (const n of sortList(b.nodes)) {
            n.level = depth + 1;
            out.push(n);
          }
        }
        if (g.expanded && input.groupTotalRow === 'bottom') {
          // the group's totals under its rows; it shares the group's numbers, so edits that
          // move the group's totals move these too
          const fid = `${id}/__total`;
          used.add(fid);
          let f = this.groupCache.get(fid);
          if (!f) {
            f = {
              id: fid,
              data: {} as T,
              state: 'normal',
              level: depth,
              expanded: false,
              selected: false,
            };
            this.groupCache.set(fid, f);
          }
          f.total = 'group';
          f.parent = g;
          f.level = depth;
          f.group = { ...g.group, label: input.totalLabel?.(label) ?? label };
          out.push(f);
        }
      }
    };
    // keep cached state of collapsed subgroups so they reopen the way they were
    const markUsed = (list: RowNode<T>[], depth: number, path: string) => {
      if (depth >= groupCols.length) return;
      const col = groupCols[depth];
      // bucket by value first, then build one id per bucket (not one string per row)
      const seen = new Map<string, RowNode<T>[]>();
      const read = col.read;
      for (const n of list) {
        const key = read(n.data);
        const k = isBlank(key) ? '' : typeof key === 'string' ? key : String(key);
        const bucket = seen.get(k);
        if (bucket) bucket.push(n);
        else seen.set(k, [n]);
      }
      for (const [k, nodes] of seen) {
        const id = `__group:${path}/${col.colId}=${k}`;
        used.add(id);
        markUsed(nodes, depth + 1, id);
      }
    };
    for (const n of data) n.level = 0;
    build(data, 0, '');
    for (const id of [...this.groupCache.keys()]) if (!used.has(id)) this.groupCache.delete(id);
  }
}

/**
 * The row with the totals of every row (`grandTotalRow`). Its `group.aggregates` is the
 * `totals` object itself, so updating the footer totals updates it too.
 */
export function grandTotalNode<T>(
  reuse: RowNode<T> | undefined,
  leaves: RowNode<T>[],
  totals: Record<string, any>,
  totalLabel?: (groupLabel: string | null) => string,
): RowNode<T> {
  const node: RowNode<T> = reuse ?? {
    id: '__grandTotal',
    data: {} as T,
    state: 'normal',
    level: 0,
    expanded: false,
    selected: false,
  };
  node.total = 'grand';
  node.group = {
    field: '',
    colId: '',
    key: null,
    label: totalLabel?.(null) ?? 'Total',
    leafCount: leaves.length,
    leaves,
    aggregates: totals,
  };
  return node;
}

export function rowsEqual(a: any, b: any): boolean {
  if (valuesEqual(a, b)) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (a instanceof Date || b instanceof Date) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) if (!rowsEqual(a[k], b[k])) return false;
  return true;
}
