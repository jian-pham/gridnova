---
'gridnova': patch
---

`rtl: true` in a page with `dir="rtl"` (the usual case for Arabic, Hebrew and Persian pages) no longer flips the panes back: left-pinned columns sit at the right edge and stay put while the columns scroll, and a grid without `rtl` keeps its left-to-right layout in such a page.
