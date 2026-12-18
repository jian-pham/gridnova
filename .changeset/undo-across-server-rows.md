---
'gridnova': patch
---

Spreadsheet mode: after `applyTransaction` adds or removes rows, an undo of an earlier edit (in this grid or a linked sheet) writes its formula back with the references as they stand now (`=B3` becomes `=B4` when the server added a row above), and `revertChanges()` does the same for the saved values of changed rows.
