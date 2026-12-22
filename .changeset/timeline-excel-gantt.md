---
'gridnova': minor
---

Excel export draws timeline columns as a Gantt chart: each row's bar is a shape in its cell (a diamond for a milestone, a thin dark bar for a summary), moving and sizing with the cell and named by its task and dates. The cell keeps the dates under the hidden format `;;;`. `timelineBars: false` writes plain dates as before. `XlsxSheet.shapes` draws such shapes in any sheet.
