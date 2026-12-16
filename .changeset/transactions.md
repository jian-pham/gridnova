---
'gridnova': minor
---

Add `grid.applyTransaction({ add, addIndex, update, remove }, { flash })` for data pushed by the server: not tracked as changes, not in the undo history, no `cellValueChanged`. Unsaved user values win; where the server changed the same cell to another value the cell is marked as a conflict (`node.conflicts`, `gn-cell-conflict`, event `cellConflict`, `localeText.cellConflict`). New events `rowsRemoved` and `transactionApplied`.
