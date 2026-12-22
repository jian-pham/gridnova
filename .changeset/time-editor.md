---
'gridnova': minor
---

A `time` editor for a time of day: hours, minutes and seconds in three boxes, with an AM / PM box where the locale uses one (`timeInput: { step, min, max, hour12 }`). Digits fill a box and move on to the next; Up / Down step a box (the minutes by `step`); Left / Right, `:` and Space move between boxes; a pasted time (`14:30`, `2:30:15 pm`) fills them all. Text becomes `'HH:mm:ss'`, and a Date or ISO date-time keeps its day. The cell shows only the time, as the locale writes it. With `nativeControls` it is the browser's time input. `timeEditor()` and `parseTimeText()` are exported.
