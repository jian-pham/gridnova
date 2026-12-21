---
'gridnova': minor
---

Ten more features are modules of their own, each with an entry point under `gridnova/modules/`: `importModule`, `findModule`, `filterBuilderModule`, `columnWidthModule`, `noteEditorModule`, `sidePanelModule`, `toolbarModule`, `groupPanelModule`, `statusBarModule` and `liveViewportModule`. `gridnova` and `gridnova/lite` register them all, so apps on either see no change. `FindMatch` and `FindOptions` are unchanged and still exported. Second step of splitting the grid into modules (docs/MODULES.md).
