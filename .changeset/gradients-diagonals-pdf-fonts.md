---
'gridnova': minor
---

Cell formats gain `gradient` (a CSS `linear-gradient()` / `radial-gradient()` of hex or `rgb()` stops) and diagonal borders (`borderDiagonalUp`, `borderDiagonalDown`). An Excel import with `includeCellFormats: 'full'` reads gradient fills (with `background` set to the first stop) and diagonal borders; the Excel export writes them back as `gradientFill` and `diagonal` borders; the grid and print draw them as background gradients, the PDF draws diagonals as lines and Word as `tl2br` / `tr2bl`. The PDF export takes `fonts.families`, a map of font names to `.ttf` files: with `includeCellFormats`, a cell whose format names one of them is drawn in that font (its `bold` file when bold), others as before; `fonts.regular` may now be left out to keep Helvetica.
