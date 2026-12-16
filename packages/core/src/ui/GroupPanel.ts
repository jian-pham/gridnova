import type { GridCore } from '../core/GridCore';
import type { Column } from '../model/ColumnModel';
import { el } from './elements';

/**
 * A bar above the header (`groupPanel: true`): drag a column header onto it to group rows by
 * that column. The grouped columns show as chips, in order: drag a chip to reorder, × or
 * drag it off the bar to ungroup.
 */
export class GroupPanel<T> {
  readonly el: HTMLElement;

  constructor(private readonly g: GridCore<T>) {
    this.el = el('div', 'gn-group-panel');
    this.el.hidden = true;
    this.el.setAttribute('role', 'toolbar');
    g.events.on('groupByChanged', () => this.render());
  }

  get enabled(): boolean {
    const { g } = this;
    return !!g.opts.groupPanel && !g.rows.isTree && !g.pivot.active;
  }

  private columnOf(id: string): Column<T> | undefined {
    const { columns } = this.g;
    return columns.get(id) ?? columns.all.find((c) => c.field === id);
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
    if (!ids.length) {
      this.el.replaceChildren();
      el('span', 'gn-group-panel-hint', this.el).textContent = g.text('groupPanelEmpty');
      return;
    }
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
        x.setAttribute('aria-label', g.text('menuUngroup', { column: name }));
        x.addEventListener('pointerdown', (e) => e.stopPropagation());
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
    this.g.api.setGroupBy(this.g.opts.groupBy.filter((x) => x !== id));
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
