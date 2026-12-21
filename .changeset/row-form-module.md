---
'gridnova': minor
---

The row form is a feature module: `rowFormModule` from `gridnova/modules/row-form` (and `gridnova/modules`). `gridnova` and `gridnova/lite` register it, so apps on either see no change; a grid without it throws an error naming the import from `openRowForm` and `editType: 'form'`. First step of splitting the grid into modules (docs/MODULES.md).
