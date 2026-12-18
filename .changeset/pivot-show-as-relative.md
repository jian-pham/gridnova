---
'gridnova': minor
---

Pivot `showAs` gains `percentOfParentRow`, `percentOfParentColumn`, `{ differenceFrom, item, percent }` (Excel's "Difference From" and "% Difference From", from the previous, next or a named item of a row or column field) and `'rank'` / `{ rank, field }` (ties as Excel's `RANK`). Totals over the compared field are blank, as in Excel. The side panel's picker and the query assistant know them. A custom aggregate function gets a third argument, `{ groupColIds, groupKeys }`, naming the group it is worked out for.
