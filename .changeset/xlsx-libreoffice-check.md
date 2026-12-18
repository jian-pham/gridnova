---
'gridnova': patch
---

Excel export, found by opening every kind of exported file in LibreOffice: a formula whose result is a day (`DATE`, `EDATE`, `DATEVALUE`) is written as Excel's serial number with a date format, not as the date's text in the export's time zone (nor as milliseconds in a number column); a `FILTER` without its third argument gets `NA()` there, so a filter that keeps no row gives `#N/A` in Excel as in the grid, not `#CALC!`. `pnpm --filter gridnova check:libreoffice` runs the check where LibreOffice is available (`SOFFICE`).
