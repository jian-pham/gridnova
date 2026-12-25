---
'gridnova-planner': minor
---

Timeline dependency arrows: `timeline.dependsOn` names the row property with the ids of the tasks a row waits for (an array, or text such as `'3, 7'`). An arrow runs from the end of each to the start of the row (finish to start), red and dashed when the row starts before that task ends. The arrows follow scrolling, drags and edits; tasks filtered out or under a closed parent draw none. They only show: nothing is moved or refused. Each bar's accessible name adds the tasks it waits for and whether it starts too early (new texts `timelineAfter` and `timelineLate` in every language).
