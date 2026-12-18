---
'gridnova': minor
---

`serverPivot(rows, params, registry, { cache, version })`: a `PivotCache` keeps the pivot of each query (pivot settings and filters, LRU with a `size`), so the blocks, sorts and groups of one view build it once; a new `version` or `cache.clear()` drops it. Keys of date intervals travel as their day (`'2026-01-01'`) instead of the instant of the server's midnight, and the grid turns them back into dates, so labels show months and quarters right in any time zone; group and drill-down keys go back as the text that came.
