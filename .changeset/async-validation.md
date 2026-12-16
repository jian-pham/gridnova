---
'gridnova': minor
---

Add `asyncValidator` to columns for checks that need the server. The cell is marked when the answer comes, stale requests are aborted, answers are remembered per value, and `save()` waits for running checks. New `grid.validateAsync()` and `grid.isValidating`.
