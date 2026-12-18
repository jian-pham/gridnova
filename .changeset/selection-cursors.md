---
'gridnova': patch
---

Selection cursors: column letters, row numbers and the "#" corner show Excel's solid arrow cursors (down, right, down-right), filled with the theme's `--gn-accent`, instead of the resize cursors `s-resize` / `e-resize`, which read as "drag to resize". They carry the classes `gn-select-column`, `gn-select-row` and `gn-select-all`, column letters also `data-col-id`, and the cursors are the CSS variables `--gn-cursor-select-column`, `--gn-cursor-select-row` and `--gn-cursor-select-all`. Row numbers and the corner get them only with `enableRangeSelection`, when a click on them selects.
