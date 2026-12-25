---
'gridnova-planner': minor
---

Timeline auto-scheduling: with `timeline: { dependsOn, autoSchedule: true }`, when a task ends later (a drag, a typed or pasted date, a new link), the tasks that wait for it move later too, keeping their length, so each starts when every task it waits for has ended, along the whole chain. The moves are written with the change that caused them, as one undo step. Tasks are never moved earlier, a task moved by hand is not held back, and tasks on a loop in the data stay where they are.
