---
'gridnova': minor
---

Date tree in the filter popup: `filterTree: true` on a date column (or on the grid) lists the values as years → months → days with tri-state check marks, months named by `Intl` in the grid's `locale`. Search keeps the matching branches, (Select all) still acts on what is shown, and the list is a WAI-ARIA tree from the keyboard. The filter is still an `in` list of values. Off by default.
