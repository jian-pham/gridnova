---
'gridnova': minor
---

A server push (`applyTransaction`, `applyRemoteChanges`) of up to 64 rows into a sorted or filtered column moves only the rows it changed: each is taken out, tested against the filters again and put back by binary search, in exactly the order a full sort gives. Pushing 20 prices a frame into a million rows sorted by price went from about 300 to about 100 ms a call. No API change.
