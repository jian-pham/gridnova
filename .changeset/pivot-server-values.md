---
'gridnova': minor
---

Pivot mode with a `dataSource` can send `showAs`, calculated and hidden values and drill-downs to the server: `pivotSupport: { showAs, calculate, drillDown }` on the data source says what it works out, and the request then carries them (`ServerPivotValue`, `params.pivotDrillDown`). A pivot value's `calculate` can be an expression string over the other values' ids (`'revenue - cost'`), parsed by the grid's formula engine, so it can be sent and saved. `serverPivot` now builds the whole pivot with the grid's own code, so a Node server answers shares, running totals, ranks, differences, calculated values and group subtotals exactly as the browser shows them; `serverPivotDrillDown` answers drill-down requests. Server group rows now get the totals of every pivot column on the first answer (they had only the Total columns' before). Without `pivotSupport` nothing changes.
