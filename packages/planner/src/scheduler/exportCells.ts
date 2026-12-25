// Scheduler columns (`renderer: 'scheduler'`) in exports: their cells have no value of their
// own, so a file gets each row's events as text, in time order ("Meeting 09:00–10:00;
// Review 14:00–15:00"), with the date when the events lie on more than one day.
import type { Column, DrawnCell, GridCore, RowNode } from 'gridnova/internal';
import { eventsByResource, eventText, spansDays } from '../schedule';

export function schedulerExportCells<T>(
  g: GridCore<T>,
  col: Column<T>,
): ((node: RowNode<T>) => DrawnCell) | undefined {
  const o = col.def.scheduler;
  if (!o) return undefined;
  const byRow = eventsByResource(o);
  const withDate = spansDays(o);
  return (node) => {
    if (node.group || node.total) return { text: '', bar: null };
    const list = byRow.get(String(node.id)) ?? [];
    const texts = list.map(({ event, span }) => eventText(o, event, span, g.opts.locale, withDate));
    return { text: texts.join('; '), bar: null };
  };
}
