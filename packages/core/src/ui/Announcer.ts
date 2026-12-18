import type { GridCore } from '../core/GridCore';
import type { SortItem } from '../types';
import { el } from './elements';

/**
 * How long a message waits before it is written: changes that come in a burst (typing in the
 * filter row, holding Alt+→ on a header) are read once, as the last of them.
 */
export const ANNOUNCE_DELAY = 300;

/**
 * A polite live region beside the grid that tells screen readers what a sort, filter or
 * grouping change did ("Sorted by Amount, descending"), which they cannot hear from
 * `aria-sort` or `aria-rowcount` changing. Visually hidden; `announcements: false` silences it.
 */
export class Announcer<T> {
  readonly el: HTMLElement;
  private timer = 0;

  constructor(private readonly g: GridCore<T>) {
    this.el = el('div', 'gn-live');
    this.el.setAttribute('aria-live', 'polite');
    this.el.setAttribute('aria-atomic', 'true');
  }

  /** Listens to the view changes it reads out. */
  setup(): void {
    const { g } = this;
    g.events.on('sortChanged', ({ sort }) => this.announce(this.sortText(sort)));
    g.events.on('filterChanged', () => this.announce(this.filterText()));
    g.events.on('groupByChanged', ({ groupBy }) => this.announce(this.groupText(groupBy)));
  }

  /** Reads a message out after a short pause; a newer message replaces one still waiting. */
  announce(message: string): void {
    const { g } = this;
    if (!g.started || g.opts.announcements === false || !message) return;
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => {
      // the same text again is no change to the region: a no-break space makes it one
      this.el.textContent = this.el.textContent === message ? `${message}\u00a0` : message;
    }, ANNOUNCE_DELAY);
  }

  private name(colId: string): string {
    const col = this.g.columns.get(colId) ?? this.g.columns.find(colId);
    return col?.header || colId;
  }

  sortText(sort: SortItem[]): string {
    const { g } = this;
    if (!sort.length) return g.text('announceUnsorted');
    const parts = sort.map((s) =>
      g.text(s.dir === 'desc' ? 'announceSortDesc' : 'announceSortAsc', {
        column: this.name(s.colId),
      }),
    );
    return g.text('announceSorted', { columns: parts.join(g.text('announceSortThen')) });
  }

  filterText(): string {
    const { g } = this;
    const { state } = g;
    const count =
      Object.keys(state.filter).length +
      (state.quickFilter.trim() ? 1 : 0) +
      (state.advancedFilter ? 1 : 0);
    const filters =
      count === 0
        ? g.text('announceNoFilters')
        : count === 1
          ? g.text('announceFilterOne')
          : g.text('announceFilters', { count: this.number(count) });
    // rows from a dataSource are not known yet: the count alone
    if (g.server.active) return filters;
    const shown = g.pipeline.leaves.length;
    const all = g.rows.allNodes().filter((n) => !n.group && n.state !== 'deleted').length;
    const rows =
      shown === all
        ? g.text('statusRows', { count: this.number(all) })
        : g.text('statusRowsFiltered', { shown: this.number(shown), total: this.number(all) });
    return g.text('announceFilterRows', { filters, rows });
  }

  groupText(groupBy: string[]): string {
    const { g } = this;
    if (!groupBy.length) return g.text('announceUngrouped');
    return g.text('announceGrouped', { columns: this.list(groupBy.map((f) => this.name(f))) });
  }

  /** "Amount, 140 pixels wide", after a keyboard resize. */
  widthText(colId: string, width: number): string {
    return this.namedWidthText(this.name(colId), width);
  }

  /** The same for a column group: "Sales, 420 pixels wide". */
  namedWidthText(name: string, width: number): string {
    return this.g.text('announceColumnWidth', {
      column: name,
      width: this.number(Math.round(width)),
    });
  }

  /** A count written in the grid's locale. */
  number(n: number): string {
    return n.toLocaleString(this.g.opts.locale);
  }

  private list(items: string[]): string {
    try {
      return new Intl.ListFormat(this.g.opts.locale, { type: 'unit' }).format(items);
    } catch {
      return items.join(', ');
    }
  }

  dispose(): void {
    clearTimeout(this.timer);
  }
}
