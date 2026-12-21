---
'gridnova': minor
---

Inserting and deleting sheet columns and rows (`insertColumn`, `removeColumn`, `insertRow`, `insertRows` and their menu items), with formulas following the cells, is `sheetModule` (`gridnova/modules/sheet`). `spreadsheet` mode needs it. `gridnova` and `gridnova/lite` register it, so apps on either see no change. Merged cells, freeze panes and named ranges stay in the core.
