---
'gridnova': patch
---

Excel export draws merges as the grid does. A column header outside a header group is merged down over the group rows (it was alone in the last header row, under a blank cell). Merged cells (`mergeCells`) stop at group rows, at their pinned side's edge and where the exported columns leave the grid's order; the cells they cover are written blank, without notes, formats or pictures; and a merge over cells already merged is left out, so Excel no longer reports the file as damaged. `buildWorkbook` also leaves out overlapping merges, and header cells take `rows` to merge down.
