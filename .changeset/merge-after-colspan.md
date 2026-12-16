---
'gridnova': patch
---

A `merge` column no longer goes blank under a row whose cell is covered by a `colSpan` (a section row): the run now starts on the row after it, so its merged cell is drawn.
