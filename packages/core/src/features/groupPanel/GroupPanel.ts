import type { GridCore } from '../../core/GridCore';
import type { Column } from '../../model/ColumnModel';
import type { KeyAction } from '../../types';
import { keysOf, matchesAny } from '../../interaction/keys';
import { el } from '../../ui/elements';
import type { FeatureService } from '../../core/modules';

declare module '../../core/modules' {
  interface FeatureServices<T> {
    /** The group panel (`groupPanel`). */
    groupPanel: GroupPanel<T>;
  }
}

/** The group panel's own key actions, in the order a key is tried against them. */
const PANEL_ACTIONS: readonly KeyAction[] = ['ungroup', 'groupEarlier', 'groupLater'];

/**
 * A bar above the header (`groupPanel: true`): drag a column header onto it to group rows by
 * that column. The grouped columns show as chips, in order: drag a chip to reorder, × or
 * drag it off the bar to ungroup.
 *
 * Keyboard: the bar is a toolbar with one Tab stop, the × of a chip (the last one used, else
 * the first). ← → move between the chips, Home / End to the first and last; Delete, Backspace,
 * Enter or Space ungroup; Alt+← / Alt+→ move the chip earlier or later (`ungroup`,
 * `groupEarlier`, `groupLater` in `keyBindings`). The change is read out by the
 * grid's live region ("Grouped by Product, Region").
 */
export class GroupPanel<T> implements FeatureService {
  readonly el: HTMLElement;
  /** The chip that holds the Tab stop (its column id). */
  private current: string | null = null;

  constructor(private readonly g: GridCore<T>) {
    this.el = el('div', 'gn-group-panel');
    g.frame.mount(this.el, 'top', 30);
    this.el.hidden = true;
    this.el.setAttribute('role', 'toolbar');
    this.el.addEventListener('keydown', (e) => this.onKey(e));
    g.events.on('groupByChanged', () => this.render());
  }

  get enabled(): boolean {
    const { g } = this;
    return !!g.opts.groupPanel && !g.rows.isTree && !g.pivot.active;
  }

  private columnOf(id: string): Column<T> | undefined {
    return this.g.columns.find(id);
  }

  beforeLayout(): void {
    this.render();
  }

  /** Draws the bar; called on every redraw of the grid. */
  render(): void {
    const { g } = this;
    const on = this.enabled;
    this.el.hidden = !on;
    g.root.classList.toggle('gn-has-group-panel', on);
    if (!on) return;
    this.el.setAttribute('aria-label', g.text('groupPanelLabel'));
    const ids = g.opts.groupBy;
    // a chip the keyboard is on gets it back after the redraw
    const focused = this.el.contains(document.activeElement)
      ? ((document.activeElement as HTMLElement).closest<HTMLElement>('.gn-group-chip')?.dataset
          .id ?? null)
      : null;
    if (!ids.length) {
      this.el.replaceChildren();
      el('span', 'gn-group-panel-hint', this.el).textContent = g.text('groupPanelEmpty');
      // the last chip went: the keyboard goes back to the rows
      if (focused !== null) g.grid.focus({ preventScroll: true });
      return;
    }
    if (this.current === null || !ids.includes(this.current)) this.current = ids[0];
    const shortcuts = this.shortcuts();
    this.el.replaceChildren(
      ...ids.map((id) => {
        const col = this.columnOf(id);
        const name = col?.header ?? id;
        const chip = el('span', 'gn-group-chip');
        chip.dataset.id = id;
        el('span', 'gn-group-chip-label', chip).textContent = name;
        chip.addEventListener('pointerdown', (e) => this.dragChip(e, id, chip));
        const x = el('button', 'gn-group-chip-remove', chip) as HTMLButtonElement;
        x.type = 'button';
        x.textContent = '×';
        x.tabIndex = id === this.current ? 0 : -1;
        x.setAttribute('aria-label', g.text('menuUngroup', { column: name }));
        if (shortcuts) x.setAttribute('aria-keyshortcuts', shortcuts);
        x.addEventListener('pointerdown', (e) => e.stopPropagation());
        x.addEventListener('focus', () => this.setCurrent(id));
        x.addEventListener('click', () => this.ungroup(id));
        return chip;
      }),
    );
    // a › between chips: rows are grouped by the first, then the next
    const chips = [...this.el.querySelectorAll<HTMLElement>('.gn-group-chip')];
    chips.slice(1).forEach((chip) => {
      const sep = el('span', 'gn-group-chip-sep');
      sep.textContent = '›';
      sep.setAttribute('aria-hidden', 'true');
      chip.before(sep);
    });
    if (focused !== null) this.focusChip(this.current);
  }

  /** The panel's keys as `aria-keyshortcuts` reads them ("Delete Alt+ArrowLeft"). */
  private shortcuts(): string {
    const keys = this.g.opts.keyBindings;
    return PANEL_ACTIONS.flatMap((a) => keysOf(keys, a))
      .map((k) => k.replace(/\bMod\b/i, 'Control').replace(/\bCmd\b/i, 'Meta'))
      .join(' ');
  }

  /** Moves the Tab stop to a chip. */
  private setCurrent(id: string): void {
    if (this.current === id) return;
    this.current = id;
    for (const b of this.el.querySelectorAll<HTMLElement>('.gn-group-chip-remove'))
      b.tabIndex = b.closest<HTMLElement>('.gn-group-chip')?.dataset.id === id ? 0 : -1;
  }

  private focusChip(id: string | null): void {
    if (id === null) return;
    this.setCurrent(id);
    for (const chip of this.el.querySelectorAll<HTMLElement>('.gn-group-chip'))
      if (chip.dataset.id === id)
        chip.querySelector<HTMLElement>('.gn-group-chip-remove')?.focus({ preventScroll: true });
  }

  private onKey(e: KeyboardEvent): void {
    const { g } = this;
    const chip = (e.target as Element).closest?.<HTMLElement>('.gn-group-chip');
    const id = chip?.dataset.id;
    if (!id || e.isComposing) return;
    const ids = g.opts.groupBy;
    const at = ids.indexOf(id);
    if (at < 0) return;
    const keys = g.opts.keyBindings;
    // right to left the chips run from the right: the arrows swap
    const mirror = (dir: 1 | -1) => (g.rtl ? (-dir as 1 | -1) : dir);
    const isArrow = e.key === 'ArrowLeft' || e.key === 'ArrowRight';
    const flip = (dir: 1 | -1) => (isArrow ? mirror(dir) : dir);
    let action: KeyAction | null = null;
    for (const a of PANEL_ACTIONS) if (matchesAny(e, keysOf(keys, a))) action = action ?? a;
    if (action === 'ungroup') {
      e.preventDefault();
      return this.ungroup(id);
    }
    if (action === 'groupEarlier' || action === 'groupLater') {
      e.preventDefault();
      return this.reorder(id, at + flip(action === 'groupLater' ? 1 : -1));
    }
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) {
      // Alt+← is the browser's Back: not while the keyboard is on a chip
      if (e.altKey && isArrow) e.preventDefault();
      return;
    }
    let to: number;
    if (e.key === 'ArrowLeft') to = at + mirror(-1);
    else if (e.key === 'ArrowRight') to = at + mirror(1);
    else if (e.key === 'Home') to = 0;
    else if (e.key === 'End') to = ids.length - 1;
    else return;
    e.preventDefault();
    if (to >= 0 && to < ids.length) this.focusChip(ids[to]);
  }

  /** Moves a grouping to another place in the order. */
  private reorder(id: string, to: number): void {
    const ids = this.g.opts.groupBy;
    if (to < 0 || to >= ids.length) return;
    const rest = ids.filter((x) => x !== id);
    rest.splice(to, 0, id);
    this.current = id;
    this.g.api.setGroupBy(rest);
  }

  /** True when the point is over the bar (a header being dragged onto it). */
  contains(clientX: number, clientY: number): boolean {
    if (!this.enabled) return false;
    const r = this.el.getBoundingClientRect();
    return clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom;
  }

  /** Marks the bar while a header is dragged over it. */
  highlight(on: boolean): void {
    this.el.classList.toggle('gn-group-panel-over', on);
  }

  /** Groups by a column dropped on the bar, after the ones already grouped. */
  add(col: Column<T>): void {
    const ids = this.g.opts.groupBy;
    if (ids.includes(col.colId) || (!!col.field && ids.includes(col.field))) return;
    this.g.api.setGroupBy([...ids, col.colId]);
  }

  private ungroup(id: string): void {
    const ids = this.g.opts.groupBy;
    // the Tab stop goes to the chip that takes its place, else the one before it
    const at = ids.indexOf(id);
    const rest = ids.filter((x) => x !== id);
    if (this.current === id) this.current = rest[Math.min(at, rest.length - 1)] ?? null;
    this.g.api.setGroupBy(rest);
  }

  /** Drags a chip: along the bar to reorder, off it to ungroup. */
  private dragChip(e: PointerEvent, id: string, chip: HTMLElement): void {
    if (e.button !== 0) return;
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    let moved = false;
    let before: string | null = null;
    let outside = false;
    const move = (ev: PointerEvent) => {
      if (!moved && Math.hypot(ev.clientX - startX, ev.clientY - startY) < 5) return;
      moved = true;
      chip.classList.add('gn-dragging');
      chip.style.transform = `translate(${ev.clientX - startX}px, ${ev.clientY - startY}px)`;
      const r = this.el.getBoundingClientRect();
      outside = ev.clientY < r.top - 24 || ev.clientY > r.bottom + 24;
      chip.classList.toggle('gn-group-chip-out', outside);
      before = null;
      for (const other of this.el.querySelectorAll<HTMLElement>('.gn-group-chip')) {
        if (other === chip) continue;
        const o = other.getBoundingClientRect();
        const half = o.left + o.width / 2;
        if (this.g.rtl ? ev.clientX > half : ev.clientX < half) {
          before = other.dataset.id!;
          break;
        }
      }
    };
    const up = () => {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
      document.removeEventListener('pointercancel', up);
      chip.classList.remove('gn-dragging', 'gn-group-chip-out');
      chip.style.transform = '';
      if (!moved) return;
      if (outside) return this.ungroup(id);
      const rest = this.g.opts.groupBy.filter((x) => x !== id);
      const at = before === null ? rest.length : rest.indexOf(before);
      rest.splice(at, 0, id);
      if (rest.join('\u0000') !== this.g.opts.groupBy.join('\u0000')) this.g.api.setGroupBy(rest);
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
    document.addEventListener('pointercancel', up);
  }
}
