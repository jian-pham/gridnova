---
'gridnova': minor
---

Spreadsheet mode: right-clicking a row number opens a menu with Insert row above / below, Delete row, Hide row and Show hidden rows. Insert in this menu and in the cell menu inserts as many rows as are selected, in one undo step. New `grid.insertRows(rowId, side, count | rows)` and `localeText` keys `menuInsertRowsAbove`, `menuInsertRowsBelow`, `menuDeleteRows`, `menuHideRow`, `menuHideRows`, `menuShowRows`.
