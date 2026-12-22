// The scheduler column's header: two tiers of time over the same axis as the events (hours
// under days when zoomed in; days, weeks or months under months or years further out).
import type { GridCore } from '../../core/GridCore';
import type { Column } from '../../model/ColumnModel';
import { el } from '../../ui/elements';
import { ticks } from './time';

/** Draws the scale of a scheduler column's header. */
export function renderSchedulerScale<T>(g: GridCore<T>, col: Column<T>): Node {
  const box = el('span', 'gn-sched-scale');
  // the header's name for screen readers; the times are drawn for the eye
  el('span', 'gn-sched-name', box).textContent = col.header;
  const svc = g.maybe('scheduler');
  if (!svc || !col.def.scheduler) return box;
  const { range, perDay, lower, upper } = svc.axis(col);
  for (const [unit, cls, under] of [
    [upper, 'gn-sched-upper', lower],
    [lower, 'gn-sched-lower', undefined],
  ] as const) {
    const row = el('span', `gn-sched-tier ${cls}`, box);
    row.setAttribute('aria-hidden', 'true');
    row.dataset.unit = unit;
    for (const t of ticks(unit, range, g.opts.locale, perDay, under)) {
      const left = Math.max(0, (t.start - range.from) * perDay);
      const right = Math.min(col.width, (t.end - range.from) * perDay);
      if (right <= left) continue;
      const tick = el('span', 'gn-sched-tick', row);
      tick.style.left = `${Math.round(left * 10) / 10}px`;
      tick.style.width = `${Math.round((right - left) * 10) / 10}px`;
      tick.textContent = t.text;
    }
  }
  return box;
}
