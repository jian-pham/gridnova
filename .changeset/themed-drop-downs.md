---
'gridnova': minor
---

Drop-downs are now the grid's own, themed like the rest of it, in place of the browser's `<select>`: the `select` editor (its list opens with the cell; typing a letter on the cell opens it on that choice), the filter row, the filter popup and builder, the pager, the row form and the side panel. New options: `nativeControls` (`true`, or `'touch'` for touch screens only) to keep the browser's control, and `components.select` to build every drop-down with your own (`SelectParams`, `SelectControl`). The combo editor's list shares the same `.gn-list` styles. Check boxes and radio buttons in the grid are drawn in the grid's style too (`nativeControls` keeps the browser's).
