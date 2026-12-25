// gridnova-planner/scheduler: a resource scheduler column.
import type { GridModule } from 'gridnova/internal';
import { renderScheduler, serviceOf } from './scheduler/cell';
import { schedulerExportCells } from './scheduler/exportCells';
import { renderSchedulerScale } from './scheduler/header';
import { SchedulerService } from './scheduler/SchedulerService';

/**
 * A resource scheduler column: `renderer: 'scheduler'` with `scheduler: { events }` makes each
 * row of the grid a resource (a person, a room, a machine) and draws the events whose
 * `resourceId` is the row's id on a time axis that fills the column, overlapping ones stacked
 * in lanes (the row grows to fit). Its header shows two tiers of time. Events are dragged in
 * time and to other rows, their ends dragged to change their length, and empty space dragged
 * over to add one; keys and a menu do the same. Pass it in
 * `modules`, or once to `registerModules`.
 */
export const schedulerModule: GridModule<'scheduler'> = {
  name: 'scheduler',
  create: (core) => new SchedulerService(core),
  contributes: {
    renderers: { scheduler: renderScheduler },
    headers: { scheduler: renderSchedulerScale },
    rowHeights: {
      scheduler: (g, col, node) => serviceOf(g)?.rowHeight(col, node),
    },
    exportCells: { scheduler: schedulerExportCells },
  },
};
