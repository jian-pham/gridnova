---
'gridnova': minor
---

Lazy tree children: `treeData.getChildren(parent, { signal })` loads a row's children when it opens (`isParent` says which rows can open), with a loading row, an error row with Retry, and the `childrenLoaded` / `childrenLoadError` events. With a `dataSource`, `treeData.isParent` loads the tree level by level and the request carries `parentId`. `refreshChildren(id)` loads a row's children again.
