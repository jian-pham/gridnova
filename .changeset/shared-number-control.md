---
'gridnova': minor
---

Number boxes outside cells use the grid's number box (only a number, typed the locale's way, Alt+Up / Alt+Down to step): the filter popup's and builder's values, the row form, the pager's page, the column width dialog and the chart's axis range. `components.number` replaces all of them with your own control (`NumberParams` in, `NumberControl` out); `nativeControls` gives the browser's `<input type=number>`.
