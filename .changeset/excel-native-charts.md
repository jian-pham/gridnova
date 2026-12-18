---
'gridnova': minor
---

Excel export: `chartFormat: 'native'` writes bar, line, pie and combo range charts given in `charts` as native Excel charts (DrawingML chart parts) over the exported cells, so they follow edits made in Excel; title, colors, hidden series, series types, a secondary axis, legend, data labels, axis titles and value range carry over. Other kinds and pivot charts stay pictures. Native charts need no canvas, so the sync `getExcelBytes` and `getWorkbookBytes` write them too. `XlsxSheet.charts` for `buildWorkbook`. `exportWorkbook` now loads chart pictures given in a sheet's `charts` (they were left out).
