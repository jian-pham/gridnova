---
'gridnova': patch
---

A scrollbar comes only when the rows or columns really do not fit. On a zoomed page a fraction of a pixel brought one, and that one the other. Columns with `flex` fill the grid to the pixel: each share was rounded down, which left a gap of a few pixels at the end.
