# gridnova-planner

Views of work over time or by state, on top of [gridnova](https://www.npmjs.com/package/gridnova): a Gantt timeline column, a resource scheduler column, an event calendar and a Kanban board.

```bash
npm install gridnova gridnova-planner
```

Install both at the same version, and import both style sheets. The package is ES modules only (no `require`):

```ts
import 'gridnova/style.css';
import 'gridnova-planner/style.css';
```

## Gantt timeline and scheduler: columns of a grid

They are modules of the grid. Register them once, or pass them to one grid in `modules`:

```ts
import { createGrid, registerModules } from 'gridnova'; // or 'gridnova/lite'
import { timelineModule } from 'gridnova-planner/timeline';
import { schedulerModule } from 'gridnova-planner/scheduler';

registerModules(timelineModule, schedulerModule);

createGrid(document.querySelector('#plan'), {
  columns: [
    { field: 'name', header: 'Task' },
    { field: 'start', type: 'date' },
    { field: 'end', type: 'date' },
    {
      colId: 'plan',
      renderer: 'timeline',
      flex: 1,
      timeline: { start: 'start', end: 'end', label: 'name' },
    },
  ],
  rowData: tasks,
});
```

## Event calendar and Kanban board: no grid needed

```ts
import { createCalendar } from 'gridnova-planner/calendar';
import { createKanban } from 'gridnova-planner/kanban';

createCalendar(document.querySelector('#team'), {
  view: 'week',
  events: [{ id: 1, title: 'Planning', start: '2026-03-02T09:00', end: '2026-03-02T10:30' }],
});

createKanban(document.querySelector('#board'), {
  data: tasks,
  laneField: 'status',
});
```

The guides and live demos are in the Storybook of the [repository](https://github.com/jian-pham/gridnova), under Gantt, Scheduler, Kanban and Event.

## License

MIT
