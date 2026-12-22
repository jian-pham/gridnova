// gridnova/modules/timeline: a Gantt timeline column (docs/MODULES.md, "Other products").
import type { GridModule } from '../core/modules';
import { renderTimeline } from '../features/timeline/bar';
import { renderScale } from '../features/timeline/scale';
import { TimelineService } from '../features/timeline/TimelineService';

/**
 * A Gantt timeline column: `renderer: 'timeline'` with `timeline: { start, end }` draws each
 * row as a bar from its start to its end, milestones as diamonds and tree parents without
 * dates as summary bars over their children, on a time axis that fills the column. Its header
 * shows the dates (days, weeks or months under months or years). Bars are dragged to move
 * them, their ends to change a date. `gridnova` registers it; `gridnova/lite` does not.
 */
export const timelineModule: GridModule<'timeline'> = {
  name: 'timeline',
  create: (core) => new TimelineService(core),
  contributes: {
    renderers: { timeline: renderTimeline },
    headers: { timeline: renderScale },
  },
};
