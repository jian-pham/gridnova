---
'gridnova': minor
'gridnova-angular': minor
---

Sheet protection, as Excel's Protect Sheet (item 103): the `protection` option and `protectSheet(protection?)` / `unprotectSheet(password?)` / `isSheetProtected()` / `getSheetProtection()`. While protected, cells are locked unless their format says `locked: false` (the default, as in Excel): typing, F2, the formula bar, paste, fill, Delete and replace skip them, a cut over them is refused, and the user is told (`protectedCell` in `localeText`, event `protectionBlocked`). `allow…` flags keep formatting cells, columns and rows, inserting and deleting columns and rows, sorting, filtering and notes allowed. A password is kept only as a salted SHA-512 hash, as Excel writes it; it is not security. Excel export writes `<sheetProtection>` and unlocked cell styles; import reads them with `protection: true` (part of `xlsx: 'full'`), as does `readXlsxSheet(bytes, { protection: true })`. New events `protectionChanged` and `protectionBlocked` (outputs in `gridnova-angular`). Nothing changes without the option.
