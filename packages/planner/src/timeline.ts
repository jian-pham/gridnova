// gridnova-planner/timeline: a Gantt timeline column.
import type { GridModule } from 'gridnova/internal';
import { renderTimeline } from './timeline/bar';
import { timelineExportCells } from './timeline/exportCells';
import { renderScale } from './timeline/scale';
import { TimelineService } from './timeline/TimelineService';

/**
 * A Gantt timeline column: `renderer: 'timeline'` with `timeline: { start, end }` draws each
 * row as a bar from its start to its end, milestones as diamonds and tree parents without
 * dates as summary bars over their children, on a time axis that fills the column. Its header
 * shows the dates (days, weeks or months under months or years). Bars are dragged to move
 * them, their ends to change a date. Pass it in `modules`, or once to `registerModules`.
 */
export const timelineModule: GridModule<'timeline'> = {
  name: 'timeline',
  create: (core) => new TimelineService(core),
  contributes: {
    renderers: { timeline: renderTimeline },
    headers: { timeline: renderScale },
    exportCells: { timeline: timelineExportCells },
  },
};
