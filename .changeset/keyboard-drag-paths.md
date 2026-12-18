---
'gridnova': minor
---

Keyboard paths for the pointer-only features. The group panel is a toolbar with one Tab stop: arrows move between the chips, Delete / Backspace ungroup, Alt+Left / Alt+Right reorder (key actions `ungroup`, `groupEarlier`, `groupLater`), read out by the live region. `grid.fillSeries(direction?)` does the fill handle's series over the selected range, also as the `fillSeries` key action (no keys by default) and a "Fill series" cell menu item where the grid shows a cell menu. Shift+F10 and the Menu key open the cell menu of the focused cell. Alt+Shift+Up / Down (`moveRowsUp`, `moveRowsDown`) move the focused or selected rows among their siblings when a column has `rowDrag`, undoable and announced; `grid.moveFocusedRows(direction)` does the same from code. New texts `menuFillSeries`, `announceRowMoved` and `announceRowsMoved` in all eight languages.
