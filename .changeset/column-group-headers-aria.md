---
'gridnova': minor
---

Column group headers reach assistive technology: each group level is a header row of its own, its cells `columnheader`s with `aria-colindex` and `aria-colspan`, and the filter row is a row of its own too. Body rows count the header rows in `aria-rowindex` (unchanged without groups or a filter row).
