import type {
  CellRange,
  RangeSummary,
  StatusBarOptions,
  StatusBarPanel,
  StatusBarPanelName,
} from '../types';
import type { GridCore } from '../core/GridCore';
import { isBlank } from '../utils/value';
import { appendContent } from './CellView';
import { el } from './elements';

type Aggregate = NonNullable<StatusBarOptions['aggregates']>[number];

const BUILT_IN: StatusBarPanelName[] = ['rows', 'selected', 'aggregates'];

const DEFAULT_AGGREGATES: Aggregate[] = ['avg', 'count', 'sum'];
const TEXT = {
  count: 'statusCount',
  sum: 'statusSum',
  avg: 'statusAvg',
  min: 'statusMin',
  max: 'statusMax',
} as const;

/** Count, sum, average, min and max of the cells in a range of the current page. */
export function summarize<T>(g: GridCore<T>, range: CellRange | null): RangeSummary {
  const out: RangeSummary = {
    cells: 0,
    count: 0,
    numbers: 0,
    sum: 0,
    avg: null,
    min: null,
    max: null,
  };
  if (!range) return out;
  const cols = g.columns.displayed
    .slice(range.startCol, range.endCol + 1)
    .filter((c) => c.isData && !c.special);
  for (let r = range.startRow; r <= range.endRow; r++) {
    const node = g.display.rows[r];
    if (!node || node.group || node.loading) continue;
    for (const col of cols) {
      out.cells++;
      const v = col.valueOf(node);
      if (isBlank(v)) continue;
      out.count++;
      if (typeof v !== 'number' || !Number.isFinite(v)) continue;
      out.numbers++;
      out.sum += v;
      out.min = out.min === null ? v : Math.min(out.min, v);
      out.max = out.max === null ? v : Math.max(out.max, v);
    }
  }
  if (out.numbers) out.avg = out.sum / out.numbers;
  return out;
}

/** A panel of `statusBar.panels` as built: its element, and the built-in or own panel. */
interface BuiltPanel<T> {
  host: HTMLElement;
  builtin: StatusBarPanelName | null;
  panel: StatusBarPanel<T> | null;
}

/**
 * The bar under the grid (`statusBar`): how many rows there are (and how many are filtered
 * or selected) and, for a range of two or more cells, its count, sum and average, as in a
 * spreadsheet. With `panels` the app picks, orders and adds panels on either side.
 */
export class StatusBar<T> {
  readonly el: HTMLElement;
  private readonly rows: HTMLElement;
  private readonly values: HTMLElement;
  /** The two sides of the bar with `panels`, in place of `rows` and `values`. */
  private readonly left: HTMLElement;
  private readonly right: HTMLElement;
  private panels: BuiltPanel<T>[] = [];
  /** The `statusBar` option the panels were built for: rebuilt only when it changes. */
  private built: unknown = undefined;
  /** The `localeText` the panels were built with: a new language rebuilds them. */
  private builtText: unknown = undefined;
  private frame = 0;
  private key = '';

  constructor(private readonly g: GridCore<T>) {
    this.el = el('div', 'gn-statusbar');
    this.el.setAttribute('role', 'status');
    this.el.hidden = true;
    this.rows = el('span', 'gn-statusbar-rows', this.el);
    el('span', 'gn-pager-grow', this.el);
    this.values = el('span', 'gn-statusbar-values', this.el);
    this.left = el('span', 'gn-statusbar-side gn-statusbar-left');
    this.right = el('span', 'gn-statusbar-side gn-statusbar-right');
    // row selection does not repaint through the renderer
    g.events.on('selectionChanged', () => this.schedule(true));
  }

  private get options(): StatusBarOptions<T> | null {
    const o = this.g.opts.statusBar;
    return o ? (o === true ? {} : o) : null;
  }

  /** Shows or hides the bar; its numbers follow on the next frame. */
  render(): void {
    const { g } = this;
    const o = this.options;
    const panels = o?.panels ?? null;
    this.layout(!!panels);
    if (!panels) {
      if (this.built !== undefined) this.clearPanels();
    } else if (this.built !== g.opts.statusBar || this.builtText !== g.opts.localeText) {
      this.build(panels);
      this.built = g.opts.statusBar;
      this.builtText = g.opts.localeText;
      this.key = '';
    }
    // the question input (`queryAssistant`) lives in this bar too
    const on = !!o || g.query.barEnabled;
    g.query.render();
    this.el.hidden = !on;
    g.root.classList.toggle('gn-has-statusbar', on);
    if (on) this.schedule();
  }

  /** Puts the two sides of `panels` in the bar, or the row count and range values back. */
  private layout(panels: boolean): void {
    const [from, to] = panels
      ? [
          [this.rows, this.values],
          [this.left, this.right],
        ]
      : [
          [this.left, this.right],
          [this.rows, this.values],
        ];
    if (from[0].parentElement !== this.el) return;
    from[0].replaceWith(to[0]);
    from[1].replaceWith(to[1]);
    // the new elements are written on the next update
    this.key = '';
  }

  private build(list: NonNullable<StatusBarOptions<T>['panels']>): void {
    const { g } = this;
    this.clearPanels();
    for (const entry of list) {
      const p: StatusBarPanel<T> = typeof entry === 'string' ? { id: entry } : entry;
      const builtin =
        !p.render && (BUILT_IN as string[]).includes(p.id) ? (p.id as StatusBarPanelName) : null;
      // an entry with neither a built-in id nor content has nothing to show
      if (!builtin && !p.render) continue;
      const align = p.align ?? (p.id === 'aggregates' ? 'right' : 'left');
      const cls = builtin ? `gn-statusbar-panel-${builtin}` : 'gn-statusbar-custom';
      const host = el(
        'span',
        `gn-statusbar-panel ${cls}`,
        align === 'right' ? this.right : this.left,
      );
      host.dataset.id = p.id;
      if (!builtin) appendContent(g, host, p.render!(g.api), host);
      this.panels.push({ host, builtin, panel: builtin ? null : p });
    }
  }

  private clearPanels(): void {
    for (const side of [this.left, this.right]) {
      this.g.mounts.disposeWithin(side);
      side.replaceChildren();
    }
    this.panels = [];
    this.built = undefined;
  }

  /** Updates on the next frame: a drag repaints many times a second. */
  schedule(force = false): void {
    if (force) this.key = '';
    if (this.frame || !this.options) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      if (!this.g.destroyed) this.update();
    });
  }

  /** Writes the bar now. */
  update(): void {
    const { g } = this;
    const o = this.options;
    if (!o) return;
    const range = g.selection.range;
    const key = [
      JSON.stringify(range),
      g.rows.dataVersion,
      g.pipeline.rows.length,
      g.display.rows.length,
      JSON.stringify(g.state.filter),
      JSON.stringify(g.state.advancedFilter),
      g.state.quickFilter,
      g.opts.locale,
    ].join('|');
    if (key === this.key) return;
    this.key = key;

    if (o.panels) {
      for (const p of this.panels) this.paintPanel(p, o);
      return;
    }

    if (o.rows === false) this.rows.textContent = '';
    else {
      const selected = this.selectedText();
      this.rows.textContent = this.rowsText() + (selected ? ` · ${selected}` : '');
    }
    this.paintAggregates(this.values, o);
  }

  /** Writes a built-in panel, or asks a panel of the app's own for new content. */
  private paintPanel(p: BuiltPanel<T>, o: StatusBarOptions<T>): void {
    const { g } = this;
    if (p.builtin === 'rows') p.host.textContent = this.rowsText();
    else if (p.builtin === 'selected') p.host.textContent = this.selectedText();
    else if (p.builtin === 'aggregates') this.paintAggregates(p.host, o);
    else if (p.panel?.update) {
      const out = p.panel.update(g.api);
      if (out === undefined) return;
      g.mounts.disposeWithin(p.host);
      p.host.replaceChildren();
      appendContent(g, p.host, out, p.host);
    }
  }

  private fmt(n: number, digits = 2): string {
    return n.toLocaleString(this.g.opts.locale, { maximumFractionDigits: digits });
  }

  /** "1,200 rows", or "35 of 1,200 rows" while filtered. */
  private rowsText(): string {
    const { g } = this;
    const shown = g.pipeline.leaves.length;
    const all = g.server.active
      ? shown
      : g.rows.allNodes().filter((n) => !n.group && n.state !== 'deleted').length;
    return shown === all
      ? g.text('statusRows', { count: this.fmt(all) })
      : g.text('statusRowsFiltered', { shown: this.fmt(shown), total: this.fmt(all) });
  }

  /** "3 selected", or nothing while no row is selected. */
  private selectedText(): string {
    const selected = this.g.select.selectedNodes().length;
    return selected ? this.g.text('statusSelected', { count: this.fmt(selected) }) : '';
  }

  /** Count, sum, … of the selected range of two or more cells, into `target`. */
  private paintAggregates(target: HTMLElement, o: StatusBarOptions<T>): void {
    const { g } = this;
    target.replaceChildren();
    const s = summarize(g, g.selection.range);
    if (s.cells < 2) return;
    for (const agg of o.aggregates ?? DEFAULT_AGGREGATES) {
      const value = agg === 'count' ? s.count : s.numbers ? s[agg] : null;
      if (value === null) continue;
      const item = el('span', `gn-statusbar-item gn-statusbar-${agg}`, target);
      el('span', 'gn-statusbar-label', item).textContent = g.text(TEXT[agg]);
      el('span', 'gn-statusbar-value', item).textContent = this.fmt(value, agg === 'count' ? 0 : 2);
    }
  }

  dispose(): void {
    cancelAnimationFrame(this.frame);
    this.clearPanels();
  }
}
