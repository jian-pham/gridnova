---
'gridnova': minor
---

Status bar panels: `statusBar: { panels: [...] }` takes built-in ids (`'rows'`, `'selected'`, `'aggregates'`) and panels of the app's own, `{ id, align, render(api), update?(api) }` with text, an element, `{ html }` or `{ mount }` content. Panels are ordered on a left and a right side, can replace or move built-in panels, and update on the same changes as the built-in ones. `statusBar: true` and `{ rows, aggregates }` work as before.
