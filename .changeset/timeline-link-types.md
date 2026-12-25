---
'gridnova-planner': minor
---

Timeline link types and lag: a `dependsOn` entry can be `'7SS'` (start to start), `'7FF'` (finish to finish), `'7SF'` (start to finish) or plain `'7'` (finish to start), with a lag in days (`'7FS+2'`, `'7SS-0.5'`), or `{ id, type, lag }` in an array. Arrows join the ends the type links, and lateness, auto-scheduling and the critical path follow the type and lag. Removing a link keeps the other entries as they were written.
