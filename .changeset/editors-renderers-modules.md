---
'gridnova': minor
---

The calendar and the rich editors (`datetime`, `daterange`, `multiselect`, `treeselect`, `file`, `rating`, `slider`) are `editorsModule` (`gridnova/modules/editors`), and the renderers by name (`rating`, `progress`, `image`, `avatar`, `tags`, `file`, `treeselect`) are `renderersModule` (`gridnova/modules/renderers`). `gridnova` and `gridnova/lite` register both, so apps on either see no change. The editor and renderer functions (`dateEditor`, `ratingRenderer`, …) are still exported as before.
