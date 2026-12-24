---
'gridnova': minor
---

A save that the server refuses takes the focus and the keyboard to the first error, with its message in a tooltip, as the grid's own checks did, and correcting one leads to the next; `save(handler, { focus: false })` only marks the cells. New `grid.showErrors(errors)` does the same for an application that saves by itself. An error about a whole row shows on its first cell.
