---
'gridnova': patch
---

Charts in a right-to-left page (an `rtl` grid, or `createChart` in a `dir="rtl"` element) no longer draw their legend and axis texts over the marks: the plot is laid out left to right, as in Excel, while the chart's head (title, type buttons, tools) still follows the page.
