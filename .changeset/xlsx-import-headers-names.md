---
'gridnova': minor
---

Excel import: `headerRows` reads header rows over several lines (a number, or `'auto'` from the merged header cells, as the export writes header groups), the lines above the last picking between columns of the same header by their groups; `names` reads the file's defined names into the grid's names (the workbook's into the workbook with `importWorkbook`), so formulas using them stay formulas. Both are in `xlsx: 'full'`. `readXlsxSheet` takes `names: true`; the `importWorkbook` factory gets `headerGroups`; `importWorkbook` makes no grid for the hidden `Lists` and `Chart data` sheets the export adds for itself.
