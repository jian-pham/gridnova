---
'gridnova-planner': minor
---

Timeline critical path: `timeline.criticalPath: true` marks the tasks that cannot end later without the plan ending later (no slack between their dates and the plan's end, through the tasks that wait for them) with a red ring (`--gn-timeline-critical`), and draws the links between them bold. It follows drags and edits. New text `timelineCritical` in every language.
