---
'gridnova': patch
---

The `time` editor's popup picks the time in scrolling columns, one each for the hours, minutes, seconds and (in 12 hours) AM / PM, about as tall as the date-time calendar. A click on a value picks it; the picked values sit in the middle of their columns. Each column is a listbox: Up / Down step it (the minutes by `step`), PageUp / PageDown by 5, Home / End go to its ends, Left / Right to the next column, digits pick by typing (`1` then `4`: 14) and `a` / `p` set AM / PM. The ▲ / ▼ over and under each column still step it. As before the popup is a draft until OK or Enter.
