---
'gridnova': minor
---

A `time` editor for a time of day (`timeInput: { step, min, max, hour12 }`): a text box that takes typed times (`14:30`, `2:30:15 pm`) over a popup laid out as the calendar is, with hours, minutes and seconds boxes (and AM / PM where the locale uses it), an up and a down arrow on each, then Now, Clear, Cancel and OK. Down goes into the boxes, where digits fill a box and move on and Up / Down step it (the minutes by `step`). Text becomes `'HH:mm:ss'`, and a Date or ISO date-time keeps its day. The cell shows only the time, as the locale writes it. With `nativeControls` it is the browser's time input. `timeEditor()` and `parseTimeText()` are exported.
