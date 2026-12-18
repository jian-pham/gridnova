---
'gridnova': minor
---

Excel export writes formulas: formulas typed into `formulas` columns become Excel formulas with their result as the cached value, their addresses moved to where the cells went in the file (header rows, exported columns, sorted and grouped rows) and field names turned into the cell of the row; `exportWorkbook` points `Sheet2!B3` to the other sheet in the file. Export option `formulas: 'cells' | 'columns' | 'values'` (default `'cells'`; `'columns'` also writes column `formula`s, `'values'` keeps results only). A formula Excel could not work out the same way keeps its value.
