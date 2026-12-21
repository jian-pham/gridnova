---
'gridnova': minor
---

Autosize fits headers and totals as drawn (font, required mark, filter button), so they no longer end in an ellipsis; columns with a `renderer` only grow, and group labels count only in the group column. By default the fitted width becomes the column's own width, so `fitColumns` and `flex` columns still fill the grid instead of leaving room on the right. The new `autoSizeFill: false` option, or `grid.autoSizeColumns(ids, { fill: false })` for one call, holds each column at its content width as before.
