import type { ColumnDef, ColumnState, PinSide } from '../types';
import type { SpecialColumn } from '../model/ColumnModel';
import type { GridCore } from '../core/GridCore';
import { TREE_INDENT } from '../ui/CellView';
import { el } from '../ui/elements';
import { INFER_SAMPLE, inferType } from '../model/infer';
import { sheetOptions } from '../ui/SheetBar';

/** Column definitions, visibility, pinning, width and order. */
export class ColumnService<T> {
  constructor(private readonly g: GridCore<T>) {}

  /** Builds leaf columns from the options, with the built-in special columns first. */
  setup(): void {
    const { opts } = this.g;
    const specials: SpecialColumn[] = [];
    if (opts.checkboxColumn) specials.push('check');
    if (opts.rowNumbers || sheetOptions(opts.spreadsheet)?.rowNumbers) specials.push('rownum');
    if (opts.statusColumn) specials.push('status');
    if (opts.responsive) specials.push('expand');
    if (opts.listView) specials.push('list');
    if (opts.rowEditActions) specials.push('actions');
    this.g.columns.setColumns(opts.columns, opts.defaultColumn, specials, this.g.registry.presets);
    // cards that fit their content are measured like autoHeight cells
    const list = this.g.columns.get('__list');
    if (list) list.def.autoHeight = opts.listView?.rowHeight === 'auto';
    // frozen columns are pinned again after the columns are made anew
    this.g.sheetSvc.applyFreeze();
    this.g.columns.refresh();
    this.inferTypes();
  }

  /**
   * `inferTypes`: gives columns without `type` the type their values fit, from the first rows.
   * Returns whether a column's type changed.
   */
  inferTypes(): boolean {
    const { g } = this;
    const option = g.opts.inferTypes;
    const sample =
      typeof option === 'number' ? Math.max(1, Math.floor(option)) : option ? INFER_SAMPLE : 0;
    const rows: T[] = [];
    if (sample) {
      // the top rows are enough: no walk over a whole tree of a million rows
      for (const n of g.rows.roots) {
        if (n.group || n.loading) continue;
        rows.push(n.data);
        if (rows.length >= sample) break;
      }
    }
    let changed = false;
    for (const col of g.columns.all) {
      const d = col.def;
      const skip =
        !sample ||
        !col.isData ||
        d.type !== undefined ||
        d.options !== undefined ||
        !!d.lookup ||
        d.formula !== undefined ||
        !!d.formulas;
      const next = skip ? undefined : inferType(rows.map((r) => col.getRaw(r)));
      if (col.inferredType !== next) {
        col.inferredType = next;
        changed = true;
      }
    }
    return changed;
  }

  setColumns(columns: ColumnDef<T>[]): void {
    this.g.editing.commitQuietly();
    this.g.opts.columns = columns;
    this.setup();
    this.g.view.forgetText();
    this.g.renderer.refresh();
    this.g.events.emit('columnsChanged', { columns: [...this.g.columns.all] });
  }

  getColumns(): ColumnState<T>[] {
    const { columns } = this.g;
    // hidden columns and columns of closed header groups after the shown ones
    const shown = new Set(columns.shown);
    return [...columns.shown, ...columns.all.filter((c) => !shown.has(c))]
      .filter((c) => c.isData)
      .map((c) => ({
        colId: c.colId,
        header: c.header,
        width: c.width,
        pinned: c.pinned,
        hidden: c.hidden,
        def: c.def,
      }));
  }

  setVisible(colId: string, visible: boolean): void {
    const { g } = this;
    const col = g.columns.get(colId);
    if (!col || col.hidden === !visible) return;
    g.editing.commitQuietly();
    col.hidden = !visible;
    g.columns.refresh();
    g.selection.clamp(g.display.rows.length, g.columns.displayed.length);
    g.renderer.redraw();
    g.events.emit('columnVisible', { colId, visible });
  }

  /** Opens or closes a collapsible header group (one with `columnGroupShow` children). */
  setGroupOpened(groupId: string, open: boolean): void {
    const { g } = this;
    const now = g.columns.isGroupOpen(groupId);
    if (now === undefined || now === open) return;
    g.editing.commitQuietly();
    g.columns.setGroupOpen(groupId, open);
    g.selection.clamp(g.display.rows.length, g.columns.displayed.length);
    g.renderer.redraw();
    g.events.emit('columnGroupOpened', { groupId, opened: open });
  }

  setPinned(colId: string, pinned: PinSide | undefined | null): void {
    const { g } = this;
    const col = g.columns.get(colId);
    if (!col) return;
    g.editing.commitQuietly();
    col.pinned = pinned ?? undefined;
    g.columns.refresh();
    g.renderer.redraw();
    g.events.emit('columnPinned', { colId, pinned: col.pinned });
  }

  setWidth(colId: string, width: number): void {
    const col = this.g.columns.get(colId);
    if (!col) return;
    col.width = Math.max(col.minWidth, Math.min(col.maxWidth, width));
    col.flexLocked = true; // neither flex nor fitColumns override a width set in code
    this.g.columns.layout();
    this.g.renderer.redraw();
    this.g.events.emit('columnResized', { colId, width: col.width });
  }

  /**
   * Sets several widths with one layout and redraw (a column group resized by keys);
   * `columnResized` fires for each column that changed.
   */
  setWidths(widths: ReadonlyMap<string, number>): void {
    const changed: Array<{ colId: string; width: number }> = [];
    for (const [colId, width] of widths) {
      const col = this.g.columns.get(colId);
      if (!col) continue;
      const w = Math.max(col.minWidth, Math.min(col.maxWidth, width));
      if (w === col.width) continue;
      col.width = w;
      col.flexLocked = true;
      changed.push({ colId, width: w });
    }
    if (!changed.length) return;
    this.g.columns.layout();
    this.g.renderer.redraw();
    for (const c of changed) this.g.events.emit('columnResized', c);
  }

  move(colId: string, toIndex: number): void {
    if (!this.g.events.ask('beforeColumnMove', { colId, toIndex })) return;
    this.g.columns.move(colId, toIndex);
    this.g.renderer.redraw();
    this.g.events.emit('columnMoved', {
      colId,
      toIndex: this.g.columns.displayed.findIndex((c) => c.colId === colId),
    });
  }

  /**
   * Moves a column before another one in the full column order (hidden columns included),
   * or to the end with null. Pinned columns stay on their side.
   */
  moveBefore(colId: string, beforeId: string | null): void {
    const { g } = this;
    const col = g.columns.get(colId);
    if (!col || colId === beforeId) return;
    const all = g.columns.all;
    const rest = all.filter((c) => c !== col);
    const target = beforeId === null ? -1 : rest.findIndex((c) => c.colId === beforeId);
    const order = [...rest];
    order.splice(target < 0 ? order.length : target, 0, col);
    const toIndex = order.filter((c) => !c.hidden && !c.groupCollapsed).indexOf(col);
    if (!g.events.ask('beforeColumnMove', { colId, toIndex })) return;
    g.editing.commitQuietly();
    all.splice(0, all.length, ...order);
    g.columns.refresh();
    g.renderer.redraw();
    g.events.emit('columnMoved', {
      colId,
      toIndex: g.columns.displayed.findIndex((c) => c.colId === colId),
    });
  }

  /** Fits each column to its header and the first 200 displayed rows. */
  autoSize(colIds?: string[]): void {
    const { g } = this;
    const measure = el('span', 'gn-measure', g.root);
    const sample = g.display.rows.slice(0, 200);
    for (const col of g.columns.displayed) {
      if (!col.isData || (colIds && !colIds.includes(col.colId))) continue;
      measure.textContent = col.header;
      let w = measure.offsetWidth + 40;
      const indented = col === g.treeColumn && g.hierarchical;
      for (const node of sample) {
        measure.textContent = node.group
          ? node.group.label
          : col.format(col.getValue(node.data), g.cellParams(node, col, -1), g.opts.locale);
        w = Math.max(w, measure.offsetWidth + 24 + (indented ? (node.level + 1) * TREE_INDENT : 0));
      }
      if (w > 24) {
        col.width = Math.max(col.minWidth, Math.min(col.maxWidth, Math.ceil(w)));
        col.flexLocked = true;
      }
    }
    measure.remove();
    g.columns.layout();
    g.renderer.redraw();
  }
}
