---
'gridnova-angular': minor
---

New package: `<gn-grid>`, a standalone Angular component. `columns`, `rowData` and `options` inputs, one output per grid event, the grid API as `api` on the component, and `ngCell(Component, inputs)` to show Angular components in cells, headers and detail panels with the DI of the grid's place in the app. The grid runs outside the zone; outputs are emitted inside it.
