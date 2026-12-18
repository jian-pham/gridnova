---
'gridnova': minor
---

Excel export option `conditionalFormats: 'rules'` writes columns' `conditionalFormats` as Excel conditional formatting (comparisons, between, blank, text tests, row formulas, color scales) and `renderer: 'bar'` columns as data bars, so cells get their new look when a value changes in Excel. Columns with rules Excel cannot hold keep the static styles of `includeCellStyles`. `XlsxSheet.conditionalFormats` takes rules of your own for `buildXlsx` / `buildWorkbook`.
