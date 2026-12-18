---
'gridnova': minor
'gridnova-react': minor
'gridnova-vue': minor
'gridnova-svelte': minor
'gridnova-angular': minor
---

Pushed values (`applyTransaction`, `applyRemoteChanges`, `viewportSource`) now update rows with merged cells, `rowStyle` and `autoHeight` cells in place (an `autoHeight` row is measured again only when its content changed), and no longer replace cells with mounted content. `MountedContent` takes an optional `update(el)`: the content already in the cell takes the new value and stays. The React, Vue, Svelte and Angular wrappers provide it, so a cell component keeps its state and focus through live updates.
