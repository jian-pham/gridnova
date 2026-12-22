---
'gridnova': minor
---

Event calendar: `createCalendar(element, options)` (in `gridnova` and `gridnova/modules/calendar`) draws month, week, day and agenda views of events without a grid. The month view is an ARIA grid of days with multi-day bars and a "+N more" popover; the week and day views have an all-day row, overlapping events side by side, the current time, working hours and a slot size of your choice; events come from `events` or `loadEvents(range)` per visible range. Events are dragged to move them, resized by their end (Escape cancels), moved with Alt+arrows or the buttons of their popover, and `onEventChange` can refuse a change; empty days and slots are selected to create one (`onSelect`). Dates follow the locale through `Intl`, the texts are in every translation (`eventCal*`), and the calendar takes the grid's themes and right-to-left layout.
