---
'gridnova': minor
---

More features are modules of their own, each turned on by an option: `serverRowsModule` (`gridnova/modules/server-rows`, `dataSource`), `flashModule` (`gridnova/modules/flash`, `flashChanges`, `flashCells`), `alignedGridsModule` (`gridnova/modules/aligned-grids`), `responsiveModule` (`gridnova/modules/responsive`) and `lazyTreeModule` (`gridnova/modules/lazy-tree`, `treeData.getChildren`). The pivot service and its drill-down dialog moved into `pivotModule`, and the name box and formula bar into `sheetModule`. `gridnova` and `gridnova/lite` register all of them except pivot (as before, lite needs `pivotModule` for pivot mode), so apps on either see no change. A grid created, or given options with `setOptions`, that needs a module it does not have throws an error naming the import.
