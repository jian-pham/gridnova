import type { CellRange, RangeSummary, StatusBarOptions } from '../types';
import type { GridCore } from '../core/GridCore';
import { isBlank } from '../utils/value';
import { el } from './elements';

type Aggregate = NonNullable<StatusBarOptions['aggregates']>[number];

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

/**
 * The bar under the grid (`statusBar`): how many rows there are (and how many are filtered
 * or selected) and, for a range of two or more cells, its count, sum and average, as in a
 * spreadsheet.
 */
export class StatusBar<T> {
  readonly el: HTMLElement;
  private readonly rows: HTMLElement;
  private readonly values: HTMLElement;
  private frame = 0;
  private key = '';

  constructor(private readonly g: GridCore<T>) {
    this.el = el('div', 'gn-statusbar');
    this.el.setAttribute('role', 'status');
    this.el.hidden = true;
    this.rows = el('span', 'gn-statusbar-rows', this.el);
    el('span', 'gn-pager-grow', this.el);
    this.values = el('span', 'gn-statusbar-values', this.el);
    // row selection does not repaint through the renderer
    g.events.on('selectionChanged', () => this.schedule(true));
  }

  private get options(): StatusBarOptions | null {
    const o = this.g.opts.statusBar;
    return o ? (o === true ? {} : o) : null;
  }

  /** Shows or hides the bar; its numbers follow on the next frame. */
  render(): void {
    // the question input (`queryAssistant`) lives in this bar too
    const on = !!this.options || this.g.query.barEnabled;
    this.g.query.render();
    this.el.hidden = !on;
    this.g.root.classList.toggle('gn-has-statusbar', on);
    if (on) this.schedule();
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
    const fmt = (n: number, digits = 2) =>
      n.toLocaleString(g.opts.locale, { maximumFractionDigits: digits });

    if (o.rows === false) this.rows.textContent = '';
    else {
      const shown = g.pipeline.leaves.length;
      const all = g.server.active
        ? shown
        : g.rows.allNodes().filter((n) => !n.group && n.state !== 'deleted').length;
      let text =
        shown === all
          ? g.text('statusRows', { count: fmt(all) })
          : g.text('statusRowsFiltered', { shown: fmt(shown), total: fmt(all) });
      const selected = g.select.selectedNodes().length;
      if (selected) text += ` · ${g.text('statusSelected', { count: fmt(selected) })}`;
      this.rows.textContent = text;
    }

    this.values.replaceChildren();
    const s = summarize(g, range);
    if (s.cells < 2) return;
    for (const agg of o.aggregates ?? DEFAULT_AGGREGATES) {
      const value = agg === 'count' ? s.count : s.numbers ? s[agg] : null;
      if (value === null) continue;
      const item = el('span', `gn-statusbar-item gn-statusbar-${agg}`, this.values);
      el('span', 'gn-statusbar-label', item).textContent = g.text(TEXT[agg]);
      el('span', 'gn-statusbar-value', item).textContent = fmt(value, agg === 'count' ? 0 : 2);
    }
  }

  dispose(): void {
    cancelAnimationFrame(this.frame);
  }
}
