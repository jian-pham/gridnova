---
'gridnova': patch
---

A value push into a sorted or filtered column no longer reads every row for the footer totals. The built-in aggregates of the flat list keep each row's number; `count`, `min`/`max` (unless the extreme itself went away) and sums of whole numbers move by the difference, and other sums and averages are added up again from the kept numbers in the same order, so the totals are the very numbers a full pass gives. 1M rows sorted by the pushed column: 133 → 42 ms a push.
