---
'gridnova': minor
---

CSV export and print, and the sheet the Excel, PDF and Word exports write, are `exportModule` (`gridnova/modules/export`). `gridnova` and `gridnova/lite` register it, so apps on either see no change. Without it `exportCsv`, `print` and the other export methods throw an error naming the import.
