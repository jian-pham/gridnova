---
'gridnova': minor
---

Add cell formats (bold, italic, underline, text color, fill, alignment): `setCellFormat(cells | range, format)`, `getCellFormat`, `getCellFormats`, initial `cellFormats`, event `cellFormatChanged`, undoable. `userFormatting: true` adds Ctrl+B / I / U and formatting items to the cell menu. A cell format wins over the column's `align` and `conditionalFormats`; `cellStyle` still comes last.
