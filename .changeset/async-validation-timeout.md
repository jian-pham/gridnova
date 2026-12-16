---
'gridnova': minor
---

Add `asyncValidationTimeout` (default 15000 ms; `0` for no limit). An `asyncValidator` that takes longer is aborted and its cell marked with the new `localeText.asyncValidationTimedOut`, so `save()` no longer waits forever for a server that does not answer.
