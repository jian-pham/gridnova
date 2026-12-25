---
'gridnova': minor
'gridnova-planner': minor
---

The Gantt timeline, the resource scheduler, the event calendar and the Kanban board are a package of their own, `gridnova-planner`; `gridnova` no longer includes them. Install it at the version of `gridnova`, import `gridnova-planner/style.css` after `gridnova/style.css`, and import `createCalendar`, `createKanban`, `timelineModule` and `schedulerModule` (with their types) from `gridnova-planner` or its entries `/calendar`, `/kanban`, `/timeline` and `/scheduler` instead of `gridnova` and `gridnova/modules/*`. A grid with a timeline or a scheduler column needs its module, in `modules` or through `registerModules`, also when it is made by `gridnova`; without it the error names the import. The script-tag build (`window.GridNova`) no longer has the four. Modules can now say what their cells hold in exports (`contributes.exportCells`). The package is ES modules only: an app that loads `gridnova` with `require` cannot use it.
