---
'gridnova': minor
'gridnova-angular': minor
---

`editType: 'form'`: Enter, F2, typing and a double click open the row form on the cell's row, the keyboard in that cell's field (with the typed key). The row form (`openRowForm(rowId?)`, `openRowForm()` to add) now puts a column's own editor (`textarea`, `multiselect`, `treeselect`, `datetime`, `rating`, a registered one or a factory) in its field, with its pop-ups inside the dialog; waits for `asyncValidator` answers before it closes and shows a refusal on the field (`localeText.formChecking` while waiting), handing the answers to the grid so it does not ask again; links each message to its field (`aria-describedby`); keeps Tab inside; and takes a `focus` option. New events `beforeRowForm` (cancelable) and `rowFormSaved`, with Angular outputs. Columns without an `editor` keep the form's own fields.
