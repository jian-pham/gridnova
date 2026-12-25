---
'gridnova-charts': patch
---

Charts in a right-to-left page (an `rtl` grid, or `createChart` in a `dir="rtl"` element) are mirrored: the first category on the right, the value axis on the right, the legend from the right, and Left / Right on the keyboard go the way they point. Texts still read as written and hang away from their axes and swatches, and a series on the second axis is marked (←) in the legend. The chart's head (title, type buttons, tools) follows the page too.
