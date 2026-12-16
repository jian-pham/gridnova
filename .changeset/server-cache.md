---
'gridnova': minor
---

Server-side data: `refreshServerRows({ purge: false })` keeps the loaded rows on screen while they reload, and `route` / `parentId` reload one level. `applyServerTransaction({ route, add, addIndex, update, remove })` changes the loaded blocks without a reload, moving the rows after them. Blocks on screen are no longer dropped from the cache when `serverMaxBlocks` is smaller than the view, which made the grid reload them without end.
