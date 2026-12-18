---
'gridnova': minor
---

Inserting or deleting a column and merging or unmerging cells are undo steps, together with the formulas, names and merged areas they changed. The formulas rewritten in the grid count as edits. Merged areas are kept by the ids of their rows and columns (`rowIds`, `colIds`), so a sort no longer moves them onto other cells; inserting a column inside an area widens it.
