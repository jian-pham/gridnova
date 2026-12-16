---
'gridnova': minor
---

Total rows: `groupTotalRow: 'bottom'` puts each open group's totals in a row under its rows, and `grandTotalRow: 'top' | 'bottom' | 'pinnedBottom'` adds a row with the totals of every row (first, last, or the footer). Total rows carry `node.total`, follow edits and filters, and are exported with their labels (`localeText.groupTotal`, `grandTotal`). The footer keeps working as before.
