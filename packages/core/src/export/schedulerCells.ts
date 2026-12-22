// Scheduler columns (`renderer: 'scheduler'`) in exports: their cells have no value of their
// own, so a file gets each row's events as text, in time order ("Meeting 09:00–10:00;
// Review 14:00–15:00"), with the date when the events lie on more than one day.
import type { Column } from '../model/ColumnModel';
import type { RowNode } from '../types';
import { eventsByResource, eventText, spansDays } from '../utils/schedule';

/** The scheduler columns among `cols`, each with a function from a row to its text. */
export function schedulerCells<T>(
  cols: readonly Column<T>[],
  locale: string | undefined,
): Map<Column<T>, (node: RowNode<T>) => string> {
  const out = new Map<Column<T>, (node: RowNode<T>) => string>();
  for (const c of cols) {
    const o = c.def.scheduler;
    if (c.def.renderer !== 'scheduler' || !o) continue;
    const byRow = eventsByResource(o);
    const withDate = spansDays(o);
    out.set(c, (node) => {
      if (node.group || node.total) return '';
      const list = byRow.get(String(node.id)) ?? [];
      return list.map(({ event, span }) => eventText(o, event, span, locale, withDate)).join('; ');
    });
  }
  return out;
}
