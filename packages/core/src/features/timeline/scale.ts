// The timeline column's header: two rows of dates over the same axis as the bars.
import type { GridCore } from '../../core/GridCore';
import type { Column } from '../../model/ColumnModel';
import { el } from '../../ui/elements';
import { calendarOf, hasCalendar } from './calendar';
import { dayWidth, rangeOf, scalesFor, ticks, type Range } from './time';

/** The range each timeline header was drawn for, to draw it again when that changes. */
export const drawnRanges = new WeakMap<Column<unknown>, string>();

/** The key of a range at a width: equal keys draw the same scale. */
export function rangeKey(range: Range, width: number): string {
  return `${range.from}:${range.to}:${width}`;
}

/** Draws the scale of a timeline column's header. */
export function renderScale<T>(g: GridCore<T>, col: Column<T>): Node {
  const range = rangeOf(g, col);
  const perDay = dayWidth(range, col.width);
  drawnRanges.set(col as Column<unknown>, rangeKey(range, col.width));
  const box = el('span', 'gn-timeline-scale');
  // the header's name for screen readers; the dates are drawn for the eye
  el('span', 'gn-timeline-name', box).textContent = col.header;
  const o = col.def.timeline;
  const [lower, upper] = scalesFor(o?.scale, perDay);
  const off = !!o && hasCalendar(o);
  const cal = o ? calendarOf(o) : null!;
  for (const [unit, cls] of [
    [upper, 'gn-timeline-upper'],
    [lower, 'gn-timeline-lower'],
  ] as const) {
    const row = el('span', `gn-timeline-tier ${cls}`, box);
    row.setAttribute('aria-hidden', 'true');
    row.dataset.unit = unit;
    for (const t of ticks(unit, range, g.opts.locale)) {
      const left = Math.max(0, (t.start - range.from) * perDay);
      const right = Math.min(col.width, (t.end - range.from) * perDay);
      if (right <= left) continue;
      const tick = el('span', 'gn-timeline-tick', row);
      tick.style.left = `${Math.round(left * 10) / 10}px`;
      tick.style.width = `${Math.round((right - left) * 10) / 10}px`;
      tick.textContent = t.text;
      if (unit === 'day' && off && !cal.working(t.start)) tick.classList.add('gn-timeline-off');
    }
  }
  return box;
}
