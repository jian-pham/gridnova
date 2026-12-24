---
'gridnova': patch
---

Pressing a cell selects its row at once. With range selection on, the row was selected when the button was released, so the row selected before kept its colour under the new focus while the button was down. Dragging into a range still selects no row, and Ctrl or Cmd+click still toggles on release. Clicking the only selected row again no longer emits `selectionChanged`.
