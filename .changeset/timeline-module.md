---
'gridnova-planner': minor
---

Gantt timeline column: `timelineModule` (`gridnova-planner/timeline`, given in `modules` or to `registerModules`) adds `renderer: 'timeline'` with `timeline: { start, end, progress, label, color, from, to, scale, draggable, today }`. Each row is a bar from its start to its end on a date axis that fills the column; a row without an end is a milestone, and a tree parent without dates is a summary bar over its children. The header shows the dates (days or weeks under months, months under years) in the grid's locale. Bars are dragged to move them and their ends to change the start or end, by whole days, as one undoable edit that keeps the form of the dates. A grid with a timeline column and without the module throws an error naming the import, also from `setColumns`. Modules can now draw the header of their renderer's columns (`contributes.headers`).
