# gridnova

## 1.0.0

First release. A free (MIT) data grid in plain TypeScript, with no runtime dependencies. See [docs/API.md](../../docs/API.md) for every option and method.

### Rows and columns

- Row and column virtualization; left and right pinned columns; header groups on several levels; sticky header and footer.
- Resize, drag to reorder, show and hide, pin, `flex` widths, auto-size.
- Rows of different heights (`getRowHeight`, `setRowHeight`, `autoHeight` columns); rows pinned to the top or bottom; cells that span several columns; merged cells.
- Drag rows to reorder them, into another parent in tree data, into another grid or onto any element.
- Right-to-left layout with `rtl: true`.

### Data

- Multi-column sort, a filter row (`>10`, `1..5`, `^start`, `=exact`, `!not`, `&` and `|`), an Excel-style filter popup with a value list, and a quick filter.
- Group by one or more columns, with aggregates, and a group panel to group by dragging headers onto it.
- Tree data from nested `children` or a `parentId` field; parent rows can total the rows below them (`aggregateParents`).
- Pivot mode (rows × columns × values) with exact subtotals and totals, from the API or a Pivot tab in the side panel, in memory or on a server (`params.pivot`, `pivotKeys`, `serverPivot`). `computePivot` gives the result for another grid.
- Footer totals with `sum`, `avg`, `min`, `max`, `count` or your own function.
- Server data through a `dataSource`: rows loaded in blocks as they scroll into view, with sort, filters, grouping and pivot done on the server.
- Pagination with a page bar.
- Save and restore column layout, sort, filters, grouping, pivot and open rows (`getState`, `setState`, `persistState`).

### Editing

- Built-in editors for text, numbers, dates, options (with type-to-filter for long lists), check boxes and long text, plus your own.
- `required` and `validator` checks, row-level validation, undo and redo.
- Change tracking (added, changed, deleted rows), `getChanges`, `getSaveData`, `save` with server ids and errors, `commitChanges`, `revertChanges`.
- An add and edit row form (`openRowForm`).
- Select rows by dragging down the checkbox column, or with Shift+click.
- `newRowPosition` sets where new rows go: under the focused row (default; at the top of the page shown when none is focused), at the top, or at the bottom.
- Excel-style fill handle; copy, cut and paste with Excel and Google Sheets; find and replace (Ctrl+F, Ctrl+H).
- Formulas: computed columns (`formula: 'qty * price'`) and cells where users type `=qty * price`. A safe parser (no `eval`) with common functions, `AND` / `OR`, error codes and `registerFunction`.

### Display

- Cell and header renderers returning text, DOM nodes, HTML or React and Vue components; icons from any icon set.
- Sparklines (line, area, bars, win/loss) and data bars in cells, drawn in SVG.
- Conditional formats: rules by condition, formula or code, with classes, styles or color scales.
- Cells that flash green or red when their value changes (`flashChanges`, `flashCells`).
- Charts of the selected cells (bar, line, pie) in a movable panel or your own element (`openChart`, `getChartData`).
- Master–detail rows, tooltips, a status bar, a header menu and your own menus, a side panel with Columns, Filters and Pivot tabs.
- Theming with CSS custom properties; dark, striped and borderless variants.

### Import, export and print

- CSV and native `.xlsx` export with header groups, formats, group outlines and totals; the `.xlsx` writer has no dependencies.
- Import CSV, TSV or `.xlsx` files as tracked changes.
- Print every page with the header repeated.

### Other

- Keyboard navigation, ARIA grid roles for screen readers, touch gestures.
- Plugins, named editors, renderers, aggregates and column presets, 50+ events (with cancelable `before…` events), translatable UI text (`localeText`).
- `pnpm --filter gridnova bench` times sort, filters, editing, grouping, formulas, pivot, export and tree totals on 100,000 rows.
