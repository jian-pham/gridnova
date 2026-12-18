---
'gridnova': minor
---

Cell formats gain `fontFamily` and `fontSize` (points): the grid draws them, the Excel export writes them, and the Excel import with `includeCellFormats: 'full'` reads them (when not the workbook's normal font), along with pattern fills as their foreground color. Print and PDF draw cell formats with `includeCellFormats: true` (fills, colors, bold, italic, underline, alignment, number formats, borders, sizes); Word, which drew them already, adds number formats, borders and fonts.
