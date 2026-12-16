---
'gridnova': minor
---

`registerShortcut(keys, handler, { inEditors: true })` also fires while a cell editor (cell or full-row editing) or the find bar has the keyboard, before their own keys. The editor stays open. Without the option shortcuts work as before.
