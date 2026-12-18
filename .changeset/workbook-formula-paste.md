---
'gridnova': minor
---

Copying in one grid of a workbook and pasting into another writes the formulas, not their text: copied, the relative parts of the references move by the distance between the cells and references without a sheet name read the sheet pasted into; cut, they get the source sheet's name so they still read the same cells, as in Excel.
