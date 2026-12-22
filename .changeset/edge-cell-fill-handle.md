---
'gridnova': patch
---

Focusing a cell on the last column or the last row no longer adds a scrollbar or shifts the grid. The fill handle hung past that cell's corner and made the scroll area 7px wider or taller. The handle now sits inside the corner on every cell, so an edge cell looks like any other, and the focus outline is unchanged.
