---
'gridnova': minor
---

Spreadsheet mode's cell menu offers Insert row above / below and Delete row (`grid.insertRow(rowId, side, data?)`, `spreadsheet.newRow`): one undo step each, tracked as added / deleted rows, with references to the rows after them moved as in Excel. Merged areas are saved as the `merges` part of `getState`, `setState` and `persistState`.
