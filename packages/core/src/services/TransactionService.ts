import type {
  RemoteCellChange,
  RemoteChangeResult,
  RowData,
  RowNode,
  RowTransaction,
  TransactionOptions,
  TransactionResult,
} from '../types';
import type { Column } from '../model/ColumnModel';
import type { EditSession } from '../editing/CellEditing';
import type { GridCore } from '../core/GridCore';
import { rowsEqual } from '../model/RowModel';
import { MOVE_LIMIT } from '../model/rowPipeline/types';
import { kindOf } from '../ui/CellFlash';
import { usesColumnRange } from '../ui/conditional';
import { isSame } from '../utils/value';

interface Written<T> {
  node: RowNode<T>;
  colId: string;
  oldValue: unknown;
  newValue: unknown;
}

interface Draft<T> {
  session: EditSession<T>;
  value: unknown;
}

interface Conflict<T> {
  node: RowNode<T>;
  colId: string;
  localValue: unknown;
  serverValue: unknown;
}

/**
 * Data pushed by the server (`applyTransaction`). Unlike `addRows`, `updateRow` and
 * `deleteRows` it is not the user's work: it does not change row states, is not in the
 * undo history and fires no `cellValueChanged`. The user's unsaved values win; where the
 * server changed the same cell to something else, the cell is marked as a conflict.
 */
export class TransactionService<T> {
  constructor(private readonly g: GridCore<T>) {}

  apply(
    tx: RowTransaction<T>,
    options: TransactionOptions = {},
    /** Rows a server transaction already put in or took out of the loaded blocks. */
    server?: Pick<TransactionResult<T>, 'added' | 'removed' | 'notFound'>,
    /**
     * Live values (`viewportSource`): updates only, to rows without an open editor. Redraws
     * just those rows and moves the totals; sort and filters catch up on the next refresh.
     */
    light = false,
  ): TransactionResult<T> {
    const { g } = this;
    const from = g.rows.dataVersion;
    // an open editor stays open when the rows stay where they are (live prices ticking while
    // the user types): only adding or removing rows moves it, and then it is committed first
    const ownRows = !g.server.active;
    const open = light ? null : this.openDrafts();
    const moves =
      !!server?.added.length ||
      !!server?.removed.length ||
      (ownRows && !!tx.remove?.length) ||
      (ownRows && (tx.add ?? []).some((row) => !this.find(row)));
    const keep = !!open?.size && !moves;
    if (!light && !keep) g.editing.commitQuietly();
    const result: TransactionResult<T> = {
      added: server ? [...server.added] : [],
      updated: [],
      removed: server ? [...server.removed] : [],
      notFound: server ? [...server.notFound] : [],
    };
    const written: Written<T>[] = [];
    const conflicts: Conflict<T>[] = [];
    // spreadsheet mode: references follow rows the server adds or removes
    const rowsBefore = moves ? (g.maybe('sheet')?.rowsBeforeServer() ?? null) : null;

    if (ownRows && tx.remove?.length) this.remove(tx.remove, result);

    const updates = [...(tx.update ?? [])];
    const adds: T[] = [];
    for (const row of tx.add ?? []) {
      // an id the grid knows already: the server sent the row again, so update it
      if (this.find(row)) updates.push(row);
      else adds.push(row);
    }
    const updated = new Set<RowNode<T>>();
    const targets = updates.map((row) => this.find(row)).filter((n): n is RowNode<T> => !!n);
    // totals move by the difference when the rows stay where they are
    const snap = g.view.snapshotAggregates(targets);
    // where the rows were, so a sort can move just them
    const before = this.copies(targets);
    for (const row of updates) {
      const node = this.find(row);
      if (!node) {
        result.notFound.push(this.idOf(row) ?? '');
        continue;
      }
      this.write(node, row, written, conflicts);
      updated.add(node);
    }
    result.updated = [...updated];
    if (ownRows && adds.length) result.added = this.add(adds, tx.addIndex);
    if (rowsBefore) g.feature('sheet').afterServerRows(rowsBefore);

    if (keep) this.meetDrafts(written, conflicts, open!);

    g.rows.touch();
    g.view.forgetText(result.updated);
    const inPlace = !result.added.length && !result.removed.length;
    // data bars and color scales of a column depend on all its values: every row in view
    const redraw = this.wholeColumns(written) ? 'all' : result.updated;
    if (keep) {
      // a refresh would close what the user is typing in: redraw the other rows only; the
      // edited row follows when its editor closes, and sorting catches up on the next refresh
      g.view.updateAggregates(snap);
      g.renderer.updateRows(
        redraw === 'all' ? redraw : result.updated.filter((n) => !open!.has(n)),
      );
    } else if (light && inPlace) {
      g.view.updateAggregates(snap);
      g.renderer.updateRows(redraw);
    } else if (inPlace && g.view.keepsRows(this.fieldsOf(updates))) {
      // values only, in fields no sort, filter or grouping reads: no pass over the rows
      g.view.updateAggregates(snap);
      g.renderer.updateRows(redraw);
    } else if (inPlace) {
      // the rows are worked out again, moving only the changed ones where it can; when none
      // moved, the changed ones are drawn in place
      this.noteChanged(result.updated, from, before);
      g.renderer.recomputeInPlace(redraw);
    } else g.renderer.refresh();
    this.flash(options, written, result.added);
    if (result.removed.length) g.events.emit('rowsRemoved', { nodes: result.removed });
    for (const c of conflicts) g.events.emit('cellConflict', c);
    g.events.emit('transactionApplied', {
      added: result.added,
      updated: result.updated,
      removed: result.removed,
    });
    return result;
  }

  /**
   * Cell values changed by someone else (`applyRemoteChanges`): the update path of `apply`,
   * one cell at a time, that leaves an open editor alone. A value that lands under an open
   * editor marks the cell as a conflict, so the user sees it before saving over it.
   */
  applyCells(changes: RemoteCellChange[], options: TransactionOptions = {}): RemoteChangeResult<T> {
    const { g } = this;
    const result: RemoteChangeResult<T> = { updated: [], conflicts: 0, skipped: [] };
    const byNode = new Map<RowNode<T>, Record<string, unknown>>();
    for (const change of changes) {
      const node = g.rows.get(String(change.rowId));
      const field = g.dataColumn(change.colId)?.def.field;
      // nested paths and computed columns have no single field to write the value to
      if (!node || node.group || !field || field.includes('.')) {
        result.skipped.push(change);
        continue;
      }
      let partial = byNode.get(node);
      if (!partial) byNode.set(node, (partial = {}));
      partial[field] = change.value;
    }
    const written: Written<T>[] = [];
    const conflicts: Conflict<T>[] = [];
    const from = g.rows.dataVersion;
    const snap = g.view.snapshotAggregates(byNode.keys());
    const before = this.copies(byNode.keys());
    for (const [node, partial] of byNode)
      this.write(node, partial as Partial<T>, written, conflicts);
    const open = this.openDrafts();
    this.meetDrafts(written, conflicts, open);
    result.updated = [...byNode.keys()];
    result.conflicts = conflicts.length;
    if (!result.updated.length) return result;
    g.rows.touch();
    g.view.forgetText(result.updated);
    const redraw = this.wholeColumns(written) ? 'all' : result.updated;
    if (open.size) {
      // working the rows out again would close what the user is typing in: redraw the other
      // rows only; the edited row follows when its editor closes, and sorting catches up on
      // the next refresh
      g.view.updateAggregates(snap);
      g.renderer.updateRows(redraw === 'all' ? redraw : result.updated.filter((n) => !open.has(n)));
    } else if (g.view.keepsRows(new Set([...byNode.values()].flatMap((p) => Object.keys(p))))) {
      g.view.updateAggregates(snap);
      g.renderer.updateRows(redraw);
    } else {
      this.noteChanged(result.updated, from, before);
      g.renderer.recomputeInPlace(redraw);
    }
    this.flash(options, written, []);
    for (const c of conflicts) g.events.emit('cellConflict', c);
    g.events.emit('transactionApplied', { added: [], updated: result.updated, removed: [] });
    return result;
  }

  /**
   * Server values that landed under an open editor: one the user has not typed over yet is
   * shown on the editor as changed (the server value stays, the old one is not written
   * back); one the user changed marks the cell as a conflict, so they see it before saving.
   */
  private meetDrafts(
    written: Written<T>[],
    conflicts: Conflict<T>[],
    open: Map<RowNode<T>, Map<string, Draft<T>>>,
  ): void {
    const { g } = this;
    for (const w of written) {
      const draft = open.get(w.node)?.get(w.colId);
      if (!draft) continue;
      if (isSame(draft.value, w.oldValue)) {
        // not typed in yet: keep the remote value and do not write the old one back
        const col = g.dataColumn(w.colId);
        const rowIndex = draft.session.rowIndex;
        const shown =
          col &&
          col.format(
            w.newValue,
            { ...g.cellParams(w.node, col, rowIndex), value: w.newValue },
            g.opts.locale,
          );
        g.editing.markStale(
          draft.session,
          draft.value,
          g.text('cellChangedRemotely', { value: shown ?? String(w.newValue ?? '') }),
        );
        continue;
      }
      (w.node.conflicts ??= {})[w.colId] = { local: draft.value, server: w.newValue };
      conflicts.push({
        node: w.node,
        colId: w.colId,
        localValue: draft.value,
        serverValue: w.newValue,
      });
    }
  }

  /**
   * Shallow copies of the rows' data before the server's values go in (a write replaces
   * top-level fields), so a sort finds where a row was and grouping which groups it was in.
   * None for big pushes, which sort every row again anyway, nor when nothing else could use
   * them.
   */
  private copies(nodes: Iterable<RowNode<T>>): Map<RowNode<T>, T> | undefined {
    const { g } = this;
    if (g.server.active || g.pivot.active) return undefined;
    if (!g.state.sort.length && !g.opts.groupBy.length) return undefined;
    const out = new Map<RowNode<T>, T>();
    for (const n of nodes) {
      if (out.size >= MOVE_LIMIT) return undefined;
      const d: unknown = n.data;
      if (!d || typeof d !== 'object') return undefined;
      // keep the prototype: a getter or method may compute a sorted value
      const copy: unknown = Array.isArray(d)
        ? d.slice()
        : Object.assign(Object.create(Object.getPrototypeOf(d) as object | null) as object, d);
      out.set(n, copy as T);
    }
    return out;
  }

  /** Tells the row model that only these rows' values changed, so the next pass moves just them. */
  private noteChanged(
    nodes: RowNode<T>[],
    from: number,
    before: Map<RowNode<T>, T> | undefined,
  ): void {
    const { g } = this;
    // formulas over cells: a value may change other rows' values too
    if (g.server.active || g.pivot.active || g.columns.formulas.usesCells) return;
    g.rows.noteChanged({ nodes: new Set(nodes), from, before });
  }

  /** What the open editors hold, by row and column. */
  private openDrafts(): Map<RowNode<T>, Map<string, Draft<T>>> {
    const { g } = this;
    const out = new Map<RowNode<T>, Map<string, Draft<T>>>();
    const sessions = g.editing.rowSession?.cells ?? (g.editing.current ? [g.editing.current] : []);
    for (const s of sessions) {
      let cols = out.get(s.node);
      if (!cols) out.set(s.node, (cols = new Map()));
      cols.set(s.col.colId, { session: s, value: s.editor.getValue() });
    }
    return out;
  }

  // ------------------------------------------------------------ rows

  private idOf(ref: unknown): string | undefined {
    if (typeof ref === 'string' || typeof ref === 'number') return String(ref);
    const getRowId = this.g.opts.getRowId;
    if (!getRowId || !ref || typeof ref !== 'object') return undefined;
    const id = getRowId(ref as T);
    return id === undefined || id === null || id === '' ? undefined : String(id);
  }

  /** The data node of an id or a row object (by `getRowId`, else the same object). */
  private find(ref: unknown): RowNode<T> | undefined {
    const id = this.idOf(ref);
    const node =
      id !== undefined ? this.g.rows.get(id) : this.g.rows.allNodes().find((n) => n.data === ref);
    return node && !node.group ? node : undefined;
  }

  private remove(refs: Array<string | number | T>, result: TransactionResult<T>): void {
    const { g } = this;
    const nodes: RowNode<T>[] = [];
    for (const ref of refs) {
      const node = this.find(ref);
      if (node) nodes.push(node);
      else result.notFound.push(this.idOf(ref) ?? '');
    }
    const picked = new Set(nodes);
    // a row under another removed row goes with it
    const top = nodes.filter((n) => {
      for (let p = n.parent; p; p = p.parent) if (picked.has(p)) return false;
      return true;
    });
    const gone = new Set<RowNode<T>>();
    const collect = (n: RowNode<T>) => {
      gone.add(n);
      n.children?.forEach(collect);
    };
    top.forEach(collect);
    g.rows.remove(top);
    for (const n of gone) {
      n.selected = false;
      g.edits.async.drop(n);
    }
    // undo must not bring back or write into a row that is gone
    g.history.forget(gone);
    if (gone.size) g.edits.emitHistory();
    result.removed = [...gone];
  }

  private add(rows: T[], index: number | undefined): RowNode<T>[] {
    const { g } = this;
    const tree = typeof g.opts.treeData === 'object' ? g.opts.treeData : null;
    if (!tree?.parentIdField) return g.rows.add(rows, index, undefined, 'normal');
    // flat tree data: each row goes under the row its parent id names
    const idField = tree.idField ?? 'id';
    const pf = tree.parentIdField;
    const out: RowNode<T>[] = [];
    for (const row of rows) {
      const parentKey = (row as RowData)[pf];
      const parent =
        parentKey === undefined || parentKey === null
          ? undefined
          : g.rows.allNodes().find((n) => (n.data as RowData)[idField] === parentKey);
      out.push(...g.rows.add([row], parent ? undefined : index, parent?.id, 'normal'));
    }
    return out;
  }

  // ------------------------------------------------------------ values

  /**
   * Writes the server's fields into a row. A field the user did not change takes the server
   * value; one the user changed keeps the local value and takes the server value as its
   * baseline (what revert goes back to, what tells the cell is changed).
   */
  private write(
    node: RowNode<T>,
    incoming: Partial<T>,
    written: Written<T>[],
    conflicts: Conflict<T>[],
  ): void {
    const data = node.data as RowData;
    const original = node.original as RowData | undefined;
    const byField = this.columnsByField();
    // a row the user added has no saved state: every field in it is the user's
    const allLocal = node.state === 'added';
    for (const [key, server] of Object.entries(incoming as object)) {
      const cols = byField.get(key) ?? [];
      const local = data[key];
      const touched = allLocal || (!!original && !isSame(original[key], local));
      if (!touched) {
        if (!isSame(local, server)) {
          for (const col of cols)
            written.push({ node, colId: col.colId, oldValue: local, newValue: server });
        }
        data[key] = server;
        if (original) original[key] = server;
        for (const col of cols) this.clearConflict(node, col);
        continue;
      }
      // touched without being added: the row has its saved state
      const baseline = allLocal ? undefined : original?.[key];
      if (isSame(local, server)) {
        for (const col of cols) this.clearConflict(node, col);
      } else if (allLocal || !isSame(baseline, server)) {
        // both sides moved, to different places
        for (const col of cols) {
          (node.conflicts ??= {})[col.colId] = { local, server };
          conflicts.push({ node, colId: col.colId, localValue: local, serverValue: server });
        }
      }
      if (original) original[key] = server;
    }
    if (node.state === 'changed' && original && rowsEqual(node.data, original)) {
      node.state = 'normal';
      node.original = undefined;
    }
    this.recheckErrors(node);
  }

  private clearConflict(node: RowNode<T>, col: Column<T>): void {
    if (!node.conflicts) return;
    delete node.conflicts[col.colId];
    if (!Object.keys(node.conflicts).length) node.conflicts = undefined;
  }

  /** Data columns by the top-level field they show. */
  private columnsByField(): Map<string, Column<T>[]> {
    const { g } = this;
    const all = (g.pivot.active ? g.pivot.sourceColumns() : g.columns).all;
    const out = new Map<string, Column<T>[]>();
    for (const col of all) {
      const field = col.def.field;
      if (!col.isData || !field) continue;
      const list = out.get(field);
      if (list) list.push(col);
      else out.set(field, [col]);
    }
    return out;
  }

  /** The row's marked cells may have become valid (or not) with the server's values. */
  private recheckErrors(node: RowNode<T>): void {
    const { g } = this;
    if (!node.errors) return;
    for (const colId of Object.keys(node.errors)) {
      const col = g.dataColumn(colId);
      if (!col) continue; // a row-level message stays until the next check
      const message = g.edits.validateValue(node.data, col, col.getValue(node.data));
      if (message) node.errors[colId] = message;
      else delete node.errors[colId];
    }
    if (!Object.keys(node.errors).length) node.errors = undefined;
  }

  /** The top-level fields a transaction's updates write. */
  private fieldsOf(updates: Array<Partial<T>>): Set<string> {
    const out = new Set<string>();
    for (const row of updates) for (const key of Object.keys(row as object)) out.add(key);
    return out;
  }

  /** True when a written cell's column draws from all its values (data bars, color scales). */
  private wholeColumns(written: Written<T>[]): boolean {
    const seen = new Set<string>();
    for (const w of written) {
      if (seen.has(w.colId)) continue;
      seen.add(w.colId);
      if (usesColumnRange(this.g.dataColumn(w.colId))) return true;
    }
    return false;
  }

  private flash(options: TransactionOptions, written: Written<T>[], added: RowNode<T>[]): void {
    const { g } = this;
    const wanted = (col: Column<T> | undefined) =>
      !!col && (options.flash ?? col.def.flash ?? g.opts.flashChanges ?? false);
    for (const w of written) {
      if (wanted(g.dataColumn(w.colId)))
        g.flash.mark(w.node, w.colId, kindOf(w.oldValue, w.newValue));
    }
    if (!added.length) return;
    const cols = g.columns.displayed.filter((c) => c.isData && wanted(c));
    for (const node of added) for (const col of cols) g.flash.mark(node, col.colId);
  }
}
