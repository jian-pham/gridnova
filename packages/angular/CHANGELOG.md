# gridnova-angular

## 1.0.0

First release, alongside gridnova 1.0.0.

- `<gn-grid>`, a standalone Angular component: `columns`, `rowData` and `options` inputs, one output per grid event, the grid API as `api`, and `ngCell(Component, inputs)` for Angular components in cells, headers and detail panels. The grid runs outside the zone; outputs are emitted inside it.
- Re-exports everything from `gridnova`.
