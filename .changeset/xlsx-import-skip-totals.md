---
'gridnova': patch
---

Importing a file `exportExcel` wrote no longer adds its footer totals, group rows and group total rows as data rows. The export marks those rows with hidden defined names, and `readXlsxSheet` returns them as `summaryRows`; files without the mark are read as before.
