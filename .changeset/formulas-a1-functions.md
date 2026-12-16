---
'gridnova': minor
---

Formulas: about 200 spreadsheet functions (lookup with `VLOOKUP`, `XLOOKUP`, `INDEX` / `MATCH`; conditional aggregates `SUMIFS`, `COUNTIFS`, `AVERAGEIFS`, `MAXIFS`; text, `TEXT` format codes, dates, statistics, finance) and A1 cell references next to field names: `=B3 * C3`, `=SUM(D1:D10)`, `$` absolutes, whole columns `C:C`. Columns are lettered in definition order and rows numbered in data order, so sorting never changes what a formula reads. Every formula is worked out again when a cell changes, with `#CYCLE!` for cycles across cells and new error codes `#N/A`, `#NUM!` and `#REF!`. `formulaFunctionNames()`, `columnLetter()` and `columnIndex()` are exported.
