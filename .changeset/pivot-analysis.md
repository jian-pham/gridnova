---
'gridnova': minor
---

Pivot analysis: date intervals, shares, calculated values and drill-down.

- Group and pivot fields take a date interval after a colon (`'orderDate:year'`, `quarter`, `month`, `week`, `day`, `quarterOfYear`, `monthOfYear`, `dayOfWeek`), in `groupBy`, `rows` and `columns`, with translated headers and labels and a picker in the side panel's Pivot tab.
- Pivot values take `showAs`: `percentOfTotal`, `percentOfRow`, `percentOfColumn` or `runningTotal`, with subtotals and footer worked out from their rows, and a picker in the side panel.
- Calculated pivot values: `{ id, calculate: (v) => v.revenue - v.cost }`, recalculated from the totals of their inputs for subtotals and totals; `hidden` values are worked out without a column.
- Drill-down: `pivotDrillDown: true` opens the source rows behind a pivot number (cell, subtotal or footer) in a dialog on double-click or Enter, or passes them to a function; `getPivotCellRows`, `openPivotDrillDown` and `closePivotDrillDown`.

Client pivots only: with a `dataSource`, calculated values and shares are left out (with a warning) and drill-down is not available.
