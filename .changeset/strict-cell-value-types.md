---
'gridnova': minor
---

Stricter types: cell values in the public API are `unknown` instead of `any`. This covers `CellParams.value`, the column callbacks (`valueGetter`, `valueSetter`, `formatter`, `parser`, `validator`, `asyncValidator`, `comparator`, custom rules, aggregates), formula functions given to `registerFunction` (`FormulaFunction`), event values (`oldValue`, `newValue`, conflicts), filter values, editors' `getValue()`, the server reply given to `parse` in `restSource` / `graphqlSource`, and `grid.getValue()` / `setValue()`. A callback can still name the type it expects, e.g. `validator: (v: number, row) => ...` or `registerAggregate('sum2', (values: number[]) => ...)`; where a value is read from the params object, narrow it (`p.value as number`). Row objects stay `Record<string, any>`, so app interfaces keep working as row types.
