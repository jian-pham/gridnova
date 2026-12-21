---
'gridnova': minor
---

The declarations no longer carry the grid's internals: `GridCore`, the services, the views and the models were reachable from the public types through `GridModule`, `Column.model` and `SheetLinker`, and made up most of the 436 KB shared declaration file (now 243 KB). `Column.model` and the workbook plumbing on `SheetLinker` (`resolve`, `version`, `nameOf`, `models`, `rewriteNames`, `saveNames`, `historyOf`, `namesOf`) are `@internal` and left out of the types; they still exist at run time. `RunLook`, the look of a run in `ClipboardHtmlCell`, is now exported by name.
