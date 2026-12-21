---
'gridnova': minor
---

The filter popup of a column is a module: `filterMenuModule` from `gridnova/modules/filter-menu`. `gridnova` and `gridnova/lite` register it, so apps on either see no change; without it the header has no filter button and `openFilterMenu` throws an error naming the import, while the filter row, `setFilter` and the filter builder still work.
