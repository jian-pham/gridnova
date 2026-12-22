---
'gridnova': minor
---

CSV export (`getCsv`, `exportCsv`) leaves group rows and total rows out by default, so a CSV file imports back as the data rows it came from; `includeGroupRows: true` writes them as before. A pivot and server groups keep their rows. With `includeGroupRows: false`, every export now writes the rows of closed groups in their place instead of leaving them out.
