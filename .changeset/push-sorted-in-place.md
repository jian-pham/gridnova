---
'gridnova': patch
---

Server pushes into a grid sorted or grouped by the pushed column take less time and memory at a million rows: the sorted lists change in place instead of being copied, rows are numbered once, and a sum with fractions is added up without working out the other totals.
