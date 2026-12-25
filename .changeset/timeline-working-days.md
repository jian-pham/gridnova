---
'gridnova-planner': minor
---

Timeline working days: `timeline.workingDays` (`[1, 2, 3, 4, 5]`) and `timeline.holidays` shade the days off and make links count working days. Auto-scheduling starts tasks on working days and keeps their number of working days, lags are in working days, and so are lateness and the critical path's slack. New CSS variable `--gn-timeline-off`.
