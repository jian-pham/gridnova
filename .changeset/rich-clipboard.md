---
'gridnova': minor
---

Copy puts an HTML table beside the tab-separated text, carrying the cells' formats (bold, italic, underline, colors, fill, alignment, borders, fonts), number formats as Excel reads them (`mso-number-format`, numbers as `x:num`) and merged areas as `colspan` / `rowspan`, so a paste into Excel, LibreOffice Calc or Google Sheets keeps them; apps that read text get the same text. New `pasteFormats` option (default: as `userFormatting`): a paste reads the `text/html` of Excel, Calc, Sheets or another grid and, when its cells hold the same texts, gives the pasted cells their formats, as one undo step with the values. The HTML is parsed with `DOMParser` and only listed CSS properties are read. `beforePaste` gets the parsed `formats` (editable), `pasteText(text, html?)`, `getSelectionHtml()` and `parseClipboardHtml` are new, and `cellFormatChanged` has a `paste` source.
