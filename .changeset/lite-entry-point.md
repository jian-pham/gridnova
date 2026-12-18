---
'gridnova': minor
---

`gridnova/lite`: the grid without its heavy features, about 27 % smaller for an app that only creates a grid. Excel, PDF and Word files, charts, pivot mode, the built-in formula functions, the AI hooks and the rich clipboard are modules (`gridnova/modules/excel`, `…/pdf`, `…/word`, `…/charts`, `…/pivot`, `…/formulas`, `…/clipboard-html`, `…/ai`, or all from `gridnova/modules`) passed in the new `modules` option or to `registerModules`; a method whose module is missing throws an error naming the import. `gridnova` registers every module and behaves as before. The lite entry and the modules are ES modules only.
