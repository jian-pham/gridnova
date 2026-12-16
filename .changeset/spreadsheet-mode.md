---
'gridnova': minor
---

Spreadsheet mode: `spreadsheet: true` adds column letters over the headers (click to select a column), row numbers as formulas address them, a name box with the active cell's address (type `B12` or `A1:C4` and Enter to go there, Ctrl+G to focus it) and a formula bar that shows and edits the raw value or formula of the active cell. Each part can be turned off (`{ columnLetters, rowNumbers, nameBox, formulaBar }`). New methods `getCellAddress`, `getCellAt` and `goToCell` work with or without the mode.
