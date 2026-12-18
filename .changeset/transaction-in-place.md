---
'gridnova': patch
---

`applyTransaction`, `applyRemoteChanges` and `viewportSource` pushes that only change values draw the changed rows in place: the header and the cell elements stay, so a double click during fast pushes opens the editor. When no sort, column filter or grouping reads the written fields the row pipeline is skipped and totals move by the difference (a push of 20 prices at 1,000,000 rows: 54 ms → 4 ms).
