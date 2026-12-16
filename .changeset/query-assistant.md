---
'gridnova': minor
'gridnova-angular': minor
---

Natural-language queries: the `queryAssistant` option and `grid.ask(question)` hand a question and a description of the columns to the app's own model, check the view it answers with (unknown columns or operators reject it) and apply its sort, filters, advanced filter, quick filter, grouping and pivot as one undo step. A small question input appears in the status bar (`queryBar: false` leaves it out). Also `grid.applyQuery(query)`, `grid.getQuery()` and the `queryAnswered` event (an output in `gridnova-angular`). No provider or network in core.
