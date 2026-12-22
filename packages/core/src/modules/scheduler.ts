// gridnova/modules/scheduler: a resource scheduler column (docs/MODULES.md, "Other products").
import type { GridModule } from '../core/modules';
import { renderScheduler } from '../features/scheduler/cell';
import { renderSchedulerScale } from '../features/scheduler/header';
import { SchedulerService } from '../features/scheduler/SchedulerService';

/**
 * A resource scheduler column: `renderer: 'scheduler'` with `scheduler: { events }` makes each
 * row of the grid a resource (a person, a room, a machine) and draws the events whose
 * `resourceId` is the row's id on a time axis that fills the column, overlapping ones stacked
 * in lanes (the row grows to fit). Its header shows two tiers of time. Events are dragged in
 * time and to other rows, their ends dragged to change their length, and empty space dragged
 * over to add one; keys and a menu do the same. `gridnova` registers it; `gridnova/lite` does
 * not.
 */
export const schedulerModule: GridModule<'scheduler'> = {
  name: 'scheduler',
  create: (core) => new SchedulerService(core),
  contributes: {
    renderers: { scheduler: renderScheduler },
    headers: { scheduler: renderSchedulerScale },
    rowHeights: {
      scheduler: (g, col, node) => g.maybe('scheduler')?.rowHeight(col, node),
    },
  },
};
