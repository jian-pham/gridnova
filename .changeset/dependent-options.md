---
'gridnova': minor
---

Dependent options and server lookups. A column's `options` can be a function of the row (country → port); every place with a row uses that row's list, the others the labels seen. New rule `{ type: 'inOptions' }` marks a value the row's list lacks. New column `lookup: { search, minLength, delay, label }` turns the combo editor into a debounced server search that aborts the older request.
