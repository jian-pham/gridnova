---
'gridnova': minor
'gridnova-angular': minor
---

Collapsible column groups: a header group whose children have `columnGroupShow: 'open' | 'closed'` gets an expand / collapse chevron, starts closed unless `openByDefault`, and is opened with `setColumnGroupOpened(groupId, open)` (read with `isColumnGroupOpened`). Event `columnGroupOpened` (an output of `<gn-grid>`); the open groups are saved in the state as `columnGroups`. Groups get a `groupId` (default: the header).
