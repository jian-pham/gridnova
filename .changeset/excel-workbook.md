---
'gridnova': minor
---

Excel export writes cell notes as Excel notes and cell formats as cell styles (`includeNotes`, `includeCellFormats`, both default true). New `exportWorkbook([{ grid, sheetName, options }], { fileName })` and `getWorkbookBytes` write several grids as the sheets of one file; `grid.getExcelSheet(opts)` and `buildWorkbook(sheets)` let you mix in sheets of your own. Files without notes or formats are written as before.
