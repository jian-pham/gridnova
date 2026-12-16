---
'gridnova': minor
---

Add full-row editing: `editType: 'row'` opens editors in every editable cell of a row, Tab moves between them, Enter checks the whole row (cells and `rowValidator`) and saves it as one undo step, Escape cancels it. New `grid.startRowEdit(id, colId?)`, `grid.stopRowEdit(cancel?)`, `grid.isRowEditing`, events `rowEditStart` and `rowEditStop`, and `rowEditActions: true` for a column with Edit / Save / Cancel buttons.
