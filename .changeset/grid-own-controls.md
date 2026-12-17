---
'gridnova': minor
---

The grid's own controls, themed like the rest of it: a number-only input (the `number` editor and the row form; `numberInput` options), a calendar for the `date` editor with new `datetime` and `daterange` editors (`dateInput` options), a `multiselect` editor with a `tags` renderer, a `treeselect` editor, a `file` editor with uploads and progress, `rating` (editor and renderer), a `slider` editor with a `progress` renderer, and `image` / `avatar` renderers. Columns pick them by name and take options from a key of the same name. Every piece is exported for use in code, and the texts are in all built-in languages. Pop-up lists, calendars and menus now open in the right place inside a transformed page (Storybook's docs) and close when the grid scrolls under them, not when the control itself scrolls.
