---
'gridnova': minor
---

Live viewport data: `viewportSource: { subscribe(range, push) => unsubscribe }` tells the source which rows are on screen (after `viewportDebounce` ms) and applies the partial rows it pushes, merged per frame, as transaction updates that redraw only the changed rows and flash as configured. Works with `rowData` and a `dataSource`.
