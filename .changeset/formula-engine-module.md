---
'gridnova': minor
---

The formula parser and evaluator are `formulaEngineModule` (`gridnova/modules/formula-engine`). `gridnova` and `gridnova/lite` register it, so apps on either see no change. Without it, a grid with formula columns, typed formulas, spreadsheet mode, `names` or conditional rules with a formula throws an error naming the import when it is created, and so do `setColumns` and `setOptions`. `formulaModule` (the built-in functions) needs it.
