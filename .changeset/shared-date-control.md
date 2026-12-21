---
'gridnova': minor
---

Date boxes outside cells use the grid's calendar: the filter row of a date column (it still takes typed filters such as `>2024-01-01` and `a..b`, and a range picked in the calendar is written as `from..to`), the filter popup's conditions, the filter builder and the row form. `components.date` replaces all of them with your own control (`DateParams` in, `DateControl` out), as `components.select` does for drop-downs. Without the editors module, or with `nativeControls`, they are the browser's date box.
