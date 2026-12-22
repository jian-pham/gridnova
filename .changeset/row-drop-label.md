---
'gridnova': minor
---

Row dragging says what a drop does. A label at the pointer names the dragged rows and the place ("In Engineering, before Web", "Into Web"; new locale texts `rowDrop…`). With tree data the drop line now starts exactly where the text of the level the rows get starts, and their new parent is tinted. Dragging a row over one of its own children fills it red and says "Cannot go inside itself" instead of nothing. The row that rows are dropped into is filled instead of outlined, and the drop line is thinner (1.5px in whole device pixels). The outline of the focused cell or range is hidden during the drag. Resting the pointer on a closed parent for half a second opens it. A drag whose release the page did not see (a screenshot tool, another window) ends without moving rows and no longer leaves its marker behind.
