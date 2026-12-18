/* eslint-disable @typescript-eslint/no-explicit-any */
import type { RowDropPosition, RowNode } from '../types';
import type { GridCore } from '../core/GridCore';
import type { CellUpdate } from './EditService';

export type RowRef<T> = string | number | T | RowNode<T>;

/** Rows: load, add, delete, read and write values, change sets. */
export class DataService<T> {
  constructor(private readonly g: GridCore<T>) {}

  setRowData(rows: T[]): void {
    const { g } = this;
    g.editing.commitQuietly();
    g.treeLoader.reset();
    g.rows.setData(rows);
    // notes and formats of rows that are still there stay (same ids: reloaded data)
    g.forgetGoneRows();
    g.view.pruneHiddenRows();
    g.cols.inferTypes();
    g.history.clear();
    g.selection.clear();
    g.frame.scroller.scrollTop = 0;
    g.renderer.refresh();
    g.events.emit('rowDataChanged', { rowCount: rows.length });
    g.edits.emitHistory();
  }

  /**
   * Adds rows marked `added`. In spreadsheet mode references to the rows after them move on,
   * in the same undo step (`SheetService.rowsFromCode`).
   */
  addRows(
    rows: T[],
    options: { index?: number; parentId?: string | number; focus?: boolean },
  ): RowNode<T>[] {
    return this.g.sheetSvc.rowsFromCode(
      () => this.addRowsNow(rows, options),
      (nodes) => nodes.length > 0,
    );
  }

  private addRowsNow(
    rows: T[],
    options: { index?: number; parentId?: string | number; focus?: boolean },
  ): RowNode<T>[] {
    const { g } = this;
    g.editing.commitQuietly();
    const ask = { rows: [...rows] };
    if (!g.events.ask('beforeRowsAdd', ask)) return [];
    rows = ask.rows;
    let index = options.index;
    let parentId = options.parentId !== undefined ? String(options.parentId) : undefined;
    // new rows of a data source go on top (the server places them once saved)
    if (index === undefined && parentId === undefined && !g.server.active) {
      const where = g.opts.newRowPosition ?? 'focused';
      const focused = g.selection.focus ? g.display.rows[g.selection.focus.rowIndex] : undefined;
      if (where === 'bottom') index = -1;
      else if (where === 'focused' && focused && !focused.group && !g.opts.groupBy.length) {
        // right after the focused row, as its sibling
        const siblings = focused.parent ? focused.parent.children! : g.rows.roots;
        index = siblings.indexOf(focused) + 1;
        parentId = focused.parent?.id;
      } else {
        // the top of the page in view, so the grid does not jump to the last page
        const first = g.display.rows.find((n) => !n.group && !n.loading && !n.parent);
        index = first ? Math.max(0, g.rows.roots.indexOf(first)) : 0;
      }
    }
    const nodes = g.rows.add(rows, index === -1 ? undefined : index, parentId);
    const entries = nodes.map((node) => {
      const list = node.parent ? node.parent.children! : g.rows.roots;
      return { node, index: list.indexOf(node) };
    });
    g.history.push({ kind: 'add', entries });
    g.renderer.refresh();
    if (options.focus !== false && nodes.length) {
      const at = g.view.reveal(nodes[0]);
      if (at >= 0) g.select.setFocus({ rowIndex: at, colIndex: g.firstDataCol() }, false);
    }
    g.events.emit('rowsAdded', { nodes });
    g.edits.emitHistory();
    return nodes;
  }

  /**
   * Marks rows deleted; new rows go at once. In spreadsheet mode references to rows that went
   * away give `#REF!` and those after them move up, in the same undo step.
   */
  deleteRows(target?: RowRef<T>[]): RowNode<T>[] {
    return this.g.sheetSvc.rowsFromCode(
      () => this.deleteRowsNow(target),
      (nodes) => nodes.length > 0,
    );
  }

  private deleteRowsNow(target?: RowRef<T>[]): RowNode<T>[] {
    const { g } = this;
    g.editing.commitQuietly();
    const nodes = target ? this.resolve(target) : this.targetNodes();
    if (!nodes.length || !g.events.ask('beforeRowsDelete', { nodes: [...nodes] })) return [];
    const { marked, removed } = g.rows.markDeleted(nodes);
    g.history.push({ kind: 'delete', marked, removed });
    const all = [...marked, ...removed.map((r) => r.node)];
    for (const n of all) n.selected = false;
    g.renderer.refresh();
    g.events.emit('rowsDeleted', { nodes: all });
    g.edits.emitHistory();
    return all;
  }

  /**
   * Moves rows before or after a row, or inside it (tree data). Returns false when nothing
   * moved: sorted, grouped or server rows, a drop on a moved row, or a canceled event.
   */
  moveRows(nodes: RowNode<T>[], target: RowNode<T>, position: RowDropPosition): boolean {
    const { g } = this;
    if (!g.canMoveRows || !nodes.length || target.group) return false;
    if (position === 'inside' && !g.rows.isTree) return false;
    const moving = new Set(nodes);
    for (let n: RowNode<T> | undefined = target; n; n = n.parent) if (moving.has(n)) return false;
    g.editing.commitQuietly();
    const ask = { nodes: [...nodes], target, position };
    if (!g.events.ask('beforeRowMove', ask)) return false;
    const { from, to } = g.rows.move(nodes, target, position);
    g.history.push({ kind: 'move', from, to });
    g.renderer.refresh();
    const at = g.view.reveal(to[0].node);
    if (at >= 0)
      g.select.setFocus(
        { rowIndex: at, colIndex: g.selection.focus?.colIndex ?? g.firstDataCol() },
        false,
      );
    g.events.emit('rowsMoved', { nodes: to.map((p) => p.node), target, position });
    g.edits.emitHistory();
    return true;
  }

  /**
   * Row drag by keys: moves the focused row one place up or down among its siblings (past the
   * next sibling in view), with the selected rows when it is selected, else with the rows of
   * the range it is in. Only the focused row's siblings move (tree data keeps its levels).
   * The focus and the range follow the rows; the move is read out.
   */
  moveFocusedRows(direction: 'up' | 'down'): boolean {
    const { g } = this;
    const f = g.selection.focus;
    if (!f || !g.canMoveRows) return false;
    const focused = g.display.rows[f.rowIndex];
    if (!focused || focused.group || focused.loading || focused.pinned) return false;
    const range = g.selection.range;
    const inRange =
      !!range && range.endRow > range.startRow && g.selection.inRange(f.rowIndex, f.colIndex);
    const picked = focused.selected
      ? g.select.selectedNodes()
      : inRange
        ? g.display.rows.slice(range!.startRow, range!.endRow + 1)
        : [focused];
    const along = new Set(picked.filter((n) => n.parent === focused.parent && !n.group));
    along.add(focused);
    const siblings = focused.parent ? focused.parent.children! : g.rows.roots;
    const moving = siblings.filter((n) => along.has(n));
    // the next sibling the user can see: a filtered-out one would make the move look void
    const shown = g.pipeline.rows;
    const up = direction === 'up';
    let target: RowNode<T> | undefined;
    const from = siblings.indexOf(moving[up ? 0 : moving.length - 1]);
    for (let i = from + (up ? -1 : 1); i >= 0 && i < siblings.length; i += up ? -1 : 1) {
      const s = siblings[i];
      if (!along.has(s) && shown.includes(s)) {
        target = s;
        break;
      }
    }
    if (!target || !this.moveRows(moving, target, up ? 'before' : 'after')) return false;
    // the focus stays on its row; a range of rows follows them
    const at = g.view.reveal(focused);
    if (at >= 0) {
      if (inRange) {
        const rows = moving.map((n) => g.view.reveal(n)).filter((i) => i >= 0);
        g.selection.setRange(
          {
            startRow: Math.min(...rows),
            endRow: Math.max(...rows),
            startCol: range!.startCol,
            endCol: range!.endCol,
          },
          { rowIndex: at, colIndex: f.colIndex },
        );
        g.select.afterChange();
      } else g.select.setFocus({ rowIndex: at, colIndex: f.colIndex }, false);
    }
    const list = focused.parent ? focused.parent.children! : g.rows.roots;
    const position = g.announcer.number(list.indexOf(moving[0]) + 1);
    const total = g.announcer.number(list.length);
    g.announcer.announce(
      moving.length === 1
        ? g.text('announceRowMoved', { position, total })
        : g.text('announceRowsMoved', {
            count: g.announcer.number(moving.length),
            position,
            total,
          }),
    );
    return true;
  }

  restoreRows(target?: RowRef<T>[]): void {
    const nodes = (target ? this.resolve(target) : this.targetNodes()).filter(
      (n) => n.state === 'deleted',
    );
    this.g.rows.unmarkDeleted(nodes);
    this.g.renderer.refresh();
    if (nodes.length) this.g.events.emit('rowsRestored', { nodes });
  }

  /** Turns ids, row objects or nodes into data nodes. */
  resolve(target: RowRef<T>[]): RowNode<T>[] {
    const all = this.g.rows.allNodes();
    return target
      .map((t) => {
        if (typeof t === 'string' || typeof t === 'number') return this.g.rows.get(String(t));
        if (t && typeof t === 'object' && 'data' in (t as any) && 'state' in (t as any))
          return t as RowNode<T>;
        return all.find((n) => n.data === t);
      })
      .filter((n): n is RowNode<T> => !!n && !n.group);
  }

  /** Selected rows, else rows in the range. */
  private targetNodes(): RowNode<T>[] {
    const { g } = this;
    const selected = g.select.selectedNodes();
    if (selected.length) return selected;
    const r = g.selection.range;
    if (!r) return [];
    const out: RowNode<T>[] = [];
    for (let i = r.startRow; i <= r.endRow; i++) {
      const n = g.display.rows[i];
      if (n && !n.group) out.push(n);
    }
    return out;
  }

  getValue(rowId: string | number, colId: string): any {
    const node = this.g.rows.get(String(rowId));
    const col = this.g.dataColumn(colId);
    return node && col ? col.getValue(node.data) : undefined;
  }

  setValue(rowId: string | number, colId: string, value: any): void {
    const node = this.g.rows.get(String(rowId));
    const col = this.g.dataColumn(colId);
    if (node && col) this.g.edits.apply([{ node, col, value }], 'api');
  }

  updateRow(rowId: string | number, values: Partial<T>): void {
    const { g } = this;
    const node = g.rows.get(String(rowId));
    if (!node) return;
    const items = Object.entries(values as object)
      .map(([k, value]) => ({
        node,
        col:
          g.dataColumn(k) ??
          (g.pivot.active ? g.pivot.sourceColumns() : g.columns).all.find((c) => c.field === k),
        value,
      }))
      .filter((x): x is CellUpdate<T> => !!x.col);
    g.edits.apply(items, 'api');
  }

  commit(): void {
    this.g.editing.commitQuietly();
    this.g.rows.commit();
    this.g.forgetGoneRows();
    this.g.history.clear();
    this.g.renderer.refresh();
    // the server has the saved rows now: load them again (new ids, sort places, totals)
    if (this.g.server.active) this.g.server.refresh();
    this.g.events.emit('changesCommitted', {});
    this.g.edits.emitHistory();
  }

  revert(): void {
    this.g.editing.commitQuietly();
    this.g.rows.revert();
    this.g.view.forgetText();
    this.g.history.clear();
    this.g.renderer.refresh();
    this.g.events.emit('changesReverted', {});
    this.g.edits.emitHistory();
  }
}
