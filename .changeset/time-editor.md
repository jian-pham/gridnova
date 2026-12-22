---
'gridnova': minor
---

A `time` editor for a time of day: a text box over a list of times (every `step` minutes, between `min` and `max`, in `timeInput`). Times can be typed in 24-hour form or with AM / PM (`14:30`, `1430`, `2:30 pm`); arrows and PageUp / PageDown move in the list, a click picks. `'HH:mm'` text stays text, and a Date or ISO date-time keeps its day. The cell shows only the time, as the locale writes it. With `nativeControls` it is the browser's time input. `timeEditor()` and `parseTimeText()` are exported.
