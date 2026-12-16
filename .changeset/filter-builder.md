---
'gridnova': minor
---

Add a filter across columns: `setAdvancedFilter(model | null)` / `getAdvancedFilter()` take a tree of conditions on any columns joined by `and` / `or`, with nested groups, applied together with the column filters. It goes through `beforeFilter` / `filterChanged` (new `advancedFilter` field), is a `getState` / `persistState` part, and is sent to a `dataSource` as `advancedFilter`. `openFilterBuilder()` opens a keyboard-accessible dialog to edit it; the new `filterBuilder` option adds it to the header menu and the side panel.
