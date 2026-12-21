import type { Column } from '../model/ColumnModel';
import type { GridCore } from '../core/GridCore';
import { closest, el } from '../ui/elements';
import { resolveHeaderGroupMenu, resolveHeaderMenu } from '../ui/headerMenu';

/** Header clicks: sort, select-all, drag to reorder, drag to resize. */
export class HeaderHandler<T> {
  constructor(private readonly g: GridCore<T>) {}

  attach(): void {
    const { g } = this;
    g.listeners.on<MouseEvent>(g.frame.header.el, 'mousedown', (e) => this.onMouseDown(e));
    g.listeners.on<MouseEvent>(g.frame.header.el, 'click', (e) => {
      const toggle = (e.target as Element).closest?.<HTMLElement>('.gn-group-expand');
      if (toggle?.dataset.groupId) {
        const id = toggle.dataset.groupId;
        g.cols.setGroupOpened(id, !g.columns.isGroupOpen(id));
        return;
      }
      const btn = (e.target as Element).closest?.<HTMLElement>('.gn-filter-btn');
      const column = btn && this.leafAt(btn);
      if (column) {
        const menu = g.maybe('filterMenu');
        if (menu?.column === column) menu.close();
        else menu?.open(column, btn);
        return;
      }
      const hit = g.header.groupAt(e.target);
      if (!hit) return;
      g.events.emit('headerGroupClick', { ...hit, event: e });
      // a group header sorts by its first column; a handler can keep it from that
      if (e.defaultPrevented || (e.target as Element).closest?.('.gn-resize, .gn-header-tool'))
        return;
      const col = g.view.groupSortColumn(hit.group);
      if (col) g.view.cycleSort(col.colId, e.shiftKey || e.ctrlKey || e.metaKey);
    });
    g.listeners.on<MouseEvent>(g.frame.header.el, 'dblclick', (e) => {
      const column = this.leafAt(e.target);
      if (column && !(e.target as Element).closest('.gn-resize, .gn-filter-cell')) {
        g.events.emit('headerDoubleClick', { column, event: e });
      }
    });
    g.listeners.on<MouseEvent>(g.frame.header.el, 'contextmenu', (e) => this.onContextMenu(e));
  }

  /** The header or header group menu, from a right click or a long touch. */
  onContextMenu(e: MouseEvent): void {
    const { g } = this;
    {
      const hit = g.header.groupAt(e.target);
      if (hit) {
        g.events.emit('headerGroupContextMenu', { ...hit, event: e });
        // a handler that called preventDefault() shows its own menu
        if (e.defaultPrevented) return;
        const items = resolveHeaderGroupMenu(g, hit.group);
        if (!items.length) return;
        e.preventDefault();
        g.editing.commitQuietly();
        g.menu.open(items, e.clientX, e.clientY);
        return;
      }
      const column = this.leafAt(e.target);
      if (!column) return;
      g.events.emit('headerContextMenu', { column, event: e });
      // a handler that called preventDefault() shows its own menu
      if (e.defaultPrevented) return;
      const items = resolveHeaderMenu(g, column);
      if (!items.length) return;
      e.preventDefault();
      g.editing.commitQuietly();
      g.menu.open(items, e.clientX, e.clientY);
    }
  }

  leafAt(target: EventTarget | null): Column<T> | undefined {
    const cell = closest(target, '.gn-header-leaf', this.g.frame.header.el);
    return (cell && this.g.columns.get(cell.dataset.colId!)) || undefined;
  }

  onMouseDown(e: MouseEvent, options: { noClick?: boolean } = {}): void {
    const { g } = this;
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (target.closest('.gn-filter-cell, .gn-header-tool')) return;
    const cell = closest(target, '.gn-header-leaf', g.frame.header.el);
    const col = cell && g.columns.get(cell.dataset.colId!);
    if (!cell || !col) return;
    e.preventDefault();
    g.editing.commitQuietly();

    if (target.classList.contains('gn-resize')) return this.resize(e, col, cell);
    if (col.special === 'check') {
      if (g.opts.rowSelection !== 'multiple') return;
      const leaves = g.display.leaves;
      if (leaves.length && leaves.every((n) => n.selected)) g.select.deselectAll();
      else g.select.selectAll();
      return;
    }
    // the "#" corner selects every cell, as its row cells select whole rows
    if (col.special === 'rownum') {
      if (g.opts.enableRangeSelection) g.select.selectAllCells();
      return;
    }
    this.dragOrSort(e, col, options.noClick);
  }

  /** A click on a header: `headerClick`, then sort. */
  click(col: Column<T>, e: MouseEvent): void {
    const { g } = this;
    g.events.emit('headerClick', { column: col, event: e });
    if (g.view.isSortable(col)) g.view.cycleSort(col.colId, e.shiftKey || e.ctrlKey || e.metaKey);
  }

  /** A short click sorts; dragging more than 5px moves the column within its pane. */
  private dragOrSort(e: MouseEvent, col: Column<T>, noClick = false): void {
    const { g } = this;
    const [MOVE, UP] = pointerEvents(e);
    const startX = e.clientX;
    const movable = col.def.movable !== false && col.isData;
    // a header can also be dropped on the group panel
    const panel = g.maybe('groupPanel');
    const groupable = col.isData && !col.special && !!panel?.enabled;
    let overPanel = false;
    const pane = g.columns.paneOf(col);
    let ghost: HTMLElement | null = null;
    let marker: HTMLElement | null = null;
    let dropIndex = -1;

    const move = (ev: MouseEvent) => {
      if (!(movable || groupable) || (!ghost && Math.abs(ev.clientX - startX) < 5)) return;
      if (!ghost || !marker) {
        ghost = el('div', 'gn-drag-ghost', document.body);
        ghost.textContent = col.header;
        marker = el('div', 'gn-drop-marker', g.root);
        marker.style.height = `${g.frame.headerHeight}px`;
        g.root.classList.add('gn-dragging-col');
      }
      ghost.style.left = `${ev.clientX + 12}px`;
      ghost.style.top = `${ev.clientY + 12}px`;
      overPanel = groupable && !!panel?.contains(ev.clientX, ev.clientY);
      panel?.highlight(overPanel);
      marker.hidden = overPanel || !movable;
      if (overPanel || !movable) {
        dropIndex = -1;
        return;
      }
      // drop before the header under the pointer, or after the last one
      const cells = [...g.frame.header[pane].querySelectorAll<HTMLElement>('.gn-header-leaf')];
      const rootRect = g.root.getBoundingClientRect();
      const at = (x: number) => x - rootRect.left;
      // "before" a header is its left half, or its right half right to left
      const before = (r: DOMRect) =>
        g.rtl ? ev.clientX > r.left + r.width / 2 : ev.clientX < r.left + r.width / 2;
      dropIndex = -1;
      for (const hc of cells) {
        const r = hc.getBoundingClientRect();
        if (before(r)) {
          dropIndex = Number(hc.dataset.c);
          marker.style.left = `${at(g.rtl ? r.right : r.left)}px`;
          break;
        }
      }
      if (dropIndex < 0 && cells.length) {
        const last = cells[cells.length - 1].getBoundingClientRect();
        dropIndex = Number(cells[cells.length - 1].dataset.c) + 1;
        marker.style.left = `${at(g.rtl ? last.left : last.right)}px`;
      }
    };
    const up = (ev: MouseEvent) => {
      document.removeEventListener(MOVE, move);
      for (const type of UP) document.removeEventListener(type, up);
      if (!ghost) {
        if (!noClick && ev.type !== 'pointercancel') this.click(col, ev);
        return;
      }
      (ghost as HTMLElement).remove();
      (marker as HTMLElement | null)?.remove();
      g.root.classList.remove('gn-dragging-col');
      panel?.highlight(false);
      if (overPanel && panel && ev.type !== 'pointercancel') return panel.add(col);
      const from = g.columns.displayed.indexOf(col);
      if (dropIndex >= 0 && dropIndex !== from && dropIndex !== from + 1)
        g.cols.move(col.colId, dropIndex);
    };
    document.addEventListener(MOVE, move);
    for (const type of UP) document.addEventListener(type, up);
  }

  private resize(e: MouseEvent, col: Column<T>, cell: HTMLElement): void {
    const { g } = this;
    const [MOVE, UP] = pointerEvents(e);
    const startX = e.clientX;
    const startW = col.width;
    g.root.classList.add('gn-resizing');
    cell.classList.add('gn-header-resizing');
    let frame = 0;
    const move = (ev: MouseEvent) => {
      const dx = g.rtl ? startX - ev.clientX : ev.clientX - startX;
      const w = Math.max(col.minWidth, Math.min(col.maxWidth, startW + dx));
      if (w === col.width) return;
      col.width = w;
      col.flexLocked = true; // a resized flex column keeps its width
      g.columns.layout();
      frame ||= requestAnimationFrame(() => {
        frame = 0;
        g.renderer.redraw();
      });
    };
    const up = () => {
      document.removeEventListener(MOVE, move);
      for (const type of UP) document.removeEventListener(type, up);
      g.root.classList.remove('gn-resizing');
      g.events.emit('columnResized', { colId: col.colId, width: col.width });
    };
    document.addEventListener(MOVE, move);
    for (const type of UP) document.addEventListener(type, up);
  }
}

/** Move and end events that follow a press: mouse events, or pointer events for touch and pen. */
function pointerEvents(
  e: MouseEvent,
): ['mousemove' | 'pointermove', Array<'mouseup' | 'pointerup' | 'pointercancel'>] {
  const touch = 'pointerType' in e && (e as PointerEvent).pointerType !== 'mouse';
  return touch ? ['pointermove', ['pointerup', 'pointercancel']] : ['mousemove', ['mouseup']];
}
