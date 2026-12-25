---
'gridnova': patch
---

Columns with `flex` fill the grid to the pixel: each share was rounded down, which left a gap of a few pixels at the end. With `scrollbarGutter: 'stable'` the kept room is now drawn over at every zoom level.
