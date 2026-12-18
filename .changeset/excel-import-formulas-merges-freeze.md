---
'gridnova': minor
---

Excel import reads formulas, merged ranges and frozen panes back (all opt-in). `importFile` takes `formulas: true` (typed formulas in columns with `formulas: true`, the file's addresses mapped back to the grid's columns and rows, shared formulas expanded; formulas the grid would work out differently keep Excel's value), `merges: true` (merged cells) and `freeze: true` (freeze panes), or `xlsx: 'full'` for everything the reader can read. `readXlsxSheet` takes the same three and returns `formulas`, `merges` and `freeze`. The Excel export with `freezePinnedColumns` now also freezes the grid's frozen rows, so the panes round-trip.
