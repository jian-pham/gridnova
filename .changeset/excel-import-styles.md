---
'gridnova': minor
---

Excel import reads full styles on request: `includeCellFormats: 'full'` (and `readXlsxSheet(bytes, { formats: 'full' })`) also reads theme and indexed colors with their tint, number formats, borders, and the styles of whole columns and rows. `CellFormat` gains `numberFormat` (an Excel format code the cell shows its number or date through) and `borderTop` / `borderRight` / `borderBottom` / `borderLeft` (CSS borders); the grid draws them and the Excel export writes them back.
