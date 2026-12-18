---
'gridnova': minor
---

Spreadsheet mode: `addRows` and `deleteRows` called from code move the A1 references of the formulas below the change (and merged areas), as Insert row and Delete row do, in the same undo step. `applyTransaction` adds and removes do the same without marking cells changed or adding an undo step. Grids outside spreadsheet mode are unchanged.
