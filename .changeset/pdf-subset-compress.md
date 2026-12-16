---
'gridnova': minor
---

PDF export embeds only the glyphs it draws from a TrueType font (a subset font) and Flate-compresses page contents and fonts with an own deflate, so a one-page Vietnamese table with Arial regular and bold drops from about 2 MB to about 40 KB. New `PdfOptions.subsetFonts` and `PdfOptions.compress` (both default `true`) turn either off.
