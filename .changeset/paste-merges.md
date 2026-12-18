---
'gridnova': minor
---

New `pasteMerges` option (default false): a paste of a table with merged areas (`colspan` / `rowspan` in the clipboard's HTML, from Excel, LibreOffice Calc, Google Sheets or another grid) merges those cells in the grid, and the cells pasted over lose the merged areas they had, as Excel's paste does. Values, formats and areas are one undo step. `beforePaste` gets the areas as `merges`, to change or drop.
