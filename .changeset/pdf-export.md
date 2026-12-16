---
'gridnova': minor
---

Add PDF export: `grid.getPdfBytes(opts)` and `grid.exportPdf(opts)` write the table `print()` prints (header repeated on each page, columns scaled to the page width, group and total rows, page numbers) with the grid's own PDF writer. Options add `pageSize` (`'a4' | 'letter'`), `margin` and `fonts`: a TrueType font is embedded for text outside Latin-1, such as Vietnamese; without one the built-in Helvetica is used. New `localeText.pdfPageNumber`.
