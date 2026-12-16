---
'gridnova': minor
'gridnova-angular': minor
---

Responsive columns. With `responsive: true` the columns that do not fit the grid's width hide, lowest `hidingPriority` first (never the tree column or the last data column), and a + column opens their values under the row (mouse, Enter, Space, → / ←). Exports and the quick filter still include them. New `getResponsiveHidden()` and the `responsiveColumnsChanged` event (an output in `gridnova-angular`).
