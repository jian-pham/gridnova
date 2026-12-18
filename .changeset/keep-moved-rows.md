---
'gridnova': patch
---

A push that moves rows (`applyTransaction` or `applyRemoteChanges` into a sorted or filtered column) keeps the row and cell elements of the rows that stay in view: they are put at their new place and their cells written in place (mounted framework content gets the new value), rows leaving the view are removed and rows coming in are built; the header is not redrawn. `animateRows` slides the kept rows. Rows with merged cells, `autoHeight`, frozen rows or full-row editing are laid out again as before.
