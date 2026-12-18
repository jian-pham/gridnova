---
'gridnova': minor
---

AI column: a fill of every server row (`fillServer` without `rowIds`) gets `request.report({ done, total? })`; the column header shows a thin progress bar and the count, the start and end are announced politely, and `grid.cancelAiFill(colId)` (or **Stop filling** in the header menu) aborts the hook's signal. New texts `aiFillStarted`, `aiFillProgress`, `aiFillCount`, `aiFillDone`, `aiFillFailed`, `aiFillCancelled` and `menuAiCancel` in all eight languages.
