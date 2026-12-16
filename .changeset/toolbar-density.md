---
'gridnova': minor
'gridnova-angular': minor
'gridnova-element': minor
---

Toolbar and density. `toolbar: true` (or a list of items) adds a bar above the grid with a quick search box, Columns, Filters, Density and Export menus, print, undo / redo and items of your own; it is a WAI-ARIA toolbar with one tab stop. The new `density` option (`compact`, `standard`, `comfortable`) scales row and header heights; `setDensity`, `getDensity` and the `densityChanged` event go with it. `gridnova-element` takes `toolbar` and `density` attributes; `gridnova-angular` has a `densityChanged` output.
