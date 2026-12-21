import type { GridCore } from '../core/GridCore';
import type { Column } from '../model/ColumnModel';
import type { ColumnDef } from '../types';
import { resolveHeaderGroupMenu, resolveHeaderMenu } from '../ui/headerMenu';
import { keysOf, matchesAny } from './keys';

/** Pixels a keyboard resize step moves the column edge; Shift moves it further. */
export const RESIZE_STEP = 10;
export const RESIZE_STEP_LARGE = 50;

/** A header cell the keyboard is on: a column, and a group level or the column's own header. */
export interface HeaderFocus {
  colIndex: number;
  /** 0 is the top group row; `column.groups.length` is the column's own header. */
  level: number;
}

let seq = 0;

/**
 * The keyboard in the header. ↑ on the first row moves into the column's header; there ← → move
 * along the headers, ↑ ↓ between a column and its groups, ↓ from a column's header goes back to
 * the rows. Enter sorts (Shift+Enter adds to the sort; on a group, by its first column), or
 * opens and closes a collapsible group; Space toggles the select-all checkbox; Alt+↓ opens the filter popup; Shift+F10 or the
 * menu key the header menu; Alt+→ / Alt+← widen and narrow the column, or on a group's cell
 * its columns in proportion (`widenColumn`, `narrowColumn`; Shift for a larger step); Escape
 * goes back to the rows. The root keeps the focus, as for cells: `aria-activedescendant`
 * points at the header cell.
 */
export class HeaderKeyboard<T> {
  focus: HeaderFocus | null = null;
  private readonly id = `gn-header-focus-${++seq}`;

  constructor(private readonly g: GridCore<T>) {}

  get active(): boolean {
    return !!this.focus;
  }

  /** Moves the keyboard to the header of a column. */
  enter(colIndex: number): void {
    const col = this.g.columns.displayed[colIndex];
    if (!col) return;
    this.focus = { colIndex, level: col.groups.length };
    this.scrollTo(colIndex);
    this.paint();
  }

  /** Scrolls the column into view, leaving the rows where they are. */
  private scrollTo(colIndex: number): void {
    // row -1 is above every row (and frozen row): only the column is brought into view
    this.g.frame.ensureVisible(-1, colIndex);
  }

  /** Back to the cells (the cell focus is where it was). */
  leave(): void {
    if (!this.focus) return;
    this.focus = null;
    this.paint();
    this.g.renderer.paint();
  }

  /** Handles a key while the header has the keyboard; true when it did. */
  onKey(e: KeyboardEvent, key: string): boolean {
    const { g } = this;
    const f = this.focus;
    if (!f) return false;
    const cols = g.columns.displayed;
    const col = cols[f.colIndex];
    if (!col) {
      this.leave();
      return false;
    }
    const ctrl = e.ctrlKey || e.metaKey;
    const leaf = f.level >= col.groups.length;
    const group = leaf ? undefined : col.groups[f.level];
    const handled = () => {
      e.preventDefault();
      return true;
    };
    const resize = this.resizeDirection(e);
    if (resize) {
      // on a group's cell too: Alt+← is the browser's Back, which must not leave the page
      if (leaf) this.resize(col, resize, e.shiftKey);
      else if (group) this.resizeGroup(f, group, resize, e.shiftKey);
      return handled();
    }
    switch (key) {
      case 'ArrowLeft':
      case 'ArrowRight': {
        if (ctrl || e.shiftKey) return handled();
        const dir = key === 'ArrowRight' ? 1 : -1;
        let c = f.colIndex + dir;
        // a group cell spans its columns: step past all of them
        if (group) while (cols[c]?.groups[f.level] === group) c += dir;
        if (c < 0 || c >= cols.length) return handled();
        // a column's own header goes to the next one's; a group row stays on its row if it can
        const depth = cols[c].groups.length;
        this.move({ colIndex: c, level: leaf ? depth : Math.min(f.level, depth) });
        return handled();
      }
      case 'ArrowUp':
        if (e.altKey || ctrl) return handled();
        if (f.level > 0) this.move({ colIndex: f.colIndex, level: f.level - 1 });
        return handled();
      case 'ArrowDown':
        if (e.altKey) {
          if (leaf) this.openFilter(col);
          return handled();
        }
        if (ctrl) return handled();
        if (!leaf) this.move({ colIndex: f.colIndex, level: f.level + 1 });
        else this.toRows();
        return handled();
      case 'Home':
      case 'End': {
        const c = key === 'Home' ? 0 : cols.length - 1;
        this.move({ colIndex: c, level: Math.min(f.level, cols[c].groups.length) });
        return handled();
      }
      case 'Escape':
        this.toRows();
        return handled();
      case 'Tab':
        // the cells take Tab as they always do
        this.toRows();
        return false;
      case 'Enter':
        if (group) {
          // a collapsible group opens and closes; another sorts by its first column, as a click
          const id = g.columns.groupIdOf(group);
          const by = g.view.groupSortColumn(group);
          if (id && g.columns.isCollapsible(group))
            g.cols.setGroupOpened(id, !g.columns.isGroupOpen(id));
          else if (by) g.view.cycleSort(by.colId, e.shiftKey || ctrl);
        } else if (col.special === 'check') this.toggleAll();
        else if (g.view.isSortable(col)) g.view.cycleSort(col.colId, e.shiftKey || ctrl);
        return handled();
      case ' ':
        if (leaf && col.special === 'check') this.toggleAll();
        return handled();
      case 'F10':
        if (!e.shiftKey) return false;
        this.openMenu(col, group);
        return handled();
      case 'ContextMenu':
        this.openMenu(col, group);
        return handled();
    }
    return false;
  }

  /** 1 to widen, -1 to narrow, 0 when the key is neither. Mirrored arrows in right to left. */
  private resizeDirection(e: KeyboardEvent): 1 | -1 | 0 {
    const { g } = this;
    const keys = g.opts.keyBindings;
    let dir: 1 | -1 | 0 = matchesAny(e, keysOf(keys, 'widenColumn'))
      ? 1
      : matchesAny(e, keysOf(keys, 'narrowColumn'))
        ? -1
        : 0;
    // the column's far edge is on its left: ← moves it outwards
    if (dir && g.rtl && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) dir = dir > 0 ? -1 : 1;
    return dir;
  }

  /** Moves the column's far edge by a step, within its min and max width, and says the width. */
  private resize(col: Column<T>, dir: 1 | -1, large: boolean): void {
    const { g } = this;
    if (col.def.resizable === false || !g.protection.allows('allowFormatColumns')) return;
    const step = large ? RESIZE_STEP_LARGE : RESIZE_STEP;
    g.editing.commitQuietly();
    g.cols.setWidth(col.colId, col.width + dir * step);
    g.announcer.announce(g.announcer.widthText(col.colId, col.width));
  }

  /**
   * Moves a group's far edge by a step: its columns under the focused group cell (those that
   * can be resized) share the step in proportion to their widths, each within its min and max
   * width. Says the group's new width.
   */
  private resizeGroup(f: HeaderFocus, group: ColumnDef<T>, dir: 1 | -1, large: boolean): void {
    const { g } = this;
    const cols = g.columns.displayed;
    const inGroup = (c: number) => cols[c]?.groups[f.level] === group;
    // the group cell the keyboard is on: its run of columns (a pinned part has a cell of its own)
    let c0 = f.colIndex;
    let c1 = f.colIndex;
    while (inGroup(c0 - 1)) c0--;
    while (inGroup(c1 + 1)) c1++;
    const span = cols.slice(c0, c1 + 1);
    const sized = span.filter((c) => c.def.resizable !== false);
    if (!sized.length || !g.protection.allows('allowFormatColumns')) return;
    const step = (large ? RESIZE_STEP_LARGE : RESIZE_STEP) * dir;
    g.editing.commitQuietly();
    g.cols.setWidths(proportionalWidths(sized, step));
    const width = span.reduce((sum, c) => sum + c.width, 0);
    g.announcer.announce(g.announcer.namedWidthText(group.header ?? '', width));
  }

  private move(to: HeaderFocus): void {
    this.focus = to;
    this.scrollTo(to.colIndex);
    this.paint();
  }

  /** Down from a column header: the first row in view, same column. */
  private toRows(): void {
    const { g } = this;
    const f = this.focus;
    this.focus = null;
    this.paint();
    if (!f || !g.display.rows.length) return g.renderer.paint();
    const s = g.frame.scroller.scrollTop;
    let row = Math.max(0, g.heights.indexAt(s));
    // sticky group rows cover the top: the first row below them
    while (row < g.display.rows.length - 1 && g.heights.top(row) < s + g.stickyRows.cover(row))
      row++;
    g.select.setFocus({ rowIndex: row, colIndex: f.colIndex }, false);
  }

  private toggleAll(): void {
    const { g } = this;
    if (g.opts.rowSelection !== 'multiple') return;
    const leaves = g.display.leaves;
    if (leaves.length && leaves.every((n) => n.selected)) g.select.deselectAll();
    else g.select.selectAll();
  }

  private openFilter(col: Column<T>): void {
    const { g } = this;
    const menu = g.maybe('filterMenu');
    if (!menu?.enabled(col)) return;
    const cell = this.cell();
    const btn = cell?.querySelector<HTMLElement>('.gn-filter-btn') ?? cell ?? undefined;
    menu.open(col, btn);
  }

  private openMenu(col: Column<T>, group: ColumnDef<T> | undefined): void {
    const { g } = this;
    const items = group ? resolveHeaderGroupMenu(g, group) : resolveHeaderMenu(g, col);
    if (!items.length) return;
    const box = this.cell()?.getBoundingClientRect();
    g.editing.commitQuietly();
    g.menu.open(items, box ? box.left : 0, box ? box.bottom : 0);
  }

  /** The header cell the keyboard is on (in the pane of its column). */
  cell(): HTMLElement | null {
    const { g } = this;
    const f = this.focus;
    if (!f) return null;
    const col = g.columns.displayed[f.colIndex];
    if (!col) return null;
    const header = g.frame.header.el;
    if (f.level >= col.groups.length)
      return header.querySelector<HTMLElement>(`.gn-header-leaf[data-c="${f.colIndex}"]`);
    for (const cell of header.querySelectorAll<HTMLElement>(
      `.gn-header-group[data-level="${f.level}"]`,
    )) {
      if (Number(cell.dataset.c0) <= f.colIndex && Number(cell.dataset.c1) >= f.colIndex)
        return cell;
    }
    return null;
  }

  /** Marks the header cell and points the root at it; runs after each header paint. */
  paint(): void {
    const { g } = this;
    const header = g.frame.header.el;
    const was = header.querySelector<HTMLElement>('.gn-header-focused');
    const cell = this.cell();
    if (was && was !== cell) {
      was.classList.remove('gn-header-focused');
      if (was.id === this.id) was.removeAttribute('id');
    }
    if (!cell) return;
    cell.classList.add('gn-header-focused');
    cell.id = this.id;
    g.grid.setAttribute('aria-activedescendant', this.id);
  }
}

/**
 * New widths for columns sharing a step of `delta` pixels in proportion to their widths,
 * whole pixels that add up to the step (largest remainders get the leftover pixels).
 */
export function proportionalWidths<T>(
  cols: readonly Column<T>[],
  delta: number,
): Map<string, number> {
  const total = cols.reduce((sum, c) => sum + c.width, 0) || cols.length;
  const shares = cols.map((c) => (delta * (c.width || 1)) / total);
  const whole = shares.map((s) => Math.trunc(s));
  let left = Math.round(delta - whole.reduce((sum, w) => sum + w, 0));
  const order = shares
    .map((s, i) => ({ i, rest: Math.abs(s - whole[i]) }))
    .sort((a, b) => b.rest - a.rest);
  for (const { i } of order) {
    if (!left) break;
    whole[i] += Math.sign(left);
    left -= Math.sign(left);
  }
  return new Map(cols.map((c, i) => [c.colId, c.width + whole[i]]));
}
