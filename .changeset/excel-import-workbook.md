---
'gridnova': minor
---

`importWorkbook(bytes, target, options?)` imports every sheet of an .xlsx file into a grid (a workbook's sheets by name, grids by name or order, or a factory that sees each sheet's headers) and links the grids as one workbook, so formulas that read another sheet (`Rates!B2`) work after the import.
