---
'gridnova': minor
---

Combined column filters: `filter: 'multi'` shows several filters in one popup (conditions as text, number or date, and the value list, chosen with `filterParts`), joined by and. The model is `{ op: 'multi', filters }`; it is saved in the state, works in the advanced filter and is sent to a `dataSource` as it is. The filter row edits the first condition part and keeps the others.
