---
'gridnova': minor
---

Excel export: named ranges and constants (the grid's `names` and a workbook's shared names) are written as the file's defined names, so formulas using them stay formulas (`B2*Rate`, `SUM(Prices)`); a name the file cannot define keeps its formulas as values. Formulas whose result spills are written as Excel 365 dynamic arrays (cell metadata and `metadata.xml`, `_xlfn.` / `_xlfn._xlws.` prefixes for `UNIQUE`, `SEQUENCE`, `SORT`, `FILTER`), over the cells they spill into, with the grid's values cached; older Excel reads an array formula with the same values. New option `subtotals: true` gives group rows, total rows and the footer `SUBTOTAL` formulas over their rows, matching the column's aggregate. `XlsxSheet.definedNames` and `XlsxFormulaCell.dynamic` / `spill` for `buildWorkbook`.
