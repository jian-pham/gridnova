---
'gridnova': minor
'gridnova-angular': minor
---

Add `inferTypes` (columns without `type` take number, date, boolean or text from their first rows; `grid.getColumnType(colId)`) and hidden rows: `hideRows(ids)`, `showRows(ids?)`, `getHiddenRows()`, `isRowHidden(id)`, event `hiddenRowsChanged` (Angular output `hiddenRowsChanged`), and the export option `includeHiddenRows`. Hidden rows are not a filter and stay in the data and the changes.
