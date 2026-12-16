---
'gridnova': minor
---

Aligned grids: the option `alignedGrids: Grid[]` and `grid.setAlignedGrids(grids)` / `getAlignedGrids()` keep the columns of several grids lined up, both ways. Horizontal scroll, column widths, order, visibility and pinning follow each other for the columns the grids share by `colId`, so a totals grid or a second header band stays aligned with the main grid. A grid joining a group first takes the layout of the first grid listed.
