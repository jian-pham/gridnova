---
'gridnova': minor
---

A value push into a grouped, sorted list moves only the changed rows from the second push on: each is taken out of its groups and put into the groups of its new values, and only the groups it left, joined or stayed in change, their totals by the difference where that is exact (else added up again from the kept numbers in data order), so the rows, groups and totals are those of a full pass. A new option `totalsCacheSize` (default 16,777,216 numbers, 128 MB) caps what is kept for this and for the footer totals of round 6; what is kept is dropped as soon as anything else changes the rows. A cut pasted into another sheet of a workbook now rewrites the `names` of the grid it was cut from too, undone with the paste.
