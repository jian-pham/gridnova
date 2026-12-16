---
'gridnova': minor
---

Row spans: the column option `rowSpan: (params) => number` makes a cell run down over the rows below it as one real cell (unlike `merge`, which is visual). It edits the value of its first row, is one focus stop for the keyboard and mouse, stays drawn while any of its rows is in view, works in pinned columns, and has `aria-rowspan`. The cells it covers are read-only and copy as blank; Excel export writes merged cells, CSV a blank under the first row, and print and PDF draw each span once.
