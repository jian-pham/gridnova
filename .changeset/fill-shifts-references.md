---
'gridnova': minor
---

The fill handle, the new Fill Down / Fill Right (`fillDown()`, `fillRight()`; Ctrl+D / Ctrl+R in spreadsheet mode) and pasting the grid's own copy move the relative parts of A1 references in typed formulas, as Excel does: `$` parts stay, references moved off the sheet become `#REF!` (now read as that error), cut formulas move unchanged. `shiftReferences` is exported.
