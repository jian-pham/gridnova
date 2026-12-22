# gridnova API

`createGrid(container, options)` returns the grid, which is also the API object.

## Frameworks

The core works in any page. These packages wrap it for a framework; each re-exports the core's API and types.

| Package                                             | What                                                                                                                                 |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| [`gridnova-react`](../packages/react/README.md)     | `<GridNova>` component; JSX in cells through portals                                                                                 |
| [`gridnova-vue`](../packages/vue/README.md)         | `<GridNova>` component for Vue 3; vnodes in cells                                                                                    |
| [`gridnova-angular`](../packages/angular/README.md) | `<gn-grid>` standalone component; `ngCell(Component, inputs)` in cells                                                               |
| [`gridnova-svelte`](../packages/svelte/README.md)   | `<GridNova>` component for Svelte 5; `cell(Component, props)` in cells                                                               |
| [`gridnova-element`](../packages/element/README.md) | `<gridnova-grid>` custom element, for any page or framework; a one-file script-tag build with the CSS (`gridnova-element.global.js`) |

**Server rendering.** Every package imports on Node without a DOM, and each component renders on the server to an empty element of class `gn-host` (no `style` attribute, see [Content Security Policy](#content-security-policy)); the grid is created in the browser after hydration (`useEffect`, `onMounted`, `onMount`, `afterNextRender`, `connectedCallback`). The tests render each one on Node (`react-dom/server`, `vue/server-renderer`, `svelte/server`, `@angular/platform-server`) and hydrate React and Vue in jsdom without a mismatch. Size the element with CSS so the page does not jump when the grid appears; tested with the frameworks' own renderers, not inside Next.js, Nuxt, SvelteKit or Angular SSR builds.

## Grid options

| Option                                                      | Type                                                                                           | Default                            |                                                                                                                                                                                                                                                                                                                               |
| ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `columns`                                                   | `ColumnDef[]`                                                                                  | required                           | Columns. A column with `children` is a header group.                                                                                                                                                                                                                                                                          |
| `rowData`                                                   | `T[]`                                                                                          | `[]`                               | Rows.                                                                                                                                                                                                                                                                                                                         |
| `getRowId`                                                  | `(row) => string \| number`                                                                    | generated                          | Stable row ids. Needed for `getNode`, `setValue`, `deleteRows([id])`.                                                                                                                                                                                                                                                         |
| `dataSource`                                                | `{ getRows(params) }`                                                                          |                                    | Rows from a server, loaded in blocks as they scroll into view. See [Server-side data](#server-side-data).                                                                                                                                                                                                                     |
| `serverBlockSize` / `serverMaxBlocks` / `serverMaxRequests` | `number`                                                                                       | `100` / `100` / `2`                | Rows per request, blocks kept in memory, requests at the same time.                                                                                                                                                                                                                                                           |
| `viewportSource` / `viewportDebounce`                       | `{ subscribe(range, push) => unsubscribe }` / `number`                                         | / `100`                            | Live values for the rows in view. See [Live viewport data](#live-viewport-data).                                                                                                                                                                                                                                              |
| `getChildCount`                                             | `(groupRow) => number`                                                                         |                                    | With `dataSource` and `groupBy`: the number of rows in a group row from the server, shown next to its label.                                                                                                                                                                                                                  |
| `defaultColumn`                                             | `Partial<ColumnDef>`                                                                           |                                    | Defaults merged into every column.                                                                                                                                                                                                                                                                                            |
| `rowHeight` / `headerHeight`                                | `number`                                                                                       | `34` / `38`                        | Pixels.                                                                                                                                                                                                                                                                                                                       |
| `fitColumns`                                                | `boolean`                                                                                      | `true`                             | Columns grow to fill the grid width, in proportion to their widths; never below them (a wider set scrolls). `flex`, pinned and hand-sized columns are left alone. See [Column widths](#column-widths).                                                                                                                        |
| `getRowHeight`                                              | `({ data, node }) => number \| null`                                                           |                                    | Height of a row when rows differ; nothing for `rowHeight`. See [Row heights](#row-heights).                                                                                                                                                                                                                                   |
| `detailRenderer`                                            | `({ data, node }) => content`                                                                  |                                    | Master–detail: content under an opened row (element, `{ html }`, `{ mount }`, text). See [Master–detail](#masterdetail).                                                                                                                                                                                                      |
| `detailHeight`                                              | `number \| 'auto' \| ({ data, node }) => number`                                               | `240`                              | Height of a detail panel; `'auto'` fits the content.                                                                                                                                                                                                                                                                          |
| `isRowMaster`                                               | `(row) => boolean`                                                                             | every row                          | Which rows can be opened.                                                                                                                                                                                                                                                                                                     |
| `findBar`                                                   | `boolean`                                                                                      | `true`                             | Ctrl+F opens the find bar, Ctrl+H find and replace.                                                                                                                                                                                                                                                                           |
| `statusBar`                                                 | `boolean                                                                                       | { rows, aggregates, panels }`      | `false`                                                                                                                                                                                                                                                                                                                       | A bar with the row count and the count / sum / average of the selected range, or panels of your own. See [Status bar](#status-bar). |
| `queryAssistant`                                            | `(question, context) => GridQuery \| Promise<GridQuery>`                                       |                                    | Natural-language queries: `grid.ask()` and an input in the status bar. See [Natural-language queries](#natural-language-queries).                                                                                                                                                                                             |
| `queryBar`                                                  | `boolean`                                                                                      | `true`                             | With `queryAssistant`, the question input in the status bar.                                                                                                                                                                                                                                                                  |
| `smartPaste`                                                | `(text, context) => rows \| Promise<rows>`                                                     |                                    | Smart paste: free text into rows. `grid.smartPaste()`, Ctrl+Shift+V and a cell menu item. See [AI hooks](#ai-hooks).                                                                                                                                                                                                          |
| `sidePanel`                                                 | `boolean                                                                                       | { panels, open, width }`           | `false`                                                                                                                                                                                                                                                                                                                       | Tabs at the right edge for Columns, Filters and (when listed) Pivot panels. See [Side panel](#side-panel).                          |
| `toolbar`                                                   | `boolean \| ToolbarItem[] \| { items, exportFormats, exportOptions, searchDelay }`             | `false`                            | A bar above the grid: quick search, Columns, Filters, Density and Export menus, print, undo / redo and items of your own. See [Toolbar](#toolbar).                                                                                                                                                                            |
| `density`                                                   | `'compact' \| 'standard' \| 'comfortable'`                                                     | `'standard'`                       | Row and header height: `compact` is 0.75 times `rowHeight` / `headerHeight`, `comfortable` 1.3 times. `setDensity(d)`, `getDensity()`, event `densityChanged`.                                                                                                                                                                |
| `responsive`                                                | `boolean`                                                                                      | `false`                            | Columns that do not fit the width hide (lowest `hidingPriority` first) and show in an expandable row detail. See [Responsive columns](#responsive-columns).                                                                                                                                                                   |
| `listView`                                                  | `{ renderer, breakpoint, rowHeight }`                                                          |                                    | Rows as cards drawn by `renderer`, below `breakpoint` px or always. See [List view](#list-view).                                                                                                                                                                                                                              |
| `pinnedTopRowData` / `pinnedBottomRowData`                  | `T[]`                                                                                          |                                    | Rows that stay under the header / above the footer: not sorted, filtered, paged or edited.                                                                                                                                                                                                                                    |
| `ariaLabel`                                                 | `string`                                                                                       |                                    | Accessible name of the grid.                                                                                                                                                                                                                                                                                                  |
| `announcements`                                             | `boolean`                                                                                      | `true`                             | A polite live region reads sort, filter and grouping changes and keyboard column resizes out to screen readers. See [Accessibility](#accessibility).                                                                                                                                                                          |
| `editable`                                                  | `boolean`                                                                                      | `false`                            | Grid-wide default for `column.editable`.                                                                                                                                                                                                                                                                                      |
| `editType`                                                  | `'cell' \| 'row' \| 'form'`                                                                    | `'cell'`                           | What Enter, F2, typing and double click open: one cell's editor, editors in every editable cell of the row, saved together as one undo step, or the row form on that row. See [Full-row editing](#full-row-editing) and [Row form](#row-form).                                                                                |
| `form`                                                      | `RowFormLayout`                                                                                |                                    | Layout of the row form: field order, groups with titles, fields per line; columns hidden in the grid show in the form when listed. See [Row form](#row-form).                                                                                                                                                                 |
| `rowEditActions`                                            | `boolean`                                                                                      | `false`                            | Adds a column pinned right with an Edit button on each editable row, and Save / Cancel on the row being edited. Works with either `editType`.                                                                                                                                                                                 |
| `rowSelection`                                              | `'none' \| 'single' \| 'multiple'`                                                             | `'multiple'`                       |                                                                                                                                                                                                                                                                                                                               |
| `checkboxColumn`                                            | `boolean`                                                                                      | `false`                            | Pinned checkbox column. Drag down it to select (or clear) every row it passes; Shift+click selects from the last row clicked.                                                                                                                                                                                                 |
| `newRowPosition`                                            | `'focused'                                                                                     | 'top'                              | 'bottom'`                                                                                                                                                                                                                                                                                                                     | `'focused'`                                                                                                                         | Where `addRows` and the add-row form put new rows without an `index`: under the focused row (or, with none, at the top of the page shown), at the top of the page shown, or after the last row. With a `dataSource` they go on top until saved. |
| `rowNumbers`                                                | `boolean`                                                                                      | `false`                            | Pinned row-number column. Click it to select whole rows.                                                                                                                                                                                                                                                                      |
| `statusColumn`                                              | `boolean`                                                                                      | `false`                            | Pinned column showing each row's unsaved state: I (added), U (changed), D (deleted); blank when unchanged. Hover for an explanation.                                                                                                                                                                                          |
| `filterRow`                                                 | `boolean`                                                                                      | `false`                            | Filter inputs under the header.                                                                                                                                                                                                                                                                                               |
| `filterMenu`                                                | `boolean`                                                                                      | `true`                             | A filter button in each header that opens the Excel-style filter popup. See [Filter popup](#filter-popup).                                                                                                                                                                                                                    |
| `filterTree`                                                | `boolean`                                                                                      | `false`                            | The filter popup of every date column lists its values as years → months → days. See [Date tree](#date-tree).                                                                                                                                                                                                                 |
| `filterBuilder`                                             | `boolean`                                                                                      | `false`                            | Adds **Filter builder…** to the header menu and the side panel's filters panel. See [Filter builder](#filter-builder). The API works without it.                                                                                                                                                                              |
| `footer`                                                    | `boolean`                                                                                      | auto                               | Totals row. On when a column has `aggregate`.                                                                                                                                                                                                                                                                                 |
| `groupTotalRow`                                             | `'top' \| 'bottom'`                                                                            | `'top'`                            | With group by: `'bottom'` puts each open group's totals in a row under its rows. See [Total rows](#total-rows).                                                                                                                                                                                                               |
| `grandTotalRow`                                             | `'top' \| 'bottom' \| 'pinnedBottom'`                                                          |                                    | A row with the totals of every row: first or last in the list, or the footer. See [Total rows](#total-rows).                                                                                                                                                                                                                  |
| `totalsCacheSize`                                           | `number`                                                                                       | `16777216`                         | Most numbers (8 bytes each) kept between value pushes so footer and group totals move by the difference. `0`: none. See [Transactions](#transactions).                                                                                                                                                                        |
| `groupBy`                                                   | `string[]`                                                                                     | `[]`                               | Column ids or fields to group by; `'date:month'` groups dates by an interval (see [Date intervals](#date-intervals)).                                                                                                                                                                                                         |
| `groupPanel`                                                | `boolean`                                                                                      | `false`                            | A bar above the header to group rows by dragging headers onto it. See [Group panel](#group-panel).                                                                                                                                                                                                                            |
| `spreadsheet`                                               | `boolean \| SpreadsheetOptions`                                                                | `false`                            | Column letters, row numbers, a name box and a formula bar. See [Spreadsheet mode](#spreadsheet-mode).                                                                                                                                                                                                                         |
| `names`                                                     | `Record<string, string>`                                                                       |                                    | Named ranges and constants for formulas. See [Named ranges](#named-ranges).                                                                                                                                                                                                                                                   |
| `dateSerials`                                               | `boolean`                                                                                      | `false`                            | Formulas read dates as Excel serial numbers. See [Serial dates](#serial-dates).                                                                                                                                                                                                                                               |
| `mergeCells`                                                | `MergeArea[]`                                                                                  |                                    | Cells merged into one box. See [Merge cells](#merge-cells).                                                                                                                                                                                                                                                                   |
| `freeze`                                                    | `{ rows?, columns? }`                                                                          |                                    | Frozen rows at the top and columns at the left. See [Freeze panes](#freeze-panes).                                                                                                                                                                                                                                            |
| `flashChanges` / `flashDuration`                            | `boolean` / `number`                                                                           | `false` / `1000`                   | Cells light up when their value changes. See [Cell flash](#cell-flash).                                                                                                                                                                                                                                                       |
| `animateRows`                                               | `boolean`                                                                                      | `false`                            | Rows slide to their new place after sort, filter, group open / close, row moves, adds and removes. See [Row animation](#row-animation).                                                                                                                                                                                       |
| `rtl`                                                       | `boolean`                                                                                      | `false`                            | Right-to-left layout. See [Right to left](#right-to-left).                                                                                                                                                                                                                                                                    |
| `alignedGrids`                                              | `Grid[]`                                                                                       |                                    | Grids whose columns and horizontal scroll stay lined up with this one, both ways. See [Aligned grids](#aligned-grids).                                                                                                                                                                                                        |
| `pivot`                                                     | `PivotConfig`                                                                                  |                                    | Starts in pivot mode. See [Pivot](#pivot).                                                                                                                                                                                                                                                                                    |
| `groupDefaultExpanded`                                      | `boolean \| number`                                                                            | `false`                            | `true` expands all levels; a number expands that many levels.                                                                                                                                                                                                                                                                 |
| `stickyGroupRows`                                           | `boolean`                                                                                      | `false`                            | While the rows of an open group (grouping or tree data) scroll, its group row stays under the header. See [Sticky group rows](#sticky-group-rows).                                                                                                                                                                            |
| `groupAggFiltering`                                         | `boolean`                                                                                      | `false`                            | With group by, a filter on a column with `aggregate` tests each group's aggregate instead of the rows (SQL HAVING). See [Filtering groups](#filtering-groups).                                                                                                                                                                |
| `groupFilter`                                               | `(group, level) => boolean`                                                                    |                                    | With group by, keeps only the groups this returns true for.                                                                                                                                                                                                                                                                   |
| `pagination`                                                | `boolean`                                                                                      | `false`                            | Shows rows a page at a time, with a page bar under the grid. See [Pagination](#pagination).                                                                                                                                                                                                                                   |
| `pageSize` / `pageSizes`                                    | `number` / `number[]`                                                                          | `100` / `[20, 50, 100, 500]`       | Rows per page, and the choices in the page bar (`[]` hides them).                                                                                                                                                                                                                                                             |
| `treeData`                                                  | `boolean \| { childrenField?, parentIdField?, idField?, defaultExpanded?, aggregateParents? }` |                                    | Tree rows. See [Tree totals](#tree-totals). `getChildren` and `isParent` load children lazily: see [Lazy tree children](#lazy-tree-children).                                                                                                                                                                                 |
| `hideDeletedRows`                                           | `boolean`                                                                                      | `false`                            | Hide deleted rows instead of striking them through.                                                                                                                                                                                                                                                                           |
| `inferTypes`                                                | `boolean \| number`                                                                            | `false`                            | Columns without `type` take one from their values (number, date, boolean, else text) in the first 20 rows, or that many. See [Data types and hidden rows](#data-types-and-hidden-rows).                                                                                                                                       |
| `undoLimit`                                                 | `number`                                                                                       | `100`                              |                                                                                                                                                                                                                                                                                                                               |
| `theme`                                                     | `string`                                                                                       |                                    | Extra root classes, e.g. `gn-theme-dark` or your own.                                                                                                                                                                                                                                                                         |
| `id`                                                        | `string`                                                                                       |                                    | The root's `id`, to style one grid of several: `#orders .gn-cell`. See [Styling the parts](#styling-the-parts).                                                                                                                                                                                                               |
| `icons`                                                     | `Partial<Record<IconName, IconSpec>>`                                                          | built-in                           | Replace the grid's icons (`sort`, `sortDesc`, `toggle`, `check`, `indeterminate`, `empty`, `filter`) from any icon set. See [Custom content and icons](#custom-content-and-icons).                                                                                                                                            |
| `components`                                                | `{ select?, date?, number?, checkbox?, input? }`                                               |                                    | Your own controls in place of the grid's: every drop-down, including the editors', and every date, number, text and check box outside cells. See [Drop-downs](#drop-downs), [Date boxes](#date-boxes), [Number boxes](#number-boxes), [Text boxes](#text-boxes) and [Check boxes](#check-boxes).                              |
| `nativeControls`                                            | `boolean \| 'touch'`                                                                           | `false`                            | The browser's `<select>` instead of the grid's themed drop-down; `'touch'` on touch screens only. See [Drop-downs](#drop-downs).                                                                                                                                                                                              |
| `headerMenu`                                                | `boolean                                                                                       | ({ column, items }) => MenuItem[]` | `true`                                                                                                                                                                                                                                                                                                                        | Right-click menu on headers. `false` turns it off; a function edits the built-in items.                                             |
| `headerGroupMenu`                                           | `boolean \| ({ group, columns, items }) => MenuItem[]`                                         | `true`                             | Right-click menu on group headers (columns with `children`). Off as well when `headerMenu` is `false`.                                                                                                                                                                                                                        |
| `cellMenu`                                                  | `boolean \| ({ node, column, value, rowIndex, event, items }) => MenuItem[]`                   | `true`                             | Right-click menu of body cells: `false` turns the built-in one off, a function adds the app's items to the built-in ones. See [Menus](#menus).                                                                                                                                                                                |
| `rowStyle`                                                  | `(node) => style`                                                                              |                                    | Inline styles for a row.                                                                                                                                                                                                                                                                                                      |
| `locale`                                                    | `string`                                                                                       | browser                            | Used by the default number and date formatting.                                                                                                                                                                                                                                                                               |
| `enableRangeSelection` / `enableClipboard`                  | `boolean`                                                                                      | `true`                             |                                                                                                                                                                                                                                                                                                                               |
| `pasteFormats`                                              | `boolean`                                                                                      | `false`                            | A paste takes the cell formats the copying app put in its HTML (Excel, LibreOffice Calc, Google Sheets, another grid). See [Clipboard](#clipboard).                                                                                                                                                                           |
| `pasteMerges`                                               | `boolean`                                                                                      | `false`                            | A paste of a table with merged areas (`colspan` / `rowspan`) merges those cells, as Excel does. See [Clipboard](#clipboard).                                                                                                                                                                                                  |
| `keyBindings`                                               | `Partial<Record<KeyAction, string \| string[] \| null>>`                                       |                                    | Moves the grid's own key actions to other keys (`'Mod+Shift+F'`, several in an array) or turns them off (`null`). `Mod` is Ctrl, or Cmd on a Mac. See [Keyboard](#keyboard).                                                                                                                                                  |
| `fillHandle`                                                | `boolean`                                                                                      | `true`                             | The small square on the range (shown when some column is editable). Drag it down, up, right or left to copy the range or continue its series: numbers and dates with a constant step, text ending in a number (`Item 1` → `Item 2`). Hold Ctrl to switch between copy and series. One undo step; read-only cells are skipped. |
| `tooltipDelay`                                              | `number`                                                                                       | `500`                              | Milliseconds of hover before a tooltip shows. See [Tooltips](#tooltips).                                                                                                                                                                                                                                                      |
| `notes`                                                     | `boolean`                                                                                      | `false`                            | Lets the user add, edit and delete [cell notes](#cell-notes) from the cell menu and with Shift+F2. Notes set in code show either way.                                                                                                                                                                                         |
| `cellNotes`                                                 | `{ rowId, colId, text }[]`                                                                     |                                    | Notes to start with.                                                                                                                                                                                                                                                                                                          |
| `userFormatting`                                            | `boolean \| { textColors?, fillColors? }`                                                      | `false`                            | Lets the user format cells: Ctrl+B / I / U, and bold, italic, underline, colors and alignment in the cell menu. See [Cell formats](#cell-formats).                                                                                                                                                                            |
| `protection`                                                | `boolean \| SheetProtection`                                                                   |                                    | Protects the sheet: the user changes only cells whose format has `locked: false`, and does what its `allow…` flags allow. `false`: not protected, with **Locked** in the format menu. See [Sheet protection](#sheet-protection).                                                                                              |
| `cellFormats`                                               | `{ rowId, colId, format }[]`                                                                   |                                    | Cell formats to start with.                                                                                                                                                                                                                                                                                                   |
| `rowClass`                                                  | `(node) => string`                                                                             |                                    | Extra class on a row.                                                                                                                                                                                                                                                                                                         |
| `localeText`                                                | `Partial<LocaleText>`                                                                          | English                            | UI text: `noRows`, `total`, `required`, `filterPlaceholder`, `saving`, `formAddTitle`, `formEditTitle`, `formSave`, `formCancel`, `confirmDelete`, and more. Fifteen translations ship as `gridnova/locales/<code>`: see [Translations](#translations).                                                                       |
| `loading`                                                   | `boolean \| string`                                                                            | `false`                            | A spinner over the body and `aria-busy` on the grid; a string replaces `localeText.loading`. See [Loading overlay](#loading-overlay).                                                                                                                                                                                         |
| `plugins`                                                   | `GridPlugin[]`                                                                                 |                                    | Run at creation. See [Extending](#extending).                                                                                                                                                                                                                                                                                 |
| `modules`                                                   | `GridModule[]`                                                                                 |                                    | Feature modules for `gridnova/lite`, read at creation; `gridnova` registers them all. See [Light entry point](#light-entry-point).                                                                                                                                                                                            |
| `rowValidator`                                              | `(row) => Record<colId, message> \| void`                                                      |                                    | Cross-field checks, run together with the column validators.                                                                                                                                                                                                                                                                  |
| `validateRowOnEdit`                                         | `boolean`                                                                                      | `false`                            | Check the whole row, `rowValidator` included, after each change to it.                                                                                                                                                                                                                                                        |
| `validationMode`                                            | `'blocking' \| 'highlight'`                                                                    |                                    | What happens to a value that fails its checks: `blocking` does not write it, `highlight` writes it and marks the cell. Unset: the cell editor blocks, other writes highlight. See [Validation rules](#validation-rules).                                                                                                      |
| `asyncValidationTimeout`                                    | `number`                                                                                       | `15000`                            | Milliseconds an `asyncValidator` may take before its request is aborted and the cell is marked `localeText.asyncValidationTimedOut`. `0`: no limit. See [Asynchronous checks](#asynchronous-checks).                                                                                                                          |
| `onSave`                                                    | `SaveHandler`                                                                                  |                                    | Default handler for `save()`.                                                                                                                                                                                                                                                                                                 |
| `confirmDelete`                                             | `(rows) => boolean \| Promise<boolean>`                                                        | `window.confirm`                   | Used by `confirmDeleteRows()`.                                                                                                                                                                                                                                                                                                |
| `initialState`                                              | `GridState`                                                                                    |                                    | State to start with, e.g. from `getState()`. See [Saving the state](#saving-the-state).                                                                                                                                                                                                                                       |
| `persistState`                                              | `string \| { key, parts?, storage? }`                                                          |                                    | Keeps the state in `localStorage` (or `storage`) under `key` and restores it on create. What was saved wins over `initialState`.                                                                                                                                                                                              |

## Column definition

| Property                                     | Type                                                                                                                                                                                          |                                                                                                                                                                                                                                                                                                                                          |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `field`                                      | `string`                                                                                                                                                                                      | Row property, dot paths allowed.                                                                                                                                                                                                                                                                                                         |
| `colId`                                      | `string`                                                                                                                                                                                      | Defaults to `field`.                                                                                                                                                                                                                                                                                                                     |
| `header`                                     | `string`                                                                                                                                                                                      |                                                                                                                                                                                                                                                                                                                                          |
| `children`                                   | `ColumnDef[]`                                                                                                                                                                                 | Makes the column a header group.                                                                                                                                                                                                                                                                                                         |
| `groupId`                                    | `string`                                                                                                                                                                                      | Id of a header group, for `setColumnGroupOpened` and the state. Default: the header (made unique).                                                                                                                                                                                                                                       |
| `openByDefault`                              | `boolean`                                                                                                                                                                                     | A collapsible header group starts open. See [Collapsible column groups](#collapsible-column-groups).                                                                                                                                                                                                                                     |
| `columnGroupShow`                            | `'open' \| 'closed'`                                                                                                                                                                          | Inside a header group: shown only while the group is open, or only while it is closed.                                                                                                                                                                                                                                                   |
| `type`                                       | `'text' \| 'number' \| 'date' \| 'boolean' \| 'select'`                                                                                                                                       | Picks the default sorting, filter, editor, alignment and export format. Without it the column is `text`, or what `inferTypes` finds.                                                                                                                                                                                                     |
| `width`, `minWidth`, `maxWidth`, `flex`      | `number`                                                                                                                                                                                      |                                                                                                                                                                                                                                                                                                                                          |
| `pinned`                                     | `'left' \| 'right'`                                                                                                                                                                           |                                                                                                                                                                                                                                                                                                                                          |
| `hidden`, `sortable`, `resizable`, `movable` | `boolean`                                                                                                                                                                                     |                                                                                                                                                                                                                                                                                                                                          |
| `editable`                                   | `boolean \| (params) => boolean`                                                                                                                                                              |                                                                                                                                                                                                                                                                                                                                          |
| `required`                                   | `boolean`                                                                                                                                                                                     |                                                                                                                                                                                                                                                                                                                                          |
| `rules`                                      | `ValidationRule[]`                                                                                                                                                                            | Built-in checks: `min`, `max`, `minLength`, `maxLength`, `pattern`, `compare`, `inOptions`, `custom`. Run after `required`, before `validator`; skipped on a blank cell. See [Validation rules](#validation-rules).                                                                                                                      |
| `dependsOn`                                  | `string[]`                                                                                                                                                                                    | Column ids whose changes recheck this column on the same row. `compare` rules add theirs.                                                                                                                                                                                                                                                |
| `validationMode`                             | `'blocking' \| 'highlight'`                                                                                                                                                                   | Overrides the grid's `validationMode` for this column.                                                                                                                                                                                                                                                                                   |
| `validator`                                  | `(value: unknown, row) => true \| string`                                                                                                                                                     | Return an error message to reject a value.                                                                                                                                                                                                                                                                                               |
| `asyncValidator`                             | `(value: unknown, row, { signal }) => Promise<true \| string \| void>`                                                                                                                        | A check that needs an answer from elsewhere, such as the server. See [Asynchronous checks](#asynchronous-checks).                                                                                                                                                                                                                        |
| `valueGetter` / `valueSetter`                | functions                                                                                                                                                                                     | Computed or custom-stored values.                                                                                                                                                                                                                                                                                                        |
| `ai`                                         | `{ fill, prompt?, batchSize?, concurrency?, dependsOn? }`                                                                                                                                     | An AI column: `fill` (the app's model) gives the values of rows that have none. See [AI hooks](#ai-hooks).                                                                                                                                                                                                                               |
| `formula` / `formulas`                       | string / boolean                                                                                                                                                                              | A computed column (`'qty * price'`), or cells that accept typed formulas (`=qty*price`). See [Formulas](#formulas).                                                                                                                                                                                                                      |
| `sparkline` / `dataBar`                      | objects                                                                                                                                                                                       | Options of the built-in `renderer: 'sparkline'` and `renderer: 'bar'`. See [Sparklines and data bars](#sparklines-and-data-bars).                                                                                                                                                                                                        |
| `link`                                       | object                                                                                                                                                                                        | Options of `renderer: 'link'`: `label`, the text shown instead of the address (text, or `(url, row) => text`). See [Links](#links).                                                                                                                                                                                                      |
| `formatter`                                  | `(value: unknown, params) => string`                                                                                                                                                          | Display text.                                                                                                                                                                                                                                                                                                                            |
| `parser`                                     | `(text) => unknown`                                                                                                                                                                           | For typed and pasted text.                                                                                                                                                                                                                                                                                                               |
| `renderer`                                   | `string \| (params) => string \| Node \| { html }`                                                                                                                                            | Custom cell content, or the name of a registered renderer. Strings are text; `{ html }` is inserted as markup (not sanitized).                                                                                                                                                                                                           |
| `headerRenderer`                             | `(column) => string \| Node \| { html }`                                                                                                                                                      | Custom header content.                                                                                                                                                                                                                                                                                                                   |
| `merge`                                      | `boolean`, `(a, b) => boolean`                                                                                                                                                                | Merges cells down the column while neighbouring rows have the same value (or the function says so). Blanks and group rows never merge. Visual only: each row keeps its own value. Clicks land on the row under the pointer, arrow keys step over a whole merged cell, and a range that touches one grows to take all of it, as in Excel. |
| `preset`                                     | `string`                                                                                                                                                                                      | Name of a registered preset (a partial column definition merged under this one).                                                                                                                                                                                                                                                         |
| `form`                                       | `false \| { span?: number, placeholder? }`                                                                                                                                                    | Row-form field settings. `false` leaves the column out of the form; `span` is how many of the form's columns the field takes (at most all of them). See [Row form](#row-form).                                                                                                                                                           |
| `editor`                                     | `'text' \| 'number' \| 'date' \| 'datetime' \| 'daterange' \| 'time' \| 'select' \| 'multiselect' \| 'treeselect' \| 'checkbox' \| 'file' \| 'rating' \| 'slider' \| string \| EditorFactory` | Built-in or registered name, or a factory.                                                                                                                                                                                                                                                                                               |
| `options`                                    | `Array<{ value, label } \| string \| number> \| (row) => that list`                                                                                                                           | For `select` and `combo`. A function gives each row its own list (country → port). See [Dependent options](#dependent-options).                                                                                                                                                                                                          |
| `lookup`                                     | `{ search(text, row, { signal }), minLength?, delay?, label?(value, row) }`                                                                                                                   | Turns the `combo` editor (the default with a lookup) into a server search. See [Server lookups](#server-lookups).                                                                                                                                                                                                                        |
| `filter`                                     | `'text' \| 'number' \| 'date' \| 'select' \| 'multi' \| false`                                                                                                                                | Filter-row input kind. `'multi'` combines several filters in the popup; see [Combined filters](#combined-filters).                                                                                                                                                                                                                       |
| `filterParts`                                | `Array<'text' \| 'number' \| 'date' \| 'values'>`                                                                                                                                             | The parts of a `'multi'` filter, in order. Default: the type's conditions, then the values.                                                                                                                                                                                                                                              |
| `filterMenu`                                 | `boolean`                                                                                                                                                                                     | `false` hides the column's filter button and popup. `filter: false` hides them too.                                                                                                                                                                                                                                                      |
| `filterValues`                               | `unknown[]`                                                                                                                                                                                   | Values for the filter popup's list. With `dataSource` the list shows only when this is set.                                                                                                                                                                                                                                              |
| `filterTree`                                 | `boolean`                                                                                                                                                                                     | On a date column: the filter popup lists the values as years → months → days. Default: the grid's `filterTree`. See [Date tree](#date-tree).                                                                                                                                                                                             |
| `comparator`                                 | `(a: unknown, b: unknown, rowA, rowB) => number`                                                                                                                                              |                                                                                                                                                                                                                                                                                                                                          |
| `aggregate`                                  | `'sum' \| 'avg' \| 'min' \| 'max' \| 'count' \| string \| (values: unknown[], rows, context?) => unknown`                                                                                     | Footer and group rows. A string can name a registered aggregate. A function's `context` names the group: `{ groupColIds, groupKeys }`, both empty for the footer.                                                                                                                                                                        |
| `tree`                                       | `boolean`                                                                                                                                                                                     | Puts the tree and group toggle in this column.                                                                                                                                                                                                                                                                                           |
| `numberFormat` / `dateFormat`                | `Intl` options                                                                                                                                                                                | Default formatting. `numberFormat` also sets the Excel format.                                                                                                                                                                                                                                                                           |
| `cellClass` / `headerClass`                  | `string \| (params) => string`                                                                                                                                                                |                                                                                                                                                                                                                                                                                                                                          |
| `tooltip`                                    | `boolean \| 'overflow' \| (params) => string \| null`                                                                                                                                         | Cell tooltip: `'overflow'` shows the text when it is cut off, `true` always, a function returns the text.                                                                                                                                                                                                                                |
| `headerTooltip`                              | `string`                                                                                                                                                                                      | Header tooltip. Without it, the header text shows when it is cut off.                                                                                                                                                                                                                                                                    |
| `wrapHeaderText`                             | `boolean`                                                                                                                                                                                     | Long header text wraps onto more lines instead of ending in an ellipsis. Also on a header group. See [Header height](#header-height).                                                                                                                                                                                                    |
| `autoHeaderHeight`                           | `boolean`                                                                                                                                                                                     | The header row grows to fit this header's wrapped text (implies `wrapHeaderText`); on a group, that group row grows. See [Header height](#header-height).                                                                                                                                                                                |
| `wrapText`                                   | `boolean`                                                                                                                                                                                     | Long text wraps onto more lines instead of being cut off.                                                                                                                                                                                                                                                                                |
| `richText`                                   | `boolean`                                                                                                                                                                                     | Keep the [rich text](#rich-text) that comes from a paste (`pasteFormats`) or an Excel import (`richText`, `xlsx: 'full'`); without it those give plain text. Rich values the app puts in the rows are drawn in any column.                                                                                                               |
| `autoHeight`                                 | `boolean`                                                                                                                                                                                     | The row grows to fit this cell (wrapped text, rich content). Implies `wrapText`.                                                                                                                                                                                                                                                         |
| `rowDrag`                                    | `boolean`                                                                                                                                                                                     | A drag handle in the cell to move rows. See [Moving rows](#moving-rows).                                                                                                                                                                                                                                                                 |
| `detailToggle`                               | `boolean`                                                                                                                                                                                     | Puts the master–detail toggle in this column (default: the first data column).                                                                                                                                                                                                                                                           |
| `hidingPriority`                             | `number`                                                                                                                                                                                      | With `responsive`: columns that do not fit hide lowest priority first. See [Responsive columns](#responsive-columns).                                                                                                                                                                                                                    |
| `colSpan`                                    | `(params) => number`                                                                                                                                                                          | The cell spans this many columns to the right (within its pinned side). See [Column spans](#column-spans).                                                                                                                                                                                                                               |
| `rowSpan`                                    | `(params) => number`                                                                                                                                                                          | The cell spans this many rows down: one real, editable cell (unlike `merge`). See [Row spans](#row-spans).                                                                                                                                                                                                                               |
| `cellStyle`                                  | `style                                                                                                                                                                                        | (params) => style`                                                                                                                                                                                                                                                                                                                       | Inline styles for the cell element (`{ color: 'red', '--my-var': '1' }`). Leave position and size to the grid. |

Cell values reach callbacks as `unknown`: the grid cannot know what a field holds. Name the type in the callback (`validator: (v: number, row) => ...`, `formatter: (v: Date) => ...`) or narrow it where you read it (`(p.value as number) > 0`, `String(p.value)`). Row objects (`p.row`, `row`) keep your row type.

### Custom editor

Besides `text`, `number`, `date`, `select` and `checkbox`, two built-in editors are picked by name: `editor: 'combo'` is a text box that filters the column's `options` as you type (arrows and Enter, or a click, pick one; for long lists), and `editor: 'textarea'` edits text over several lines (Alt+Enter or Shift+Enter for a new line, Enter to finish). Line breaks show in cells with `wrapText` or `autoHeight`.

```ts
const colorEditor: EditorFactory = (p) => {
  const el = document.createElement('input');
  el.type = 'color';
  el.className = 'gn-editor';
  el.value = String(p.value ?? '#000000');
  return { el, focus: () => el.focus(), getValue: () => el.value };
};
```

Call `p.commit()` or `p.cancel()` from the editor to close it early.

## Methods

**Data:** `setRowData(rows)`, `getRowData({ includeDeleted })`, `getDisplayedRows()`, `getDisplayedRowCount()`, `getNode(id)`, `getNodeAt(index)`, `getValue(id, colId)`, `setValue(id, colId, value)`, `updateRow(id, partial)`, `addRows(rows, { index, parentId, focus })` (without `index`, see `newRowPosition`), `deleteRows(ids?)`, `confirmDeleteRows(ids?)` (asks first; resolves to the deleted nodes), `restoreRows(ids?)`, `refreshCells()`, `applyTransaction({ add, addIndex, update, remove }, { flash })` → `{ added, updated, removed, notFound }` (server data, not tracked; see [Transactions](#transactions)), `applyRemoteChanges([{ rowId, colId, value }], { flash })` → `{ updated, conflicts, skipped }`, `setPresence(users)`, `getPresence()` (see [Collaboration](#collaboration)).

**Change tracking:** `getChanges()` → `{ added, changed, deleted }`, `getSaveData()` → rows with `_status` I/U/D, `hasChanges()`, `commitChanges()`, `revertChanges()`.

**Forms, validation and saving:** `openRowForm(rowId?, { title, initial, focus, layout })`, `validateRow(row)` → `{ colId: message }`, `validate({ onlyChanged, focus })`, `validateAsync({ onlyChanged, focus })` → `Promise<ValidationError[]>`, `isValidating`, `save(handler?, { validate })` → `SaveResult`, `isSaving`. See [Saving changes](#saving-changes).

**Extending:** `use(plugin)`, `registerEditor(name, factory)`, `registerRenderer(name, fn)`, `registerAggregate(name, fn)`, `registerFunction(name, fn)`, `evaluateFormula(formula, row)` (see [Formulas](#formulas)), `registerPreset(name, columnDef)`, `addHook('cell' | 'header', fn)` (returns a remover), `registerShortcut(keys, handler, { inEditors })` (returns a remover; see [Keyboard](#keyboard)), `elements` (`root`, `scroller`, `header`, `body`, `footer`). See [Extending](#extending).

**Editing:** `startEditing(row?, col?)`, `stopEditing(cancel?)`, `isEditing`, `startRowEdit(id, colId?)`, `stopRowEdit(cancel?)` (false when the row is invalid and stays open), `isRowEditing` (see [Full-row editing](#full-row-editing)), `undo()`, `redo()`, `canUndo`, `canRedo`, `clearRange()`, `fillDown()`, `fillRight()` (Excel's Fill Down / Right of the selected range; see [Cell addresses](#cell-addresses)), `fillSeries(direction?)` (the fill handle's series over the selected range: its leading rows that hold values continue into the rest; `'right'` from its leading columns; false when there is nothing to fill), `pasteText(tsv, html?)` (with the clipboard's HTML, the formats too; see [Clipboard](#clipboard)), `getSelectionText()`, `getSelectionHtml()` (the HTML table a copy puts beside the text), `copySelection(cut?)` (copies the selected range to the system clipboard, as Ctrl+C; for a cell context menu), `pasteFromClipboard()` (the browser may ask the user first; when it refuses, or on plain http, the grid pastes its own last copy).

**Hidden rows:** `hideRows(ids)`, `showRows(ids?)` (all without ids), `getHiddenRows()`, `isRowHidden(id)`. See [Data types and hidden rows](#data-types-and-hidden-rows).

**Rows:** `addRowDropTarget(gridOrElement, { copy, onDrop })` (returns a remover), `setPinnedRows({ top, bottom })`, `getPinnedRows()`, `moveRows(ids, targetId, position)` (`before`, `after` or `inside`; undoable), `moveFocusedRows('up' | 'down')` (the focused row, with the selected rows or the range's rows it is in, one place among its siblings; see [Moving rows](#moving-rows)), `setRowHeight(id, px | null)`, `resetRowHeights()`, `setDetailOpen(id, open?)`, `isDetailOpen(id)`, `setAllDetailsOpen(open)`, `getDetailElement(id)`.

**Side panel:** `openSidePanel(name?)`, `closeSidePanel()`, `getOpenSidePanel()`.

**Columns:** `setColumns(defs)`, `getColumns()`, `getColumnType(id)` (the `type`, else the inferred one, else `text`), `setColumnVisible(id, bool)`, `setColumnPinned(id, side)`, `setColumnWidth(id, px)`, `moveColumn(id, index)`, `autoSizeColumns(ids?)`, `setAlignedGrids(grids)`, `getAlignedGrids()`, `setColumnGroupOpened(groupId, open)`, `isColumnGroupOpened(groupId)` (see [Aligned grids](#aligned-grids)).

**Toolbar and density:** `setDensity(density)`, `getDensity()` (see [Toolbar](#toolbar)).

**Responsive columns and list view:** `getResponsiveHidden()` (see [Responsive columns](#responsive-columns)), `isListView()` (see [List view](#list-view)).

**Sort and filter:** `setSortModel([{ colId, dir }])`, `getSortModel()`, `setFilterModel({ colId: { op, value } })`, `getFilterModel()`, `setColumnFilter(id, cond | null)`, `setQuickFilter(text)`, `openFilterMenu(colId, at?)`, `closeFilterMenu()`, `setAdvancedFilter(model | null)`, `getAdvancedFilter()`, `openFilterBuilder()`, `closeFilterBuilder()` (see [Filter builder](#filter-builder)).

Filter operators: `contains`, `notContains`, `equals`, `notEquals`, `startsWith`, `endsWith`, `gt`, `gte`, `lt`, `lte`, `between` (`value`, `value2`), `in` (`values`), `blank`, `notBlank`, and `and` / `or` (`conditions`, nested conditions). Example: `{ op: 'and', conditions: [{ op: 'gt', value: 10 }, { op: 'lt', value: 50 }] }`.

Filter row syntax: numbers and dates take `>10`, `<=5`, `!=3`, `=7` and `10..20` (inclusive); text takes `abc` (contains), `=exact`, `!not`, `^start` and `end$`. Join terms with `&` (and) and `|` (or); `&` binds first, so `<0 | >10 & <50` means "below 0, or between 10 and 50". In text columns put a space on each side (`^a | ^b`), so `R&D` is still searched as typed. The filter applies to data rows; with group by, groups show the rows that pass and their aggregates are computed from those rows; to filter groups by their totals, see [Filtering groups](#filtering-groups).

**Queries:** `ask(question)` → `Promise<AskResult>`, `applyQuery(query)` → errors, `getQuery()`. See [Natural-language queries](#natural-language-queries).

**AI hooks:** `refillAiColumn(colId, rowIds?)`, `fillAiColumn(colId)` → `Promise<void>`, `cancelAiFill(colId)` → `boolean`, `setAiPrompt(colId, prompt)`, `smartPaste({ text?, into? })` → `Promise<SmartPasteResult>`, `getAgentTools({ edits?, prefix?, maxRows? })` → tool definitions, `runAgentTool(name, input, options?)` → `Promise<AgentToolResult>`; `agentToolsAs(tools, shape)` is exported. See [AI hooks](#ai-hooks).

**Pivot:** `setPivot(config | null)`, `getPivot()`, `computePivot(config)`. See [Pivot](#pivot).

**Charts:** `openChart({ type, range, container, title, series, types, format, crossFilter, tools })` → handle (`setType`, `setRange`, `setSeries`, `setFormat`, `getFormat`, `getData`, `toSvg`, `toPng`, `toCanvas`, `close`), `getChartData(range?)`, `openPivotChart({ pivot?, type, … })` → handle. Charts go into Excel and PDF exports with `charts`. See [Range charts](#range-charts). Without a grid: `createChart(element, { data, category, series, type, … })`, see [Charts without a grid](#charts-without-a-grid).

**Cell addresses:** `getCellAddress(rowId, colId)` → `B12`, `getCellAt(address)` → `{ rowId, colId }`, `goToCell(address)`. See [Spreadsheet mode](#spreadsheet-mode).

**Notes:** `setNote(rowId, colId, text | null)`, `getNote(rowId, colId)`, `getNotes()`, `openNoteEditor(rowId?, colId?)`. See [Cell notes](#cell-notes).

**Cell formats:** `setCellFormat(cells | range, format | null)`, `getCellFormat(rowId, colId)`, `getCellFormats()`. See [Cell formats](#cell-formats).

**Protection:** `protectSheet(protection?)`, `unprotectSheet(password?)` → `boolean`, `isSheetProtected()`, `getSheetProtection()`. See [Sheet protection](#sheet-protection).

**Groups and tree:** `flashCells({ rows?, columns? })`, `setGroupBy(ids)`, `getGroupBy()`, `toggleNode(node, expanded?)`, `expandAll()`, `collapseAll()`.

**Selection:** `getRangeSummary(range?)` → `{ cells, count, numbers, sum, avg, min, max }`, `getSelectedRows()`, `getSelectedNodes()`, `selectRows(ids, selected?)`, `selectAll()`, `deselectAll()`, `getFocusedCell()`, `setFocusedCell(row, col)`, `getSelectedRange()`, `setSelectedRange(range)`.

**Export:** `getCsv(opts)`, `exportCsv(opts)`, `getExcelBytes(opts)`, `getExcelBytesAsync(opts)`, `exportExcel(opts)`, `getExcelSheet(opts)`, `getExcelSheetAsync(opts)`. The options are `fileName`, `sheetName`, `onlySelected`, `formatted`, `includeGroupRows`, `includeHiddenRows`, `columns`, `separator`, and for Excel `includeNotes`, `includeCellFormats`, `includeCellStyles`, `includeDropdowns`, `freezePinnedColumns`, `includeImages`, `loadImage`, `formulas` and `conditionalFormats`. Several grids in one file: `exportWorkbook` (see [Excel export](#excel-export)).

**Print:** `print({ title, orientation, fontSize, onlySelected, columns, includeGroupRows })` prints every page of rows with the header repeated on each printed page; `getPrintHtml(opts)` returns that page. See [Printing](#printing).

**PDF:** `getPdfBytes(opts)` → `Uint8Array`, `exportPdf(opts)` (downloads `export.pdf`). The print options plus `fileName`, `pageSize`, `margin` and `fonts`. See [PDF export](#pdf-export).

**Word:** `getWordBytes(opts)` → `Uint8Array`, `exportWord(opts)` (downloads `export.docx`). The print options plus `fileName`, `pageSize`, `margin`, `fontFamily` and `pageNumbers`. See [Word export](#word-export).

**Import:** `importFile(file, opts)`, `importRows(table, opts)`, `openImportDialog(opts)`. See [Importing files](#importing-files).

**Find and replace:** `openFind(query?, { replace })`, `closeFind()`, `find(query, { matchCase, wholeCell })` → `{ rowId, colId }[]`, `findNext(1 | -1)`, `replace(text, { all })` → cells changed. See [Find and replace](#find-and-replace).

**Data source:** `refreshServerRows({ purge?, route?, parentId? })` loads the rows again, keeping the scroll position; `applyServerTransaction(tx, { flash })` adds, updates and removes loaded rows without a reload. See [Server-side data](#server-side-data) and [Cache, refresh and server transactions](#cache-refresh-and-server-transactions). `refreshChildren(id)` loads one row's children again (lazy tree children, or an open tree or group row of a data source). See [Lazy tree children](#lazy-tree-children).

**Pages:** `setPage(page)` (from 0), `getPage()`, `getPageCount()`, `setPageSize(n)`, `getPageSize()`. See [Pagination](#pagination).

**State:** `getState(parts?)`, `setState(state)`. See [Saving the state](#saving-the-state).

**Other:** `setOptions(partial)`, `getOptions()`, `setLoading(on | text)`, `isLoading` (see [Loading overlay](#loading-overlay)), `scrollToRow(i)`, `ensureVisible(row, col)`, `focus()`, `refresh()`, `destroy()`, `on(event, fn)` (returns an unsubscribe function), `off(event, fn)`.

## Events

Subscribe with `grid.on(name, handler)`, which returns a function that unsubscribes; `grid.off(name, handler)` also works. React: `onCellValueChanged`, `onBeforeEdit`, and so on, or the `useGridEvent(grid, name, fn)` hook. Vue: `@cell-value-changed`, `@before-edit`, and so on. The full list is exported as `GRID_EVENTS`.

Every payload has:

- `type`: the event name.
- `origin`: `'api'` when the event comes from a call to the grid's methods (`setSortModel`, `setValue`, `undo`, ...), `'user'` when it comes from the user (click, key, drag, paste). Work that continues after an `await` (inside `save()`, for example) counts as `'user'`.
- `api`: the grid.

### Cancelable events

The `before…` events run before the grid does something. Call `e.cancel()` to stop it, or change the fields marked editable to make the grid do something else:

| Event                   | Payload                                                    | Editable                                               |
| ----------------------- | ---------------------------------------------------------- | ------------------------------------------------------ |
| `beforeCellValueChange` | `changes: { node, colId, oldValue, newValue }[]`, `source` | `newValue` of each change; remove entries to skip them |
| `beforeEdit`            | cell params (`value`, `row`, `node`, `column`, `rowIndex`) |                                                        |
| `beforePaste`           | `range`, `data: string[][]`, `formats`                     | `data`, `formats` (null: values only)                  |
| `beforeFill`            | `source`, `target` (ranges), `invert` (Ctrl held)          | `invert`                                               |
| `beforeRowsAdd`         | `rows`                                                     | `rows`                                                 |
| `beforeRowsDelete`      | `nodes`                                                    |                                                        |
| `beforeRowMove`         | `nodes`, `target`, `position`                              |                                                        |
| `beforeImport`          | `rows`, `mode`                                             | `rows`                                                 |
| `beforeSave`            | `payload` (after validation)                               |                                                        |
| `beforeSort`            | `sort`                                                     | `sort`                                                 |
| `beforeFilter`          | `filter`, `quickFilter`, `advancedFilter`                  | `filter`, `quickFilter`, `advancedFilter`              |
| `beforeColumnMove`      | `colId`, `toIndex`                                         |                                                        |
| `beforeLinkOpen`        | `url`, `rowId`, `colId`                                    |                                                        |

```ts
// read-only once shipped, upper-case codes, no negative quantities
grid.on('beforeEdit', (e) => e.row.status === 'shipped' && e.cancel());
grid.on('beforeCellValueChange', (e) => {
  for (const c of e.changes) if (c.colId === 'code') c.newValue = String(c.newValue).toUpperCase();
  e.changes = e.changes.filter((c) => !(c.colId === 'qty' && (c.newValue as number) < 0));
});
grid.on('beforeRowsDelete', (e) => {
  if (!confirm(`Delete ${e.nodes.length} rows?`)) e.cancel();
});
```

`beforeCellValueChange` covers every write: typing, paste, fill, Delete, the row form and `setValue` (`source` says which: `edit`, `paste`, `fill`, `clear`, `form`, `api`). Undo and redo do not ask. A cancelled `save()` resolves with `reason: 'cancelled'`.

### All events

| Group                   | Events                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lifecycle               | `ready`, `destroy`, `stateChanged` (300 ms after the last change to what `getState` returns)                                                                                                                                                                                                                                                                                                                                                                            |
| Cells                   | `cellClick`, `cellDoubleClick`, `cellContextMenu`, `cellKeyDown`                                                                                                                                                                                                                                                                                                                                                                                                        |
| Header                  | `headerClick`, `headerDoubleClick`, `headerContextMenu`, `headerGroupClick`, `headerGroupContextMenu` (`group`, `columns`), `menuItemClick`                                                                                                                                                                                                                                                                                                                             |
| Values                  | `beforeCellValueChange`, `cellValueChanged` (one per cell), `cellValuesChanged` (one per operation: `changes`, `source`)                                                                                                                                                                                                                                                                                                                                                |
| Editing                 | `beforeEdit`, `editStart`, `editStop` (`cancelled`), `rowEditStart` (`node`), `rowEditStop` (`node`, `cancelled`), `validationError` (`rejected`: the value was not written)                                                                                                                                                                                                                                                                                            |
| Clipboard and fill      | `copy` (`range`, `text`, `cut`), `beforePaste`, `paste` (`range`, `changes`), `beforeFill`, `fill` (`source`, `target`, `changes`)                                                                                                                                                                                                                                                                                                                                      |
| Rows                    | `beforeRowsAdd`, `rowsAdded`, `beforeRowsDelete`, `rowsDeleted`, `rowsRestored`, `beforeRowMove`, `rowsMoved` (`nodes`, `target`, `position`), `rowDetailToggled` (`node`, `open`), `beforeImport`, `imported`, `rowDataChanged`, `changesCommitted`, `changesReverted`, `historyChanged`, `rowsRemoved` (`nodes`), `cellConflict` (`node`, `colId`, `localValue`, `serverValue`), `transactionApplied` (`added`, `updated`, `removed`), `hiddenRowsChanged` (`rowIds`) |
| Tree                    | `childrenLoaded` (`node`, `children`), `childrenLoadError` (`node`, `error`); `rowsLoaded` / `rowsLoadError` carry `parentId` for a tree level                                                                                                                                                                                                                                                                                                                          |
| Saving and the row form | `beforeSave`, `saveStart`, `saveEnd`, `beforeRowForm` (cancelable; `node`, null when adding; `colId`), `rowFormOpen` (`node`, null when adding), `rowFormSaved` (`node`, `row`, `isNew`), `rowFormClose` (`node`, `row`: null when cancelled)                                                                                                                                                                                                                           |
| Selection               | `selectionChanged`, `rangeChanged`, `focusChanged` (both only when they really change)                                                                                                                                                                                                                                                                                                                                                                                  |
| View                    | `beforeSort`, `sortChanged`, `beforeFilter`, `filterChanged`, `groupByChanged`, `rowToggled`, `allRowsToggled` (`expandAll` / `collapseAll`), `pageChanged` (`page`, `pageSize`, `pageCount`, `rowCount`), `rowsLoaded` (`startRow`, `endRow`, `rowCount`, `groupKeys`), `rowsLoadError` (`startRow`, `endRow`, `groupKeys`, `error`), `scroll` (`top`, `left`), `viewportChanged` (`firstRow`, `lastRow`, `rowCount`)                                                  |
| Columns                 | `columnsChanged`, `beforeColumnMove`, `columnResized`, `columnMoved`, `columnPinned`, `columnVisible`, `columnGroupOpened`, `columnInserted`, `columnRemoved`, `mergedCellsChanged`, `freezeChanged`                                                                                                                                                                                                                                                                    |
| Notes and formats       | `noteChanged` (`rowId`, `colId`, `oldText`, `text`, `source`), `cellFormatChanged` (`changes: { rowId, colId, oldFormat, format }[]`, `source`), `protectionChanged`, `protectionBlocked`                                                                                                                                                                                                                                                                               |
| Links                   | `beforeLinkOpen` (`url`, `rowId`, `colId`; cancelable)                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Layout                  | `densityChanged` (`density`), `responsiveColumnsChanged` (`hidden`), `listViewChanged` (`active`)                                                                                                                                                                                                                                                                                                                                                                       |
| Queries                 | `queryAnswered` (`question`, `query`, `applied`, `errors`)                                                                                                                                                                                                                                                                                                                                                                                                              |
| AI                      | `aiColumnFilled` (`colId`, `rowIds`, `errors: { rowId, error }[]`), `smartPasted` (`rows`, `rowIds`, `skipped`, `errors`)                                                                                                                                                                                                                                                                                                                                               |

Notes:

- Header events: `headerClick` fires for a click, not a drag; sorting follows unless `beforeSort` cancels. `headerGroupClick` and `headerGroupContextMenu` fire on group headers (columns with `children`), with the group definition and its shown leaf columns. A click on a group header (or Enter on one that does not collapse) sorts by the first of its shown columns that can sort, Shift or Ctrl adding to the sort; `event.preventDefault()` in `headerGroupClick`, or `sortable: false` on the group, keeps it from sorting. The group header menu has the same Sort ascending, Sort descending and Clear sort items, for that column. Sort, resize, move, pin and hide also report through `sortChanged` and the `column…` events.
- `cellKeyDown` runs before the grid handles the key: `e.event.preventDefault()` keeps the grid from handling it, so you can take over a shortcut.
- Listen to `cellValuesChanged` rather than `cellValueChanged` to save or recalculate once per paste or fill, not once per cell.
- `viewportChanged` fires when the rows in view change, from scrolling, resizing or new data. Use it to load data lazily.
- Handlers run synchronously. An error in one is logged and does not stop the others.

## Filter popup

Each header has a filter button (shown on hover, and always while the column is filtered). It opens a popup like Excel's:

- sort ascending / descending;
- up to two conditions joined by **And** / **Or** (contains, equals, starts with, greater than, between, blank, …, depending on the column type);
- a searchable list of the column's values with their counts and **(Blanks)**. The list is built from the rows the other filters keep, and **(Select all)** acts on the values the search shows;
- **OK** (or Enter) applies, **Clear** removes the column's filter, **Cancel** (or Esc) closes.

The header menu has the same popup under **Filter…**. Ticking values gives an `in` filter; with conditions as well, the result is `{ op: 'and', conditions: [condition, { op: 'in', values }] }`, so `getFilterModel()` / `setFilterModel()` save and restore it, and the popup reads it back when it opens again. The filter row and the popup edit the same filter.

Turn it off with `filterMenu: false` on the grid or a column. Open it from code with `openFilterMenu(colId, at?)`, where `at` is a `{ x, y }` point or an element to place it under. Texts are in `localeText` (`filterSelectAll`, `filterBlanks`, `opContains`, …).

### Combined filters

`filter: 'multi'` gives a column several filters in one popup, each under its own heading, joined by **and**. `filterParts` says which and in what order: `'text'`, `'number'` and `'date'` are up to two conditions that test the cell as that kind, `'values'` is the list of values to tick. Without it a column gets its type's conditions, then the values (`select` and `boolean` columns: the values only).

```ts
columns: [
  { field: 'customer', filter: 'multi' }, // text conditions + values
  // search order numbers as text ("starts with 12") and as numbers (> 1000), or tick them
  { field: 'code', type: 'number', filter: 'multi', filterParts: ['text', 'number', 'values'] },
];

grid.setColumnFilter('code', {
  op: 'multi',
  filters: [{ op: 'startsWith', value: '12' }, null, { op: 'in', values: [120, 125] }],
});
```

- The model is `{ op: 'multi', filters }`: one entry per part, in the order of `filterParts`, `null` for a part that does not filter. A popup with nothing set in any part clears the filter. A `'text'` part on a number or date column matches the shown (formatted) text.
- The value list shows the values left by the other columns' filters **and** the column's own condition parts, as they were applied when the popup opened.
- The filter row edits the first condition part (or the values, when there is none) and keeps the others.
- A plain filter set by code on such a column (`{ op: 'in', … }`, a condition) shows in the values part or the first condition part.
- It is saved in the state like any column filter, works in an advanced filter condition, and a `dataSource` gets it as it is in `filter`: test each non-null part with the kind of its `filterParts` entry.
- Headings are `filterPartText`, `filterPartNumber`, `filterPartDate` and `filterPartValues` in `localeText`; each part is a `role="group"` labelled by its heading, class `gn-fm-part gn-fm-part-<kind>`.

### Date tree

`filterTree: true` on a date column (or on the grid, for every date column) lists the column's values in the popup as years → months → days, as Excel does, instead of one long list of dates:

```ts
filterTree: true, // every date column
columns: [{ field: 'shipped', type: 'date' }, { field: 'created', type: 'date', filterTree: false }],
```

- Years and months have tri-state check marks: ticked, unticked, or mixed when some of their days are ticked. Ticking a year or a month ticks every day in it. Counts are the rows below each entry.
- Months are named by `Intl.DateTimeFormat` in the grid's `locale` ("März" in `de-DE`), years and days too ("2024年", "5日" in `ja-JP`). Values on the same day at different times are one day. Blanks and values that are not dates follow the years as entries of their own.
- Years start closed (a single year starts open). The search box keeps the years, months and days that match and the branches leading to them, opened: type a year ("2024"), a month name ("march" finds March of every year) or a date as the column shows it. (Select all) and the check marks then act on the days shown, and the counts are of those days.
- The filter is still `{ op: 'in', values }` with the ticked values, so `getFilterModel()`, the saved state, a `dataSource`'s request and the filter builder do not change. With a `dataSource` the tree is built from `filterValues`; in a combined filter (`filter: 'multi'`) it is the values part.
- Keyboard, as a WAI-ARIA tree: the tree (`role="tree"`, named like the list) is one Tab stop; ↑ / ↓ move, → opens a year or month and then goes into it, ← closes it or goes to its parent (mirrored right to left), Home / End go to the first and last entry, Space ticks. Each entry is a `treeitem` with `aria-level`, `aria-setsize`, `aria-posinset`, `aria-expanded` and `aria-checked` (`mixed` for a partly ticked one); the check box in it is drawn only.
- Off by default: a date column keeps the flat list. Restyle with `.gn-fm-tree`, `.gn-fm-tree-item`, `.gn-fm-twisty` (the indent is `--gn-fm-level` × 16 px).

## Filter builder

Column filters are joined by **and**, one condition tree per column. The advanced filter is a tree across columns: conditions on any columns, joined by `and` or `or`, with nested groups. A row must pass it **and** the column filters **and** the quick filter.

```ts
// team A, or (qty > 3 and name starts with "c")
grid.setAdvancedFilter({
  op: 'or',
  conditions: [
    { colId: 'team', op: 'equals', value: 'A' },
    {
      op: 'and',
      conditions: [
        { colId: 'qty', op: 'gt', value: 3 },
        { colId: 'name', op: 'startsWith', value: 'c' },
      ],
    },
  ],
});
grid.getAdvancedFilter(); // a copy, or null
grid.setAdvancedFilter(null); // clears it
```

- `AdvancedFilter = { op: 'and' | 'or', conditions: Array<AdvancedFilter | AdvancedFilterCondition> }`. An item with a `colId` is a condition (`{ colId } & FilterCondition`, so every operator of the column filters works, `in` and nested `and` / `or` included); an item without one is a group.
- Conditions are tested like column filters: text ignores case and reads the shown text (the option label of `select` columns), numbers and dates compare as values.
- Conditions on columns the grid does not have are ignored; groups left empty are dropped, and a filter with nothing left is `null`.
- It always tests rows, also with `groupAggFiltering` (which applies to column filters only). With `groupBy` the groups show the rows that pass; with tree data the branches with a matching row stay visible.
- Setting it goes through `beforeFilter` (cancel it, or change `e.advancedFilter`) and then `filterChanged`. Both carry `advancedFilter` on every filter change, also when only a column filter or the quick filter changed.
- It is a state part (`advancedFilter`, see [Saving the state](#saving-the-state)), and a `dataSource` gets it as `advancedFilter` in its request (see [Server-side data](#server-side-data)).
- Pivot mode clears it, as it does the column filters, because its conditions name the source columns; turning pivot off brings it back.

`openFilterBuilder()` opens a dialog to edit it. Each condition has a column, an operator (the same list as the [filter popup](#filter-popup) for the column's type) and one or two values; **+ Add condition** and **+ Add group** add items, **×** removes one, and the select at the top of each group switches between **Match all (and)** and **Match any (or)**. **OK** (or Enter in a value) applies, **Clear** removes the advanced filter, **Cancel** or Esc closes without changes. Conditions without a value are left out. A condition the dialog has no row for (an `in` list, nested `and` / `or` within one column) shows as **(custom condition)** and is kept as it is unless you change it.

The dialog is modal: focus moves into it, Tab stays inside, and focus goes back to where it was when it closes. Every control has a label. With `filterBuilder: true`, the header menu gets a **Filter builder…** item (id `filterBuilder`, checked while a filter is set) and the side panel's filters panel an entry with the same name; the panel also lists the advanced filter whenever one is set, with a button to clear it, and **Clear all** clears it too. The status bar's row count (`3 of 5 rows`) includes it.

Texts are in `localeText`: `filterBuilderTitle`, `menuFilterBuilder`, `filterBuilderAll`, `filterBuilderAny`, `filterBuilderJoin`, `filterBuilderGroup`, `filterBuilderColumn`, `filterBuilderOperator`, `filterBuilderValueTo`, `filterBuilderCustom`, `filterBuilderAddCondition`, `filterBuilderAddGroup`, `filterBuilderRemoveCondition`, `filterBuilderRemoveGroup`, `filterBuilderEmpty`, `sideFilterBuilderOn`.

## Natural-language queries

`queryAssistant` lets users ask for a view in their own words ("paid orders in the North over
1,000, newest first"). The grid hands the question and a description of its columns to the
function; the function, usually a call to the app's own language model, answers with a
`GridQuery`; the grid checks the answer and applies it as one undo step. The grid ships no
provider, no key and makes no network call: that is the app's choice.

```ts
const grid = createGrid(el, {
  columns,
  rowData,
  statusBar: true,
  async queryAssistant(question, { columns, current, today, signal }) {
    const res = await fetch('/api/grid-query', {
      method: 'POST',
      body: JSON.stringify({ question, columns, current, today }),
      signal, // aborted when a newer question is asked
    });
    return res.json(); // { sort?, filter?, advancedFilter?, quickFilter?, groupBy?, pivot?, message? }
  },
});

const result = await grid.ask('group by region, largest amount first');
// { question, query, applied: true, errors: [] }
```

| `GridQuery` part | Shape                                          | Meaning                                       |
| ---------------- | ---------------------------------------------- | --------------------------------------------- |
| `sort`           | `[{ colId, dir }]`                             | The sort, as `setSortModel` takes it.         |
| `filter`         | `{ [colId]: { op, value, value2?, values? } }` | Column filters; replaces all of them.         |
| `advancedFilter` | `{ op: 'and' \| 'or', conditions }`            | The cross-column filter (see Filter builder). |
| `quickFilter`    | `string`                                       | The quick filter text.                        |
| `groupBy`        | `colId[]`                                      | Grouping.                                     |
| `pivot`          | `{ rows, columns?, values }`                   | Pivot mode, as `setPivot` takes it.           |
| `message`        | `string`                                       | Shown next to the input once applied.         |

- A part left out stays as it is; `null` clears it. Column ids may also be given as fields.
- **Checked before anything changes.** Unknown columns, unknown operators, sorting or
  filtering a column with `sortable: false` / `filter: false`, and unknown parts reject the
  whole answer: `applied` is false and `errors` says why (`localeText.askUnknownColumn`,
  ...). A thrown error or rejected promise is reported the same way.
- On select columns `in` takes option values and the text operators compare labels; the grid
  swaps a label given to `in` for its value and a value given to `equals` for its label.
- **Undo.** The applied view is one step in the grid's undo history: `grid.undo()`, Ctrl+Z
  and the input's Undo button bring the earlier sort, filters, grouping and pivot back.
- A newer question aborts the older one (`context.signal`); its answer is dropped.
- `context` holds `columns` (`colId`, `header`, `field`, `type`, select `options`,
  `hidden`, `sortable`, `filterable`), `current` (the view now, in the answer's shape),
  `locale` and `today` (`YYYY-MM-DD`). Send no more to a model than the app allows; row data
  is not included.
- The input sits in the status bar (which shows even with `statusBar` off) and can be left out
  with `queryBar: false`. Its texts are `localeText.askLabel`, `askPlaceholder`, `askButton`,
  `askUndo`, `askWorking`, `askApplied` and `askFailed`.
- `grid.applyQuery(query)` checks and applies an answer obtained some other way, and
  `grid.getQuery()` returns the current view in the same shape.
- With a `dataSource` the answer goes to the server like any sort or filter change.

## AI hooks

Three more hooks for the app's language model, like `queryAssistant`: the grid ships no
provider, no key and makes no network call. It calls the app's function, checks what comes
back, and shows it.

### AI column

A column with `ai` gets its values from the app's `fill` function. Rows that come into view
without a value are sent in batches; the values are written to the row's `field`.

```ts
{
  field: 'sentiment',
  header: 'Sentiment',
  ai: {
    prompt: 'Is the customer happy, neutral or angry? One word.',
    dependsOn: ['comment'],
    async fill({ rows, prompt, columns, signal }) {
      const res = await fetch('/api/fill', {
        method: 'POST',
        body: JSON.stringify({ prompt, columns, rows: rows.map((r) => r.data) }),
        signal,
      });
      return res.json(); // ['happy', 'angry', …] in the order of rows, or { [rowId]: value }
    },
  },
}
```

- **What is asked.** Rows drawn with a blank value (`null`, `undefined`, `''`), in the order
  they came into view; `batchSize` rows per call (default 20), at most `concurrency` calls at
  once per column (default 2). Rows out of view are not asked until they are drawn, or until
  `grid.fillAiColumn(colId)` (fills every row; resolves when done, e.g. before an export).
- **The answer.** An array in the order of `request.rows`, or an object by row id. An `Error`
  or `{ error: 'message' }` for a row marks only that cell failed; a thrown error marks the
  whole batch. `undefined` leaves the row for the next time it is drawn.
- **Cache.** A filled row is not asked again. It is asked again when a column in `dependsOn`
  changes (default: any other column; `[]`: never), with `grid.refillAiColumn(colId,
rowIds?)` (every row when no ids are given), with `grid.setAiPrompt(colId, prompt)`, or with
  the header menu's **Fill again**. The old value stays shown until the new one comes.
- **States.** A cell on its way has `gn-cell-ai-loading` and `aria-busy`, and a skeleton bar
  labelled `localeText.aiLoading` when it has no value yet; a failed cell has
  `gn-cell-ai-error`, the text `localeText.aiError`, and the message as its tooltip and
  `aria-description`.
- **Abort.** `request.signal` aborts when the column is filled again, the rows are replaced
  (`setRowData`) or the grid is destroyed; that answer is dropped.
- The written values are data, not edits: they do not go into the undo history and do not
  mark the row changed for `save()`. `aiColumnFilled` (`colId`, `rowIds`, `errors`) fires
  after each batch; save from there if the values should be stored.
- `request.columns` describes the grid's columns as `queryAssistant` gets them, so the app can
  tell the model what a row's fields mean. Send no more to a model than the app allows.

#### Filled on the server

With a `dataSource` the grid holds only the loaded rows. `fillServer` lets the server fill and store the values instead, for the loaded rows or every row of the query; the grid shows them:

```ts
{
  field: 'sentiment',
  ai: {
    prompt: 'Is the customer happy, neutral or angry? One word.',
    async fillServer({ rowIds, refill, query, prompt, field, signal }) {
      await fetch('/api/orders/fill', {
        method: 'POST',
        body: JSON.stringify({ rowIds, refill, query, prompt, field }),
        signal,
      }); // the server runs the model and saves the values
    },
  },
}
```

- While the grid has a `dataSource`, `fillServer` is used instead of `fill` (`fill` is then optional); with `rowData` it is not used.
- **Rows drawn without a value** are sent as `rowIds` in batches, as for `fill`. **`fillAiColumn(colId)`** sends no `rowIds`: fill every row `query` matches (`sort`, `filter`, `quickFilter`, `advancedFilter`, `groupBy`, as a data source request has them) that has no value. **`refillAiColumn(colId)`**, `setAiPrompt` and **Fill again** send no `rowIds` and `refill: true`: fill every row again. `refillAiColumn(colId, ids)` and edits of a `dependsOn` column send those ids.
- **The answer.** Resolve when the values are stored; the grid then loads its rows again (`refreshServerRows({ purge: false })`, so the rows stay on screen until the new ones come). To show values at once, return them by row id (or in the order of `rowIds`), as `fill` does: when every asked row has its value nothing is loaded again. An `Error` or `{ error }` for a row marks that cell failed; a thrown error marks every waiting loaded row.
- **States** are as for `fill`: loaded rows waiting for the server show as loading (all loaded rows while the column is filled again), failed rows show `aiError`. `fillAiColumn` resolves when the server is done; `aiColumnFilled` gives the loaded rows it covered.
- A row the server was asked for and left blank is not asked again (it loads again after every fill, and would be asked forever) until the column is filled again, `refillAiColumn` names it, or the rows are replaced.
- **Progress.** A fill of every row (no `rowIds`) gets `request.report({ done, total? })`: call it as the server reports (polling a job, an event stream). The column header shows a thin bar along its bottom edge and the count (`localeText.aiFillProgress`, "120 of 1,000"; `aiFillCount`, "120 filled", without a `total`; `aiLoading` before the first report, with a bar that moves without a share). The bar is for the eye: the header cell has `aria-busy` and the count as its `aria-description`, and the start (`aiFillStarted`) and the end (`aiFillDone`, `aiFillFailed`) are announced in the polite live region. Reports after the fill ended are ignored. For a server that runs the fill as a job: `while (!(job = await poll(id, signal)).finished) report?.({ done: job.done, total: job.total });`. A callback rather than an async iterator returned by `fillServer`: the return value already carries the values by row id, and a callback works with whatever the app reads progress from without turning the hook into a generator.
- **Cancel.** `grid.cancelAiFill(colId)`, or **Stop filling** in the header menu while the column fills, aborts `request.signal` (of the whole fill and of any batch), takes the bar off and announces `aiFillCancelled`. Rows that were waiting go back to blank and are not asked again until `fillAiColumn` or a refill; `fillAiColumn`'s promise resolves. Stopping the work on the server is the app's: pass the signal to `fetch`, or call the server's cancel when it aborts. Returns false when the column was not filling. It works the same for `fill` without a data source.

### Smart paste

`smartPaste` turns free text (an e-mail, an address block, a chat message) into rows. The
grid passes the text and its columns; the function returns objects keyed by column id or
field; the grid parses text values as it parses a paste and writes them through the usual
checks.

```ts
const grid = createGrid(el, {
  columns,
  rowData,
  async smartPaste(text, { columns, into, today, signal }) {
    const res = await fetch('/api/smart-paste', {
      method: 'POST',
      body: JSON.stringify({ text, columns, today }),
      signal,
    });
    return res.json(); // [{ customer: 'Dung', city: 'DN', qty: '7' }, …]
  },
});

await grid.smartPaste(); // the clipboard
await grid.smartPaste({ text: mailBody, into: 'rows' }); // from the focused row down
```

- **Ways in.** `grid.smartPaste(options)`, Ctrl+Shift+V (key action `smartPaste`; it takes
  the text of the browser's paste event, so no clipboard permission prompt) and **Smart
  paste** in the cell menu.
- **`into`.** `'new'` (default) adds the rows (`beforeRowsAdd` and `rowsAdded` apply);
  `'rows'` writes them from the focused row down as one paste: `beforeCellValueChange`,
  read-only cells, validation and one undo step apply.
- **Result.** `{ rows, rowIds, skipped, errors }`: `skipped` lists what was left out
  (`'2.colour'`: row 2's unknown key; `'3'`: no row to write into); `errors` says why nothing
  happened (`smartPasteOff`, `smartPasteEmpty`, `smartPasteBadAnswer`, a thrown error). The
  `smartPasted` event carries the same.
- While the function runs the status bar says `localeText.smartPasteWorking`; a newer smart
  paste aborts the older one (`context.signal`).
- `context` holds `columns` (data columns with a field, not computed and not AI columns),
  `into`, `locale` and `today`.

### Agent tools

The grid's actions as tools an agent can call: definitions with JSON Schemas, in the shape
the [Model Context Protocol](https://modelcontextprotocol.io) lists tools (`name`,
`description`, `inputSchema`), and one function that runs a call. The app wires them to its
own agent loop or MCP server; the grid runs nothing by itself.

| Tool               | Does                                                                                                                 |
| ------------------ | -------------------------------------------------------------------------------------------------------------------- |
| `describe_grid`    | Columns (as `queryAssistant` gets them), rows shown and in all, the current view.                                    |
| `read_rows`        | Rows as shown (after sort and filter): `offset`, `limit` (≤ `maxRows`), `columns`, `formatted`.                      |
| `summarize_column` | Count, blanks, distinct, the 10 most common values; sum, average, min, max for numbers.                              |
| `set_view`         | Sort, filters, quick filter, grouping, pivot: a `GridQuery`, checked as `ask()` checks it; one undo step.            |
| `reset_view`       | Clears sort, filters, grouping and pivot.                                                                            |
| `update_cells`     | With `edits: true`. `changes: { rowId, colId, value }[]`; parsed, validated, read-only cells skipped; one undo step. |
| `add_rows`         | With `edits: true`. `rows`: objects keyed by column id. Returns the new ids.                                         |
| `delete_rows`      | With `edits: true`. `rowIds`.                                                                                        |

```ts
import { agentToolsAs } from 'gridnova';

const options = { edits: true, prefix: 'orders_' };
// Anthropic Messages API
const tools = agentToolsAs(grid.getAgentTools(options), 'anthropic');
// … for each tool_use block in the model's answer:
const result = await grid.runAgentTool(block.name, block.input, options);
// { content: [{ type: 'text', text }], structuredContent, isError? }

// An MCP server (tools/list and tools/call) returns them as they are
server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: grid.getAgentTools(options) }));
server.setRequestHandler(CallToolRequestSchema, (req) =>
  grid.runAgentTool(req.params.name, req.params.arguments, options),
);
```

- `agentToolsAs(tools, 'anthropic' | 'openai' | 'mcp')` maps the definitions to the
  Messages API (`input_schema`), OpenAI function tools (`{ type: 'function', function: {
parameters } }`) or MCP (as is).
- The schemas carry this grid's column ids as `enum`s; call `getAgentTools` again after the
  columns change.
- `prefix` names one grid's tools apart from another's; pass the same options to
  `runAgentTool`, which refuses another prefix.
- Results are MCP `tools/call` results: the data as JSON text plus `structuredContent`; bad
  input, an unknown column or a refused view comes back with `isError: true` and the reason,
  so the model can correct itself. Nothing throws.
- Edit tools are off unless `edits: true`, and then go through the same checks as the user's
  edits (`beforeCellValueChange`, validation, `editable`). Events carry `origin: 'api'`.
- Row data reaches the model only through `read_rows` and `summarize_column`; leave them out
  of what you pass the model if it should not see rows.

Texts: `localeText.aiLoading`, `aiError`, `menuAiRefill`, `menuAiCancel`, `aiFillStarted`,
`aiFillProgress`, `aiFillCount`, `aiFillDone`, `aiFillFailed`, `aiFillCancelled`, `menuSmartPaste`, `smartPasteOff`,
`smartPasteEmpty`, `smartPasteWorking`, `smartPasteBadAnswer`.

## Filtering groups

With `groupBy`, a normal filter tests rows: the groups show the rows that pass, and their aggregates are computed from those rows. To filter groups by their totals instead (SQL HAVING), turn on `groupAggFiltering`:

```ts
createGrid(el, {
  columns: [{ field: 'region' }, { field: 'amount', type: 'number', aggregate: 'sum' }],
  groupBy: ['region'],
  filterRow: true,
  groupAggFiltering: true, // typing ">1000 & <5000" under Amount keeps regions whose sum is in range
});
```

- Filters on columns with `aggregate` test the group's aggregate; the input shows a `Σ` placeholder. Other filters and the quick filter still test rows first.
- A group that passes keeps all its rows; one that fails is hidden with its rows. The footer totals count only what is shown.
- Nested groups are tested from the deepest level up: a parent is tested on the rows its kept children leave, so every number shown adds up.
- For rules the filter syntax cannot express, use `groupFilter`. It gets the group (`key`, `label`, `leafCount`, `leaves`, `aggregates`) and its level (0 is the outermost), and runs after the filters:

```ts
groupFilter: (group, level) => level > 0 || group.aggregates.amount > group.leafCount * 100,
```

## Server-side data

For tables too big to send to the browser, give a `dataSource` instead of `rowData`. The grid asks it for blocks of rows as they scroll into view, and sends the sort, the filters, the quick filter and the advanced filter (`advancedFilter`, only when one is set) along; the server answers with the rows and, if it knows it, the total.

```ts
createGrid(el, {
  columns,
  getRowId: (r) => r.id,
  dataSource: {
    async getRows({ startRow, endRow, sort, filter, quickFilter, signal }) {
      const res = await fetch('/api/orders', {
        method: 'POST',
        body: JSON.stringify({ startRow, endRow, sort, filter, quickFilter }),
        signal, // aborted when the sort or filter changes before the answer
      });
      const { rows, total, totals } = await res.json();
      return { rows, rowCount: total, totals }; // totals: footer values for every matching row
    },
  },
});
```

- Rows not loaded yet show as grey placeholders. Blocks of `serverBlockSize` rows (100) load two at a time, the ones on screen first; blocks scrolled past before they start are not asked for. At most `serverMaxBlocks` blocks stay in memory.
- `sort` is `[{ colId, dir }]` and `filter` is the filter model (see [Methods](#methods)): the filter row, the filter popup and `setFilterModel` all end up there. A new sort or filter reloads from the top, and answers to the old query are dropped.
- Without `rowCount`, the first block that comes back shorter than asked is the last one, and the scrollbar grows as rows load.
- Editing, undo, validation, change tracking and `save()` work on loaded rows. Changed rows keep their edits when they load again, and stay in `getChanges()` until saved. New rows go on top. After a save the rows load again from the server.
- The filter popup lists values only for columns with `filterValues` (the grid does not have every row); conditions work for every column.
- Pagination works with a data source: each page loads the blocks it needs.
- Not available with a data source: `hideDeletedRows`, and `treeData` without `isParent` (the grid shows a flat list; with `isParent` it loads the tree level by level, see [Lazy tree children](#lazy-tree-children)). Export and `getRowData()` cover the loaded rows; export on the server for the whole table.
- A failed request leaves its rows as placeholders, shows a "Could not load rows" chip and fires `rowsLoadError`. `refreshServerRows()` tries again.
- In React, keep the `dataSource` object stable (`useMemo`): a new object reloads the rows.
- For an OData, REST or GraphQL server, `gridnova/adapters` writes `getRows` and the save handler for you: see [Data adapters](#data-adapters).

### Cache, refresh and server transactions

Loaded blocks stay in a cache of `serverMaxBlocks` blocks (100). When it is full the blocks seen longest ago are dropped first and load again if they scroll back; blocks on screen are never dropped, so a small cache cannot make the grid reload what it shows.

```ts
grid.refreshServerRows(); // every level again: placeholders until the answers come
grid.refreshServerRows({ purge: false }); // keep the rows on screen, replace them as they come
grid.refreshServerRows({ route: ['North'] }); // one group level (its groupKeys), and the levels below
grid.refreshServerRows({ parentId: 'folder-7' }); // one tree level

// the server says what changed (a WebSocket message, say): no reload
grid.applyServerTransaction(
  { route: ['North'], add: [newOrder], addIndex: 0, update: [{ id: 12, qty: 4 }], remove: [31] },
  { flash: true },
);
// → { status: 'applied' | 'notLoaded', added, updated, removed, notFound }
```

- Every refresh keeps the scroll position and the open groups and tree rows. `purge` (the default, as before) clears the loaded rows; `purge: false` marks them stale: they stay on screen and the blocks in view load again, the others when they scroll into view. Answers to requests made before the refresh are dropped. `route` or `parentId` reloads that level only and returns `false` when it has not loaded.
- `applyServerTransaction` changes the loaded blocks of one level, the top one unless `route` (group keys) or `parentId` (tree) names another: `remove` takes rows out and the rows after them move up; `add` puts rows at `addIndex` (default: the end) and the rows after them move down; the row count follows. Where a block can no longer be filled from the next loaded one, it is marked stale and loads again when it shows, so tell the server first.
- `update` works as in [Transactions](#transactions), on any loaded row: the user's unsaved values win and conflicts are marked. An `add` whose id the level has is an update.
- Rows of a group level are groups: `add` and `remove` apply to data levels only. A level that has not loaded (a group never opened) gives `status: 'notLoaded'` and nothing changes; its rows come from the server when it opens.
- Nothing becomes a change or an undo step; `transactionApplied` fires with `added`, `updated` and `removed`, and `rowsRemoved` for removed rows. `{ flash: true }` flashes the updated cells and the added rows.

### Grouping on the server

With `groupBy`, the server groups. Each request says which level it wants: `groupBy` lists the grouped column ids and `groupKeys` the keys of the open groups above. While `groupKeys` is shorter than `groupBy`, answer with one row per group, like `GROUP BY`: the group column's value, and the totals of the aggregate columns under their column ids. At the last level answer with the data rows of that group.

```ts
// groupBy: ['region', 'product']
// { groupKeys: [] }                → [{ region: 'North', qty: 120, count: 40 }, …]
// { groupKeys: ['North'] }         → [{ product: 'Pens', qty: 30, count: 12 }, …]
// { groupKeys: ['North', 'Pens'] } → the 12 order rows
createGrid(el, {
  columns,
  dataSource,
  groupBy: ['region', 'product'],
  getChildCount: (group) => group.count, // shown next to the label, sizes the list before it loads
});
```

- Group rows load in blocks like data rows, and opening a group loads its rows the same way: only what is on screen. `rowCount` at a group level is the number of groups.
- Sort and filters are sent with every level; sort the groups by their column when `sort` names it. Open groups stay open across a new sort or filter (their rows load again), and `expandAll()`, `collapseAll()`, `toggleNode()` and the saved `expanded` state work as usual. Group row ids are `__sgroup:` followed by the JSON array of keys, e.g. `__sgroup:["North","Pens"]`.
- Group rows are not selectable as a whole (the grid does not have their rows), and their totals come from the server; edits do not change them until the rows load again.

## Data adapters

`gridnova/adapters` makes the `dataSource` and the save handler from a URL, for an OData v4 service, a REST API or a GraphQL endpoint. It is its own entry point: an app that does not import it loads none of it.

```ts
import { odataSource, restSource, graphqlSource } from 'gridnova/adapters';

const orders = odataSource<Order>({ url: '/odata/Orders', columns, key: 'Id' });
createGrid(el, {
  columns,
  getRowId: (r) => r.Id,
  dataSource: orders, // getRows
  onSave: orders.save, // or grid.save(orders.save)
  editable: true,
});
```

Each source sends what the grid asks for: sort, the column filters (every kind: text, number, date, value lists, combined filters), the filter builder's tree, the quick filter, paging and counts, group rows (with `groupBy`) and tree levels (with `parentField`). Its `getFilterValues(colId)` lists a column's distinct values, for the column's `filterValues`.

Options every adapter takes:

| Option              | What                                                                                                                                                                         |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `columns`           | The grid's columns: their `field`, `type`, `filterParts` and `aggregate` say how to write each condition and which totals group rows carry.                                  |
| `fields`            | Per column id: `name` on the server (rows are read from it and saved to it), `type` (`string`, `number`, `boolean`, `date`, `datetime`, `guid`), `filterParts`, `aggregate`. |
| `fetch`, `headers`  | The `fetch` to use (default the global one); headers for every request, or an async function giving them (a token).                                                          |
| `retry`             | Reads tried again after a network error, a 5xx or a 429: a count, or `{ count, delay }` (delay doubling from 300 ms). Default 0. Saves are never tried again.                |
| `quickFilterFields` | Columns the quick filter searches (contains, ignoring case). Without it the quick filter goes as `$search` (OData) or `search` (REST, GraphQL).                              |
| `parentField`       | Tree data: the field holding a row's parent id; a level's request filters on it.                                                                                             |
| `key`               | The key field(s) for saves. Default `'id'`.                                                                                                                                  |
| `getRowId`          | The grid's `getRowId`, so a save's errors land on the right rows. Default: the key's value.                                                                                  |
| `keyFromServer`     | Inserts are sent without the key; the server's answer gives it.                                                                                                              |
| `readOnlyFields`    | Column ids never sent in a save.                                                                                                                                             |
| `localeText`        | The grid's `localeText`, for the save errors the adapter writes itself (`saveRequestFailed`, `saveNetworkFailed`, `saveNotApplied`).                                         |

The grid's `signal` goes with every read, so a request the grid no longer needs (a new sort, a refresh) is aborted, also while it waits to be tried again.

### How filters are sent

Conditions are translated with the grid's own meaning, so the server keeps the rows the grid would keep in memory:

- Text conditions ignore case. On a column that is not text (a `'text'` part of a combined filter on a number column), they test the value as text.
- Number and date conditions compare values; `equals` a day on a date column is that local day, from its midnight to the next (`ge` and `lt`); `notEquals` keeps blank cells too. A condition whose value is not a number or a date matches nothing.
- A value list (`in`) with **(Blanks)** ticked keeps the blank cells too. `blank` on text is null or empty.
- A combined filter tests each part with its kind (`filterParts`). The filter builder's tree keeps its groups.
- Select columns test their values, not their labels.

REST and GraphQL get all of it as one tree, `FilterNode`: `{ and: [...] }`, `{ or: [...] }`, or a test `{ field, op, value?, values?, type, ignoreCase?, asText? }` with `op` one of `eq ne gt ge lt le contains notContains startsWith endsWith in blank notBlank` (server names; dates as ISO text, a `date` field's day as `YYYY-MM-DD`). `{ and: [] }` keeps every row, `{ or: [] }` none. `requestFilter(params, fields)` builds it, for a server of your own.

### OData v4

`odataSource({ url })` takes the entity set's URL.

```ts
const orders = odataSource<Order>({
  url: 'https://example.com/odata/Orders',
  columns,
  fields: { shipped: { type: 'date' }, customer: { name: 'Customer/Name' } }, // Edm.Date; a path
  key: 'Id',
  totals: true, // footer totals: $apply=aggregate(…)
  batch: true, // saves in one $batch
});
```

- Reads send `$filter`, `$orderby`, `$skip`, `$top`, `$count=true` (`count: false` to leave it out), and `$search` for the quick filter without `quickFilterFields`; `select`, `expand` and `query` add `$select`, `$expand` and other options. Text uses `contains`, `startswith`, `endswith` and `tolower`; `in` lists are `eq … or eq …` (`useIn: true` writes OData 4.01's `in (…)`).
- Values are literals of their field's type: text quoted with `'` doubled, numbers checked finite, `date` as `2026-03-05`, `datetime` as ISO 8601 in UTC, `guid` checked and unquoted, booleans. A value that is not of its type throws, and property names must be OData identifiers (a dotted `field` becomes a path), so nothing a user types reaches the URL unchecked. The whole query is URL-encoded.
- A group level asks `$apply=filter(…)/groupby((region),aggregate(qty with sum as qty,$count as __count))`: the filter includes the open groups' keys; the totals are the aggregate columns' (`sum`, `avg` as `average`, `min`, `max`, `count` as `$count`), under their column ids; the group's row count is in `countField` (default `__count`), so pass `getChildCount: (g) => g.__count`. Groups sort by their column or their totals only.
- Rows are read from `value`, the count from `@odata.count`. Annotations are dropped except `@odata.etag`, which saves send back as `If-Match`.
- Pivot requests are refused (use `serverPivot` on your server), and tree levels need `parentField`.

### REST

`restSource({ url })` sends a GET with query parameters, or with `method: 'POST'` a JSON body (for long filters):

```
GET /api/orders?offset=100&limit=50&sort=-qty,customer&filter={"field":"qty","op":"gt","type":"number","value":3}&search=acme
GET /api/orders?offset=0&limit=50&filter={…"region"…"North"}&groupBy=product&aggregates=qty:sum   (a group level)
```

- `paging: 'page'` sends `page` (from 1) and `pageSize` instead. `params` renames a parameter or leaves it out (`{ offset: 'skip', filter: false }`); `query(query, parts, params)` changes the parameters before they go (to write the tree in your API's syntax); `request(parts, params)` builds the whole request.
- The answer is an array of rows, or an object with `rows`, `items`, `data`, `value` or `results`, a count in `total`, `totalCount`, `count` or `rowCount` (else the `X-Total-Count` header), and `totals`. `parse(body, response, params)` reads any other shape.
- `getFilterValues` asks `url?distinct=<field>` (an array, or `{ values }`); `valuesUrl` changes it.

### GraphQL

`graphqlSource({ url, query })` posts the app's query with the request as variables: `offset`, `limit`, `sort` (`[{ field, dir: 'ASC' | 'DESC' }]`), `filter` (the tree), `search`, `groupBy`, `aggregates`, `parentId`. `variables(vars, params)` maps them to the schema (a Hasura `where`, a Prisma `orderBy`).

```ts
const orders = graphqlSource<Order>({
  url: '/graphql',
  query: `query($offset: Int, $limit: Int, $filter: JSON) {
    orders(offset: $offset, limit: $limit, filter: $filter) { nodes { id customer qty } totalCount }
  }`,
  mutations: {
    insert: 'mutation($input: OrderInput!) { addOrder(input: $input) { id } }',
    update:
      'mutation($key: ID!, $input: OrderInput!) { updateOrder(id: $key, input: $input) { id } }',
    delete: 'mutation($key: ID!) { deleteOrder(id: $key) }',
  },
});
```

- Rows come from the first field of `data` (an array, or its `nodes`, `items`, `rows` or `edges[].node`), the count from its `totalCount`, `total` or `count`; `rowsPath`, `countPath` and `totalsPath` (`'shop.orders.nodes'`) or `parse(data, params)` say otherwise. An answer with `errors` fails the read.
- `getFilterValues` needs `valuesQuery` (it gets `field`; the answer's first field is the list).

### Saving through an adapter

`source.save` is a save handler: give it to `onSave` or to `grid.save()`. It sends the changed rows, deletes first, then updates, then inserts:

| Adapter | Insert                              | Update                                    | Delete                            |
| ------- | ----------------------------------- | ----------------------------------------- | --------------------------------- |
| OData   | `POST Orders`                       | `PATCH Orders(5)` (`updateMethod: 'PUT'`) | `DELETE Orders(5)`                |
| REST    | `POST /api/orders`                  | `PATCH /api/orders/5`                     | `DELETE /api/orders/5`            |
| GraphQL | `mutations.insert` with `{ input }` | `mutations.update` with `{ key, input }`  | `mutations.delete` with `{ key }` |

- Bodies carry the row with server names, without `_status`, annotations, `readOnlyFields` and (with `keyFromServer`) the key of an insert; dates as ISO text, a `date` field's as its day. Composite keys: `key: ['OrderId', 'Line']` gives `Orders(OrderId=5,Line=2)`, `/api/orders/5/2` and `key: { … }`. OData asks `Prefer: return=representation` and sends `If-Match` with the row's ETag.
- What the server answers (the created row, the updated one) goes back into the grid's row as `updates`: the key it gave, new ETags, computed fields. Fields the row and the columns do not have are left out.
- The server's errors land on the rows the way [Saving changes](#saving-changes) shows them (`result.reason` is `'server'`, nothing is committed): on the cell when the error names a field (OData `error.details[].target` or `error.target`; validation problem details `errors: { Qty: ['…'] }`; a list of `{ field | property | target, message }`; GraphQL `extensions.field`), else on the row, with the server's message or `saveRequestFailed` (`Could not save the row (409 Conflict)`). A request that never got an answer gives `saveNetworkFailed`.
- REST and GraphQL send one request per row (`concurrency` at a time, default 4), so some can go through while others fail. The grid then keeps every change; the handler remembers what went through, and the next save does not send those rows again unless they changed: an insert that went through is sent as an update under the key the server gave, a delete is not sent again. A save where everything goes through forgets them. (A row the user reverts after it went through stays as the server has it.)
- OData without `batch` works the same way. With `batch` (`true` or `'json'`: OData 4.01 JSON batch; `'multipart'`: the 4.0 `multipart/mixed` format) the changes go in one `$batch` to the service root (`batchUrl` to change it), as one atomic change set (`atomic: false` for separate requests): all are applied or none. Each row gets its own answer's errors; rows not run because another failed (`424`) get none, and a batch refused as a whole marks every row.
- `saveRequests` gives REST your own calls per kind (`{ update: { method: 'POST', url: (op) => …, body: (op) => … } }`, `delete: false` to refuse deletes); `mutations.variables(op)` shapes GraphQL's variables.

## Live viewport data

For values that change all the time (prices, sensor readings), the grid can tell your server which rows are on screen so it sends updates for those rows only:

```ts
createGrid(el, {
  columns: [{ field: 'symbol' }, { field: 'price', type: 'number', flash: true }],
  rowData: instruments, // or a dataSource
  getRowId: (r) => r.id,
  viewportSource: {
    subscribe({ rowIds }, push) {
      socket.send(JSON.stringify({ watch: rowIds }));
      const onMessage = (e: MessageEvent) => push(JSON.parse(e.data)); // [{ id, price }, …]
      socket.addEventListener('message', onMessage);
      return () => socket.removeEventListener('message', onMessage); // the view moved on
    },
  },
});
```

- `subscribe(range, push)` is called once the rows in view (with the few rows drawn around them) have stayed the same for `viewportDebounce` ms (100), after scrolling, filtering, sorting, opening groups, new rows or a new page. `range` has `firstRow`, `lastRow` (display indexes, counting earlier pages), `rowIds` and `rows` of the data rows; group and loading rows are left out. The function it returns is called before the next `subscribe`, when the option changes and on destroy; pushes of an ended subscription are ignored.
- `push(changes)` takes partial rows: the id (as `getRowId` reads it) and the fields that changed. Pushes are merged by row and applied once per frame, as `applyTransaction` updates: not the user's changes, not undoable, the user's unsaved values win and conflicts are marked, `transactionApplied` fires. Cells flash as `flashChanges` and the columns' `flash` say.
- Each frame redraws only the rows that changed and moves the footer and group totals; sort and filters catch up on the next refresh (a sort, a filter, an edit), so rows do not jump under the pointer while values tick.
- Values for a row with an open editor wait until the editor closes, so closing it does not write the old value back.
- Works with `rowData` and with a `dataSource` (pushes update the loaded rows). `getRowId` is required.

## Pagination

`pagination: true` shows `pageSize` rows at a time (default 100) and a page bar under the grid: rows per page, "1–100 of 5,000", first / previous / next / last, and a page number box.

```ts
const grid = createGrid(el, { columns, rowData, pagination: true, pageSize: 50 });
grid.setPage(2); // the third page
grid.on('pageChanged', (e) => console.log(e.page, e.pageCount, e.rowCount));
```

- Pages cut the displayed rows (after filter, sort and grouping), group rows included.
- Sorting, filtering and grouping go back to the first page. When rows go away the page is clamped.
- Row indexes in the API (`getNodeAt`, `setFocusedCell`, ranges, `startEditing`) are positions on the current page. `getDisplayedRows()`, `getDisplayedRowCount()`, footer totals and export cover every page (`onlySelected` exports the selected cells of the page on screen).
- Undo, `addRows` and `validate` switch to the page of the row they focus.
- `pageChanged` fires when the page, the page size or the page count changes. The page bar is themed with `--gn-pager-height` and its texts are in `localeText` (`pagerPageSize`, `pagerRange`, …).

## Saving the state

`getState()` returns what the user changed, as plain JSON: column order, widths, visibility and pinning, sort, filters, quick filter, advanced filter, grouping, open groups and tree rows, selected rows, focused cell, scroll position and merged cells. `setState(state)` applies it back in one render; only the parts it is given change, and unknown column ids are skipped.

```ts
// keep it in localStorage: restored when the grid is created, saved as the user works
createGrid(el, { columns, rowData, persistState: 'orders-grid' });

// or keep it yourself (a server, the URL, …)
createGrid(el, { columns, rowData, initialState: await loadLayout() });
grid.on('stateChanged', (e) => saveLayout(e.state)); // 300 ms after the last change

// only some parts
grid.getState(['columns', 'sort']);
createGrid(el, {
  persistState: { key: 'orders-grid', parts: ['columns'], storage: sessionStorage },
});
```

| Part             | Holds                                                                                                    |
| ---------------- | -------------------------------------------------------------------------------------------------------- |
| `columns`        | `[{ colId, width, hidden, pinned }]` for data columns, in order. Columns not listed go last.             |
| `columnGroups`   | Open state of the collapsible header groups by id (`{ '2026': true }`); only when there are such groups. |
| `sort`           | As `getSortModel()`.                                                                                     |
| `filter`         | As `getFilterModel()`, including filter-popup filters.                                                   |
| `quickFilter`    | The quick filter text.                                                                                   |
| `advancedFilter` | As `getAdvancedFilter()`: the cross-column filter, or `null`.                                            |
| `groupBy`        | Grouped column ids.                                                                                      |
| `pivot`          | Pivot mode's settings, or `null` when off. Functions are not kept; `calculate` expressions are.          |
| `expanded`       | Ids of the open group rows and tree rows. On restore the others are closed.                              |
| `selectedRows`   | Ids of the selected rows.                                                                                |
| `focusedCell`    | `{ rowId, colId }` or `null`.                                                                            |
| `page`           | The current page, from 0.                                                                                |
| `pageSize`       | Rows per page.                                                                                           |
| `scroll`         | `{ top, left }` in pixels.                                                                               |
| `merges`         | Merged areas by ids, as `getMergedCells()`; only when there are any, or in spreadsheet mode.             |

`persistState` keeps `columns`, `columnGroups`, `sort`, `filter`, `quickFilter`, `advancedFilter`, `groupBy`, `expanded`, `pageSize` and `merges` unless `parts` says otherwise; it saves 300 ms after a change and when the grid is destroyed. Open rows are restored when rows arrive later with `setRowData` too. Selection, focus and scroll need the rows to be there, so restore those with `setState` after loading data. Unreadable or full storage is ignored. To reset, remove the key and create the grid again.

## Transactions

`setRowData` replaces every row, and `addRows`, `updateRow` and `deleteRows` are the user's work (rows marked I / U / D, undoable). For data the server pushes (a WebSocket message, a poll, another user's save) use `applyTransaction`:

```ts
const result = grid.applyTransaction(
  {
    add: [{ id: 7, name: 'New order', qty: 3 }],
    update: [{ id: 2, qty: 25 }], // the id and the fields that changed
    remove: [5], // ids or row objects
  },
  { flash: true },
);
// result: { added, updated, removed, notFound }
```

- Rows are found by `getRowId`. Ids in `update` and `remove` that match no row are ignored and listed in `notFound`. A row in `add` whose id is already there is applied as an update. `addIndex` places added rows among the top-level rows; with tree data and `parentIdField` each added row goes under the row its parent id names.
- Nothing becomes a change: row states, `getChanges()`, `hasChanges()` and the undo history stay as they were, and `cellValueChanged` does not fire (so code that sends the user's changes to the server does not send them back). `transactionApplied` fires instead, and `rowsRemoved` for removed rows.
- On a row the user changed and has not saved:
  - a field the user did not change takes the server value;
  - a field the user changed keeps the user's value, and the server value becomes its baseline (what `revertChanges()` goes back to, and what decides whether the cell still shows as changed). When the server brings the user's own value, the cell is no longer changed;
  - when both changed the same field to different values, the cell is marked as a conflict: `node.conflicts[colId] = { local, server }`, class `gn-cell-conflict` (color `--gn-conflict`), a tooltip with the server value (`localeText.cellConflict`) and the event `cellConflict`. Writing the cell again, `commitChanges()` or `revertChanges()` clears it.
  - A row the user added has no saved state: every field that differs from the server's is a conflict.
- `remove` takes a row out even when the user changed it, with the rows under it in a tree. Undo forgets what it had for those rows.
- Sorting, filters, groups, totals and pivot follow the new data. Cells already marked invalid are checked again.
- An update that only changes values is drawn in place: the header is left alone and the changed rows' cells are written into the elements already on the page, so a cell under the pointer stays the same element (a double click during fast pushes opens the editor). When the written fields are not read by any sort, column filter or grouping (and there is no quick filter, advanced filter, tree data or pivot) the rows are not worked out again at all, and the footer and group totals move by the difference; otherwise they are, and the rows are drawn in place when none moved. When rows moved (or a filter let rows in or out), the rows that stay in view keep their row and cell elements: each is put at its new place (position, `data-r`, `aria-rowindex`, odd / even classes) and its cells are drawn afresh into the elements already there, mounted framework content being offered the new value; rows leaving the view are removed and rows coming in are built. The header is left alone. `animateRows` slides the kept rows from their old place. Rows with merged cells, `autoHeight` cells, frozen rows or a row in full-row editing are laid out again instead, as are adds and removes.
- Rows with merged cells (`merge`, `rowSpan`, `mergeCells`) are updated in place while the merges stay as they were (a value that joins or splits a merge builds the rows again); `rowStyle` is written into the kept row elements (properties the old style set and the new one does not are taken off); an `autoHeight` row is measured again only when a cell's content changed; mounted content is offered the new value first (see `update` under [Components in cells](#components-in-cells-react-vue)).
- When a push of up to 64 rows writes a field a sort or a filter reads (flat rows: no grouping, tree data or pivot, no formulas over cells), only the changed rows move: each is taken out of the sorted list, tested against the filters again and put back by binary search, ties kept in data order as the full sort keeps them, so the rows come out in exactly the order a full sort gives. The footer totals come out as the very numbers a full pass gives without reading every row: the built-in aggregates keep each row's number (a `Float64Array` per aggregate column, kept from the first such push until something other than a value push changes the rows); `count`, `min` and `max` (unless the extreme itself, or a zero, changed) and sums of whole numbers below 2^53 move by the difference, and any other sum or average is added up again from the kept numbers in data order, with the same rounding as the full pass. A custom aggregate works its column out over every row as before. A larger push, or one that turns a text column of numbers into text (or back), sorts every row again. `applyRemoteChanges` and `viewportSource` pushes are drawn the same way.
- A grouped list (`groupBy`, without `groupAggFiltering` filters on totals or `groupFilter`) does the same from the second such push on: the first push works every row out and keeps each drawn group's rows, numbers and drawn order; later pushes take each changed row out of the groups it was in (found by its old values), test it against the filters and put it into the groups of its new values, so only the groups it left, joined or stayed in change: their rows by binary search, their totals by the difference or added up again from their kept numbers as above, and a group whose first row changed is placed again among its siblings. The rows, levels, groups (keys, labels, counts, rows, totals) and footer are those a full pass gives, which a seeded test checks number by number. A push that would empty a group or make a new one, or that moves a row between subgroups of a closed group the grid remembers, works every row out as before; so does the first push after anything else changed the rows, the groups or their open state.
- `totalsCacheSize` (default 16,777,216 numbers, 128 MB) caps what is kept for this: one number per row and built-in aggregate column for the footer, and per row and grouping level (plus the row's place) for the groups. Above it the push adds the totals up from the rows. What is kept is dropped as soon as anything other than a value push changes the rows (new data, a filter, a sort, grouping, opening a group).
- Cells flash (see [Cell flash](#cell-flash)) as `flashChanges` and the columns' `flash` say; `{ flash: true }` or `false` decides for this call.
- With a `dataSource` only `update` applies, to the rows loaded; `add` and `remove` are ignored (call `refreshServerRows()`).
- An open editor is committed first, as with `setRowData`.

## Collaboration

The grid does not ship a server. It gives an app what it needs to let several people work on the same rows over its own channel (a WebSocket, a CRDT library, `BroadcastChannel`):

```ts
const channel = new WebSocket('wss://example.com/orders');
const others = new Map<string, PresenceUser>();

// send: the user's own edits (remote values arrive without this event, so nothing echoes)
grid.on('cellValuesChanged', ({ changes }) =>
  channel.send(
    JSON.stringify({
      type: 'cells',
      changes: changes.map((c) => ({ rowId: c.node.id, colId: c.colId, value: c.newValue })),
    }),
  ),
);
// send: where the user is
grid.on('focusChanged', () => {
  const f = grid.getFocusedCell();
  channel.send(
    JSON.stringify({ type: 'presence', user: { ...me, rowId: f?.rowId, colId: f?.colId } }),
  );
});
// receive
channel.onmessage = ({ data }) => {
  const msg = JSON.parse(data);
  if (msg.type === 'cells') grid.applyRemoteChanges(msg.changes, { flash: true });
  if (msg.type === 'presence') {
    others.set(msg.user.id, msg.user);
    grid.setPresence([...others.values()]);
  }
};
```

- `applyRemoteChanges(changes, { flash })` writes cell values like an `applyTransaction` update: they are not the user's changes (no I/U/D, no undo step, no `cellValueChanged`), sorting, filters and totals follow, and `transactionApplied` fires.
- The user's unsaved value of a cell wins: the cell keeps it and is marked as a conflict (`gn-cell-conflict`, `cellConflict` event, the other value in the tooltip), as in [Transactions](#transactions).
- An open editor stays open. If the user has typed in it, a value that lands under it marks a conflict. If they have not, the editor is outlined (`gn-editor-stale`, the new value in its title) and closing it keeps the remote value instead of writing the old one back; in full-row editing the same goes for each of the row's editors. The edited row is redrawn when its editor closes.
- Changes are skipped (and listed in `skipped`) for unknown rows or columns, and for columns without a top-level `field` (computed with `valueGetter`, or a nested path like `meta.note`): send those as `applyTransaction` updates of the whole field.
- `setPresence(users)` shows the others: `{ id, name, color?, rowId?, colId?, editing? }`. A cell gets an outline in the person's color and their name in its corner (dashed while `editing`); without `colId` their row is tinted. The tooltip and `aria-description` say who is there (`localeText.presenceHere`, `presenceEditing`). Without `color`, one is picked from `id`, the same every time. Each call replaces the list; `[]` clears it. `getPresence()` returns it.
- Ordering and merging edits from several people (last write wins, operational transforms, CRDTs) is the app's or the server's job. The playground's "Collaboration" demo syncs two grids through a `BroadcastChannel`; open it in two tabs to see it across windows.

## Saving changes

Edit in cells or in the row form, then call `save`. It validates, passes the changes to your handler, then applies the response and commits.

```ts
const grid = createGrid(el, {
  columns,
  rowData,
  getRowId: (r) => r.id,
  editable: true,
  statusColumn: true,
  rowValidator: (r) => (r.end < r.start ? { end: 'End must be after start' } : undefined),
  onSave: async ({ rows }) => {
    // rows: every changed row, with _status 'I' | 'U' | 'D'
    const res = await fetch('/api/orders/batch', { method: 'POST', body: JSON.stringify(rows) });
    if (!res.ok) throw new Error(await res.text());
    return res.json(); // { updates?: [{ rowId, values }], errors?: [{ rowId, colId?, message }] }
  },
});

await grid.openRowForm(null, { initial: { id: crypto.randomUUID() } }); // add
await grid.openRowForm(rowId); // edit
await grid.confirmDeleteRows(); // delete the selected rows
const result = await grid.save();
```

- Invalid rows stop the save: `result.reason` is `'invalid'`, the cells are marked, and the grid moves to the first one and shows its message. `validate()` does the same unless called with `focus: false`.
- `updates` are written into the rows (for example ids from the server) before the commit.
- `errors` mark the cells and keep the changes: `result.reason` is `'server'`.
- A thrown error keeps the changes: `result.reason` is `'exception'`, with `result.error`.
- A `beforeSave` handler that calls `cancel()` stops the save: `result.reason` is `'cancelled'`.
- A status chip shows while saving, and the `saveStart` and `saveEnd` events fire around it.
- `odataSource`, `restSource` and `graphqlSource` (`gridnova/adapters`) give a handler that sends the rows as OData requests or a `$batch`, REST calls or GraphQL mutations: see [Saving through an adapter](#saving-through-an-adapter).

### Validation rules

Each cell is checked in this order, and the first failure gives its message: `required`, then each of `rules`, then `validator`. Typing in a cell keeps the editor open while the value is invalid; `save()` checks every changed row.

```ts
{
  field: 'qty',
  header: 'Qty',
  type: 'number',
  required: true, // not blank
  rules: [
    { type: 'min', value: 3, exclusive: true }, // greater than 3
    { type: 'max', value: 10 }, // at most 10
    { type: 'custom', fn: (v: number) => v % 2 === 0, message: '{column} must be even' },
  ],
}
```

| Rule                                                            | Passes when                                                                                                                 |
| --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `{ type: 'min', value, exclusive? }`                            | value ≥ `value` (> with `exclusive`)                                                                                        |
| `{ type: 'max', value, exclusive? }`                            | value ≤ `value` (< with `exclusive`)                                                                                        |
| `{ type: 'minLength', value }` / `{ type: 'maxLength', value }` | the text has at least / at most `value` characters                                                                          |
| `{ type: 'pattern', value: /regex/ }`                           | the text matches                                                                                                            |
| `{ type: 'compare', column, op }`                               | value `op` the other column's value, `op` one of `= != < <= > >=`; skipped when the other cell is blank                     |
| `{ type: 'custom', fn, message }`                               | `fn(value, row)` returns true                                                                                               |
| `{ type: 'inOptions' }`                                         | the value is one of the row's `options` (see [Dependent options](#dependent-options)); passes on a column without `options` |

- `min`, `max` and `compare` follow the column's `type`: numbers, dates, or text. A value that cannot be read as that type fails them.
- Rules skip blank cells, so an optional cell may stay empty; add `required: true` to reject blanks. `validator` still runs on blanks, as before.
- Every rule takes a `message` with `{column}` and `{value}` (`compare` adds `{other}` and `{op}`). The default texts are the `localeText` keys `ruleMin`, `ruleMinExclusive`, `ruleMax`, `ruleMaxExclusive`, `ruleMinLength`, `ruleMaxLength`, `rulePattern`, `ruleCompare` and `ruleInOptions`.
- A change rechecks the changed cells and, on the same row, the columns that depend on them: those with a `compare` rule against a changed column, and those that list it in `dependsOn` (for a `validator` that reads other fields). Undo and redo recheck the same way.
- `rowValidator` runs on `save()`, `validate()` and the row form. Set `validateRowOnEdit: true` to run it, with every column check, after each change to a row.
- `validationMode` sets what happens to a value that fails, for every way a value is written (typing, paste, fill, Delete, find and replace, import, `setValue`):
  - `'blocking'`: the value is not written. The editor stays open; a paste or fill skips that cell and writes the rest. `validationError` fires with `rejected: true`.
  - `'highlight'`: the value is written and the cell is marked; the editor closes. `validationError` fires with `rejected: false`.
  - unset (default): the editor blocks, every other write highlights, and only the editor fires `validationError`.
  - Either way `save()` refuses rows that are still invalid. A column's own `validationMode` wins over the grid's.

#### Asynchronous checks

Use `asyncValidator` for a check that needs the server, such as a code that must be unique:

```ts
{
  field: 'code',
  header: 'Code',
  required: true,
  rules: [{ type: 'pattern', value: /^[A-Z]{3}$/ }],
  asyncValidator: async (value, row, { signal }) => {
    const res = await fetch(`/api/codes/${value}?id=${row.id}`, { signal });
    if (!res.ok) throw new Error(res.statusText); // marks the cell 'Could not check Code'
    return (await res.json()).taken ? `${value} is already used` : true;
  },
}
```

- It runs only when the value is not blank and passes `required`, `rules` and `validator`, so the server is not asked about values the grid can already reject.
- The editor closes at once; the cell shows a moving stripe (`gn-cell-validating`, `aria-busy`) until the answer comes, then is marked like any invalid cell and `validationError` fires with `rejected: false`. `validationMode` does not apply: an answer can only mark.
- A newer value for the cell aborts the older request through `signal`, and its answer is ignored.
- Answers are remembered per cell and value, so undo, redo and saving again do not ask again. A change to a column in `dependsOn` asks again.
- A rejected promise or a throw marks the cell with `localeText.asyncValidationFailed`, so a check that could not run never lets a row through.
- A check that takes longer than `asyncValidationTimeout` (default 15 s; `0` for no limit) is aborted through `signal` (its reason is a `TimeoutError`) and marks the cell with `localeText.asyncValidationTimedOut`, so `save()` never waits forever for a server that does not answer. A late answer is ignored. Like a failed check, the result is remembered for that value until the cell or a column in `dependsOn` changes.
- `save()` starts the checks it is missing, waits for every running one (the grid shows as busy), then refuses the save if any answer is an error. `validateAsync()` does the same without saving; `isValidating` says whether a check is still running.
- The row form waits for the answers before it closes: see [Row form](#row-form).

## Full-row editing

`editType: 'row'` edits a row at a time, as in a form, instead of a cell at a time.

```ts
const grid = createGrid(el, {
  columns,
  rowData,
  editable: true,
  editType: 'row',
  rowEditActions: true, // Edit / Save / Cancel buttons in a column pinned right
});
grid.on('rowEditStop', ({ node, cancelled }) =>
  console.log(node.id, cancelled ? 'cancelled' : 'saved'),
);
```

- Enter, F2, typing, a double click or `startEditing()` opens an editor in every editable cell of the row (each one asks `beforeEdit`, which can leave a cell out); the keyboard goes to the cell that was focused, or the first editor. Typing a character starts the row with that character.
- Tab and Shift+Tab go round the row's editors. **Enter saves** the row; **Escape cancels** the whole row. The grid's focused cell follows the editor you are in.
- Saving checks the row as it will be: every edited cell (`required`, `rules`, `validator`, against the edited row, so a `compare` rule sees the other new values) and `rowValidator`. When something fails the row stays open, the invalid editors are marked (`gn-editor-invalid`), `validationError` fires with `rejected: true` for each, and the first message shows in a tooltip on its editor (a `_row` message shows on the editor you are in). Columns in `highlight` mode do not stop the save: their values go in and are marked.
- A save writes every changed cell as **one undo step** with source `'edit'` (one `cellValuesChanged`). Saving without a change writes nothing.
- Clicking another row saves the edited one first; when it is invalid it stays open and the click does nothing. Clicking a read-only cell of the edited row keeps the row open. Focus leaving the grid does not end the edit.
- Sorting, filtering, changing columns or data, `save()` and the other operations that redraw rows save the row, or cancel it when it is invalid, as they do for a cell editor.
- The edited row stays in the DOM while scrolled out of view, and editors of center columns scrolled out horizontally keep what was typed, so nothing is lost by scrolling.
- `startRowEdit(id, colId?)`, `stopRowEdit(cancel?)` and `isRowEditing` drive it from code, also with `editType: 'cell'` (for an Edit button of your own). `isEditing` is true while a row is open too. Events: `rowEditStart { node }`, `rowEditStop { node, cancelled }`; `editStart` / `editStop` do not fire for the cells of a row.
- `rowEditActions: true` adds the column `__actions`, pinned right and not exported: Edit on rows with an editable cell, Save and Cancel on the edited row. Texts are `rowEditEdit`, `rowEditSave` and `rowEditCancel` in `localeText`. The buttons are styled with `.gn-row-action` (`.gn-row-action-save` is the primary one); the row with `.gn-row-editing`.
- Cells hidden under another cell's `colSpan` get no editor and keep their value.

## Row form

A dialog that edits one row, or adds one, with a field per editable column. Open it from code with `openRowForm`, or make it what editing opens with `editType: 'form'`:

```ts
const grid = createGrid(el, {
  columns,
  rowData,
  getRowId: (r) => r.id,
  editable: true,
  editType: 'form', // Enter, F2, typing and double click open the form on the row
  form: {
    columns: 3, // fields per line (default 2)
    fields: ['code', 'customer'], // these first; the others follow in column order
    groups: [
      { title: 'Shipping', fields: ['country', 'port', 'due'] },
      { title: 'Notes', fields: ['note', 'internalNote'], columns: 1 },
    ],
  },
});

await grid.openRowForm(rowId); // edit: resolves with the saved row, or null when cancelled
await grid.openRowForm(null, { initial: { id: crypto.randomUUID() } }); // add
await grid.openRowForm(rowId, { focus: 'qty', title: 'Change quantity', layout: { columns: 1 } });
```

**Fields.** Every data column with a `field` (or `valueSetter`) that is shown in the grid gets a field, in column order; `form: false` on a column leaves it out. A column hidden in the grid (`hidden: true`) shows only in the form when the `form` layout lists it (in `fields` or a group) or the column has its own `form` settings: a form-only field. A column with `editable: false` shows its value, read-only.

**Editors.** Columns without an `editor` get the form's own fields, as before: a text box, the number box (the column's `numberInput`), a drop-down for `select` columns, a check box, the date box, and a search box for `lookup` columns (see [Dependent options](#dependent-options)). A column that names another editor (`textarea`, `multiselect`, `treeselect`, `datetime`, `daterange`, `rating`, `slider`, `file`, a registered one or a factory) gets that editor in its field, built as for the cell with the form's draft as its `row`. Its pop-ups (lists, calendars) open inside the dialog. An editor's `commit()` (a pick in a list) tells the form a value changed, `cancel()` does nothing. The field is a `role="group"` named by its title.

**Dependent options.** A list given as a function of the row follows the form, not the saved row: picking a country lists that country's ports in the next field at once. A column's own editor is built again when its list changes, keeping its value.

**Saving.** Save (or Enter in a text box, or in an editor that is not one, such as the stars) checks the form as one row: every field's `required`, `rules` and `validator` against the draft, `rowValidator`, and a lookup text that names no option. Messages show under their fields (`aria-invalid`, `aria-describedby`, read out through `aria-live`) and the keyboard goes to the first one. Then the form asks every `asyncValidator` whose value is not blank and not already known to be valid, all at once: the form is `aria-busy`, a `role="status"` line says `localeText.formChecking`, and Save does nothing until the answers come. A refusal, a failed check or one past `asyncValidationTimeout` shows on its field like any other message, and the form stays open. Answers are kept while the form is open, so saving again does not ask again about the same value, and the grid takes them over after the write (it does not ask the server a second time). Closing the form aborts the checks through `signal`.

A valid form writes **one change**: the changed fields of an existing row in one undo step (source `'form'`, one `cellValuesChanged`; `beforeCellValueChange` sees them), or the new row through `addRows` (one undo step; `beforeRowsAdd` can refuse it, and the form then resolves with null). **Cancel**, Escape or the dialog's close discard everything typed.

**Keyboard and screen readers.** The form is a modal `<dialog>` named by its title: the rest of the page is inert while it is open, Tab stays inside it, and Escape cancels. The keyboard starts in the field of the cell that opened it (`focus` in `openRowForm`), or the first one; a key typed on a cell with `editType: 'form'` goes into that field as it would into the cell's editor. On closing the keyboard goes back to the grid.

**`editType: 'form'`.** Enter, F2, typing a character, a double click and `startEditing()` open the form on the cell's row, where that cell could be edited (a read-only cell opens nothing, as for a cell editor). Enter on a check box cell opens the form too; Space still toggles it in the cell. Paste, fill, Delete and `setValue` still write cells directly. `startRowEdit` and `rowEditActions` keep full-row editing.

**Layout (`form`).**

- `fields`: column ids in the order their fields come; columns left out follow in column order.
- `groups`: `{ title, fields, columns? }`, each a `<fieldset>` with its title as `<legend>`, in order. Fields in no group come after the groups, without a title. A field is in one group only. Titles are the app's own text.
- `columns`: fields per line, 1 to 4 (default 2); a group's own `columns` wins in that group. The dialog is 280 px wide per column, at most the window less 32 px. A column's `form.span` is how many columns its field takes, kept to the number there is.
- A window narrower than 520 px stacks every field in one column.
- The `layout` option of `openRowForm` replaces `form` for that call.

**Events.** `beforeRowForm` (cancelable; `node`, null when adding, and `colId`), `rowFormOpen` (`node`), `rowFormSaved` (`node`: the row written, the new one when adding; `row`; `isNew`) and `rowFormClose` (`node`, `row`: null when cancelled).

**Texts.** `formAddTitle`, `formEditTitle`, `formSave`, `formCancel`, `formChecking`, `formLookupNoResults` and `formLookupNoMatch` in `localeText`. **Classes.** `.gn-dialog.gn-row-form`, `.gn-form-body` (`.gn-form-grouped` with groups), `.gn-form-group` (`fieldset`) and `.gn-form-group-title`, `.gn-form-grid`, `.gn-field` (`.gn-field-own` with the column's editor, inside `.gn-field-editor`), `.gn-field-error`, `.gn-form-status`, `.gn-form-checking` while waiting; the custom properties `--gn-form-columns` and `--gn-field-span` (set through the CSSOM, so a strict `style-src` policy allows them).

## Dependent options

`options` can be a function of the row, for a list that depends on other cells:

```ts
const PORTS = {
  VN: [
    { value: 'HPH', label: 'Hai Phong' },
    { value: 'SGN', label: 'Ho Chi Minh' },
  ],
  SG: [{ value: 'SIN', label: 'Singapore' }],
};

columns: [
  { field: 'country', type: 'select', options: ['VN', 'SG'] },
  {
    field: 'port',
    type: 'select',
    options: (row) => PORTS[row.country],
    dependsOn: ['country'], // a new country rechecks the port
    rules: [{ type: 'inOptions' }], // and marks it when the new list lacks it
  },
];
```

- Every place that has a row uses that row's list: the cell text, the `select` and `combo` editors, paste, find and replace, copy, export and the row form (whose list follows the other fields as you change them).
- Places without a row use the labels seen so far: the filter popup and the filter row list each value with the label from its own row, and the row headers of a pivot show the labels seen (for a `select` column).
- Return the same array for the same choices (`PORTS[row.country]`, not a new array per call): labels are worked out once per array.
- A value outside the list is still accepted, as with a fixed list. Add the rule `{ type: 'inOptions' }` to mark it (`localeText.ruleInOptions`); with `dependsOn` a change upstream rechecks it.

### Server lookups

For a list too long to load (customers, products), give the column a `lookup`. The `combo` editor (the default with a lookup) then asks the server as you type:

```ts
{
  field: 'customerId',
  header: 'Customer',
  lookup: {
    search: async (text, row, { signal }) => {
      const res = await fetch(`/api/customers?q=${encodeURIComponent(text)}`, { signal });
      return (await res.json()).map((c) => ({ value: c.id, label: c.name }));
    },
    minLength: 2, // default 1
    delay: 300, // ms after the last key, default 250
    label: (id, row) => row?.customerName, // text of values loaded with the rows
  },
}
```

- `search` runs once typing pauses for `delay` ms and the text has `minLength` characters. A newer search, or closing the editor, aborts the older one through `signal`; its answer is ignored. While it runs the editor shows a spinner (`gn-combo-searching`, `aria-busy`). A failed search lists nothing.
- Arrows and Enter or a click pick from the answer. Text that names no option keeps the old value.
- The cell shows `formatter` if there is one, else `lookup.label(value, row)`, else the label of an option seen in an answer, else the value itself. `label` gets `row` undefined where there is no row (the filter list). Copy and export use the same text; a pasted label that was seen turns back into its value.
- A column may have both: `options` for the labels known up front, `lookup` for the search.
- The row form (`openRowForm`) searches too: a lookup column gets a text box with the same `search`, `minLength` and `delay` (the row is the form's draft), a list under it (arrows and Enter or a click pick; Escape closes the list, not the form) and a spinner while a search runs. Closing the form aborts a running search. Text that names no option marks the field (`localeText.formLookupNoMatch`) and the form does not save; an empty box saves a blank value. An answer with no options shows `localeText.formLookupNoResults`.

## Custom content and icons

```ts
import { createElement, Crown, ArrowUp } from 'lucide'; // or any other icon set

const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

createGrid(el, {
  columns: [
    { field: 'region', merge: true }, // one tall cell per run of equal values
    { field: 'status', renderer: (p) => ({ html: `<span class="badge">${esc(p.value)}</span>` }) },
    { field: 'vip', renderer: (p) => (p.value ? createElement(Crown) : '') }, // a DOM node
  ],
  icons: {
    sort: createElement(ArrowUp), // SVG element or markup: drawn as a mask in the text color
    toggle: '<i class="fa-solid fa-chevron-right"></i>', // any other HTML: used as is
    empty: () => myIllustration(), // a function: called for each use
  },
});
```

- A renderer returns text (never parsed as HTML), a DOM node, or `{ html }`. Escape user values inside `{ html }`: the grid does not sanitize it.
- SVG icons (markup or element) take the theme's text color. Other markup (icon fonts, images, colored SVG wrapped in a `<span>`) is put in the DOM unchanged.
- React: `icons` also takes elements and components, e.g. `icons={{ sort: <ArrowUp /> }}` with lucide-react, @tabler/icons-react, heroicons or svgr. Vue: `h(ArrowUp)` or `ArrowUp` in `options.icons`. Svelte: components or `cell(Icon, props)` in the `icons` prop. Angular: components or `ngCell(Icon, inputs)` in `options.icons`. They are rendered once to markup.

### Drop-downs

The grid draws its own drop-downs, themed like the rest of it: the `select` editor, the filter row, the filter popup and builder, the pager, the row form and the side panel. Keys work as in a native select (arrows, Home / End, Enter or Space, Alt+Down, typing the first letters, Escape closes); in the editor the list opens with the cell, the arrows change the value, and Enter, Tab and Escape are the grid's. Typing a letter on a `select` cell opens the editor on the first choice it begins.

- `nativeControls: true` uses the browser's `<select>` instead; `'touch'` does so on touch screens only, where the phone's picker is easier.
- `components.select` builds every drop-down with your own control (your design system's). It gets `SelectParams` (`options` of `{ value, label }`, the chosen `value`, `className`, `label`, `container` for pop-ups, `editor`, and `onChange(value)` to call when the user picks) and returns a `SelectControl` (`el`, a `value` the grid reads and sets, `setOptions`, `focus`, optional `disabled` and `destroy`).
- To change only the editor, `registerEditor('select', factory)` still replaces it.

```ts
createGrid(el, {
  columns,
  components: {
    select: (p) => {
      const ui = new MySelect({ items: p.options, value: p.value, label: p.label });
      ui.on('change', (v: string) => p.onChange(v));
      ui.el.className += ` ${p.className ?? ''}`;
      return {
        el: ui.el,
        get value() {
          return ui.value;
        },
        set value(v) {
          ui.value = v;
        },
        setOptions: (items) => ui.setItems(items),
        focus: () => ui.focus({ open: p.editor }),
        destroy: () => ui.destroy(),
      };
    },
  },
});
```

The list is a `.gn-list` with `.gn-list-option` lines (`.gn-active`, `.gn-current`); the button is a `.gn-select`, with the chosen key in `data-value`.

### Date boxes

Dates outside cells (the filter row, the filter popup's conditions, the filter builder and the row form) are typed in the grid's own date box: a text box in the locale's short date (or ISO) with a button that opens the same calendar as the `date` editor. Alt+Down or F4 open it from the keyboard; the arrows and PageUp / PageDown move in it, Enter picks and Escape closes only the calendar. In the filter row the box still takes the typed filters (`>2024-01-01`, `a..b`, `|`), and a range picked in the calendar is written as `from..to`. The calendar comes with the editors module (`gridnova` and `gridnova/lite` register it); without it, and with `nativeControls`, the boxes are the browser's `<input type=date>` (a plain text box in the filter row).

- `components.date` builds every one of them with your own control. It gets `DateParams` (`value`: a `Date`, `[from, to]` with `mode: 'range'`, or null; `className`, `label`, `placeholder`, `min`, `max`, `required`, the grid's `locale`, `rtl` and `localeText`, `container` for pop-ups, and `onChange(value)`) and returns a `DateControl` (`el`, a `value` the grid reads and sets, `focus`, optional `disabled` and `destroy`).
- In the filter row the params also carry `text`: the typed filter, `onInput(text)` and `format(value)`. A control that can hold that text calls `onInput`; one that cannot leaves it and calls `onChange`, and the row then filters by the picked day or range.
- Cell editors keep their own: `editor` on the column, or `registerEditor('date', factory)`.

```ts
createGrid(el, {
  columns,
  components: {
    date: (p) => {
      const ui = new MyDatePicker({ value: p.value, range: p.mode === 'range', locale: p.locale });
      ui.on('change', (v: Date | [Date, Date] | null) => p.onChange(v));
      ui.el.className += ` ${p.className ?? ''}`;
      return {
        el: ui.el,
        get value() {
          return ui.value;
        },
        set value(v) {
          ui.value = v;
        },
        focus: () => ui.focus(),
        destroy: () => ui.destroy(),
      };
    },
  },
});
```

The grid's date box is a `.gn-date-field` (the classes it is given draw its border) holding a `.gn-date-field-input` and a `.gn-date-field-btn`; `.gn-date-invalid` marks text that names no day.

### Number boxes

Numbers outside cells (the filter popup's and builder's values, the row form, the pager's page, the column width dialog and the chart's axis range) are typed in the grid's number box: a text box that takes only a number, with the locale's decimal and group separators (see `attachNumberInput`: Alt+Up / Alt+Down step, PageUp / PageDown ten steps). With `nativeControls` it is the browser's `<input type=number>`.

- `components.number` builds every one of them with your own control. It gets `NumberParams` (`value`: a number or null, `className`, `label`, `placeholder`, `min`, `max`, `step`, `decimals`, the grid's `locale`, and `onChange(value)`) and returns a `NumberControl` (`el`, a `value` the grid reads and sets, `focus`, optional `disabled` and `destroy`).
- The pager and the width dialog act on Enter and on `change`: let both reach the grid from your control's element.
- Cell editors keep their own (`editor`, or `numberEditor(options)`).

The grid's number box is an `input.gn-number-box`, lined up on the end edge.

### Check boxes

Check boxes and radio buttons in the grid (the check box editor, the filter popup, the find bar, the row form, the side panel, and those your cell renderers draw) are drawn in the same style, filled with `--gn-accent` when checked. The rules use `:where()`, so any rule of yours wins; `nativeControls` leaves the browser's.

- `components.checkbox` builds the grid's own check boxes with your control: the filter popup's values, Select all and date tree, the side panel's columns and pivot mode, the find bar's options, the chart panel and the row form. It gets `CheckboxParams` (`checked`, `indeterminate`, `className`, `label`, `decorative` for a box that is only drawn, and `onChange(checked)`) and returns a `CheckboxControl` (`el`, `checked` and `indeterminate` the grid reads and sets, `focus`, optional `disabled` and `destroy`).
- The selection boxes in cells and headers are drawn by the grid (change them with `icons.check` and `icons.indeterminate`); the check box editor is replaced with `editor` or `registerEditor('checkbox', factory)`.

### Text boxes

The grid's text boxes outside cells are the browser's text box in the grid's style.

- `components.input` builds them with your own control: the filter row (text and number columns), the filter popup's search and values, the builder's values, the side panel's and the toolbar's search, the ask bar, the find bar, the row form's text fields, the note editor and the chart panel's titles. It gets `InputParams` (`value`, `kind`: `'text'`, `'search'` or `'multiline'`, `className`, `label`, `placeholder`, and `onInput(value)` on each change) and returns an `InputControl` (`el`, a `value` the grid reads and sets, `focus`, optional `disabled`, `select` and `destroy`). Keys typed in it must reach `el`: Enter and Escape act in the find bar, the popups and the dialogs.
- The formula bar, its name box and the row form's lookup field keep the browser's box (they work on its caret and selection), and so do a workbook's tab names. Cell editors are replaced with `editor`.

### Controls

The grid draws its own controls, themed with the rest of it. Pick one with `editor` (and `renderer` for how the cell shows); each takes its options from a column key of the same name.

| Editor / renderer                       | Value                                                       | Column options                                                                                                                                                                                                    |
| --------------------------------------- | ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `number` (default for `type: 'number'`) | number or null                                              | `numberInput: { min, max, step, decimals }`: only a number can be typed, with the locale's decimal separator; Alt+↑/↓ steps                                                                                       |
| `date` (default for `type: 'date'`)     | as the data has it: `Date`, `'YYYY-MM-DD'` or a timestamp   | `dateInput: { min, max, locale }`: type a date or pick one in the calendar                                                                                                                                        |
| `datetime`                              | `Date` or `'YYYY-MM-DDTHH:mm'`                              | `dateInput: { hour12, … }`; the cell shows date and time                                                                                                                                                          |
| `daterange`                             | `[from, to]` or null                                        | `dateInput`; the cell shows `from – to`                                                                                                                                                                           |
| `time`                                  | `'HH:mm:ss'`, or a `Date` / ISO date-time whose day is kept | `timeInput: { step, min, max, hour12 }`: type a time or pick it in the popup (a scrolling column each for hours, minutes, seconds and AM / PM: click a value, or Up / Down, digits); the cell shows only the time |
| `multiselect`, shown as `tags`          | array of option values                                      | `multiSelect: { max, search, creatable }`, `tags: { max, colors }`; option `color`                                                                                                                                |
| `treeselect`                            | the value (an array with `multiple`)                        | `treeSelect: { tree, multiple, leafOnly, showPath, search }`; the cell shows the label or the path                                                                                                                |
| `file`                                  | `{ name, url?, size?, type? }` (array with `multiple`)      | `upload: { upload(file, { signal, onProgress }), accept, maxSize, multiple }`                                                                                                                                     |
| `rating` (editor and renderer)          | number                                                      | `rating: { max, allowHalf, color, readOnly }`; click a star or type a digit on the cell                                                                                                                           |
| `slider` editor, `progress` renderer    | number                                                      | `slider: { min, max, step }`, `progress: { min, max }`                                                                                                                                                            |
| `image`, `avatar` renderers             | URL / name, or `{ src, name }`                              | `image: { width, height, fit, radius }`, `avatar: { size, shape, src, name }`                                                                                                                                     |

```ts
columns: [
  { field: 'qty', type: 'number', numberInput: { min: 0, decimals: 0 } },
  { field: 'pickup', type: 'date', editor: 'datetime' },
  { field: 'stay', editor: 'daterange' },
  { field: 'opens', editor: 'time', timeInput: { step: 5, min: '06:00', max: '22:00' } },
  { field: 'labels', type: 'select', options: TAGS, editor: 'multiselect' },
  {
    field: 'place',
    editor: 'treeselect',
    treeSelect: { tree: PLACES, leafOnly: true, showPath: true },
  },
  {
    field: 'doc',
    editor: 'file',
    upload: async (file, { onProgress }) => uploadTo('/files', file, onProgress),
  },
  { field: 'score', type: 'number', editor: 'rating' },
  { field: 'done', type: 'number', editor: 'slider', renderer: 'progress' },
  { field: 'photo', renderer: 'image' },
  { field: 'owner', renderer: 'avatar' },
];
```

The same pieces are exported for your own use: `attachNumberInput(input, options)` turns any text box into a number-only one, `new Calendar({ container, … }).show(anchor)` opens the calendar, and `numberEditor`, `dateEditor`, `dateTimeEditor`, `dateRangeEditor`, `multiSelectEditor`, `treeSelectEditor`, `fileEditor`, `ratingEditor`, `sliderEditor`, `tagsRenderer`, `ratingRenderer`, `progressRenderer`, `imageRenderer`, `avatarRenderer`, `fileRenderer` and `treeSelectRenderer` take options in code. Their texts are in `localeText` (`calendarToday`, `fileChoose`, …) for all built-in languages. With `nativeControls`, the `date` editor is the browser's date box again.

### Components in cells (React, Vue)

With the wrappers, `renderer` and `headerRenderer` can return components:

```tsx
// React: rendered through portals inside <GridNova>, so your context providers reach them
<GridNova
  columns={[
    { field: 'status', renderer: (p) => <StatusBadge value={p.value as string} /> },
    {
      field: 'owner',
      renderer: (p) => <Avatar user={p.data.owner} onClick={() => open(p.data)} />,
    },
    { field: 'vip', renderer: (p) => p.value && <Crown size={16} /> },
  ]}
  rowData={rows}
/>
```

```ts
// Vue: vnodes, with your app (plugins, global components) and the provides above <GridNova>
const columns: VueColumnDef<Order>[] = [
  { field: 'status', renderer: (p) => h(StatusBadge, { value: p.value as string }) },
];
```

Components mount when a cell is drawn and unmount when it leaves (scrolling, sorting, new data), so keep long-lived state outside the cell. Without a framework, return `{ mount(el) { …; return cleanup } }` from a renderer to manage content yourself.

When a pushed value (`applyTransaction`, `applyRemoteChanges`, `viewportSource`) redraws a cell in place, the content mounted there is offered the new content first: `{ mount, update(el) }`, where `update` shows the new content in `el` (the element the earlier content was mounted into) and returns true; that content then stays, and its first cleanup still runs when the cell goes. Without `update`, or when it returns false, the earlier content is cleaned up and the new one mounted, in the same cell element. The React, Vue, Svelte and Angular wrappers provide `update`: the same portal re-renders (React), the vnode is patched (Vue), the props of the same component are set (Svelte `cell()`, Angular `ngCell()` inputs), so component state and focus stay. A prop or input the new content leaves out goes back to the component's own default in all four: React and Vue render without it, Svelte's props object is replaced, and Angular sets an input that the previous `ngCell` set but the new one leaves out to the value the component held in it when it was created (read before any input was set; a required signal input has none and keeps its value). Signal inputs (`input()`) reset like decorator inputs, aliases and transforms included, which an AOT-compiled test checks; the initial value goes through `setInput`, so an input with a `transform` gets the transform of its initial value (the same value for `booleanAttribute`, `numberAttribute` and other transforms that leave their own output alone). Content inside such a cell shown by a framework updates asynchronously, so an `autoHeight` cell is measured again only when its plain content changed.

## Menus

Right-clicking a header opens its menu: sort, pin, move left / right, column width, autosize, group by, hide, and a **Columns** submenu to show or hide columns. The **Columns** list stays open while columns are shown or hidden one after another (an outside click or Esc closes it), and scrolls when it is taller than 320 pixels (`--gn-column-menu-height`); any menu taller than the window scrolls. Right-clicking a group header (a column with `children`) opens the group menu: pin, autosize and hide all the group's columns at once, and the same **Columns** submenu. Arrow keys, Enter and Esc work in both.

```ts
createGrid(el, {
  headerMenu: ({ column, items }) => [
    ...items.filter((i) => i === 'separator' || i.id !== 'groupBy'), // drop an item by id
    'separator',
    {
      label: 'Copy header',
      icon: copyIcon,
      action: () => navigator.clipboard.writeText(column.header),
    },
  ],
});

// the same menu for cells, or anything else
grid.on('cellContextMenu', (e) => {
  e.event.preventDefault();
  // right-clicking inside the selected range keeps it, so Copy takes the whole range
  grid.openMenu(
    [
      { label: 'Copy', hint: 'Ctrl+C', action: () => grid.copySelection() },
      { label: 'Paste', hint: 'Ctrl+V', action: () => grid.pasteFromClipboard() },
      { label: 'Edit row…', action: () => grid.openRowForm(e.node.id) },
    ],
    { x: e.event.clientX, y: e.event.clientY },
  );
});
```

Built-in item ids: `sortAsc`, `sortDesc`, `clearSort`, `filter`, `pinLeft`, `pinRight`, `unpin`, `moveLeft`, `moveRight`, `columnWidth`, `autosize`, `autosizeAll`, `groupBy`, `hide`, `columns`. The group menu uses `pinLeft`, `pinRight`, `unpin`, `autosize`, `autosizeAll`, `hide` and `columns`; change it with `headerGroupMenu: ({ group, columns, items }) => items`, or call `event.preventDefault()` in a `headerGroupContextMenu` handler to show your own. A `MenuItem` is `'separator'` or `{ id?, label, icon?, hint?, checked?, disabled?, className?, action?, keepOpen?, items?, level?, expanded? }`; `checked: 'mixed'` shows a dash, `level` sets the item further in, for a tree, and `expanded` makes it a branch with a button that shows and hides the items under it (Right and Left too). The Columns list is such a tree when the columns have header groups: each group (id `columnGroup:<groupId>`) sits above its columns, its mark is on, off or mixed, choosing it shows all its columns, or hides them when all are shown, and its button folds its columns out of the list; a folded group stays folded the next time the list opens. With `keepOpen` choosing the item leaves the menu open and draws its items again after the action, so the action can change their `checked`, `disabled` or `label`. Menu texts are in `localeText` (`menuSortAsc`, …). A `headerContextMenu` handler that calls `event.preventDefault()` replaces the built-in menu.

Methods: `openMenu(items, { x, y })`, `openHeaderMenu(colId, at?)`, `closeMenu()`.

- **Move left** / **Move right** (`moveLeft`, `moveRight`) move the column past the next data column shown in its part of the grid, as a header drag would (`beforeColumnMove` can cancel, `columnMoved` fires); pinned columns stay on their side and hidden columns are stepped over. Left and right are as seen, so in a right-to-left grid **Move left** takes it later in the order. Not offered for a column with `movable: false`; disabled at the edge. Texts: `menuMoveColumnLeft`, `menuMoveColumnRight`.
- **Column width…** (`columnWidth`) opens a small dialog under the header with the width in pixels: Enter or OK sets it (see [Column widths](#column-widths)), Escape, Cancel or a click outside leave it. Not offered for a column with `resizable: false`.
- With the keys (Alt+arrows) these are the ways to reorder and resize columns without a drag (WCAG 2.5.7).

Cells have a built-in menu only when a feature needs one: `notes` (item ids `addNote` / `editNote`, `deleteNote`) and `userFormatting` (`bold`, `italic`, `underline`, `textColor`, `fillColor`, `align`, `clearFormats`) and spreadsheet mode (see [Insert and delete rows](#insert-and-delete-rows); on a row number: `insertRowAbove`, `insertRowBelow`, `deleteRow`, `hideRows`, `showRows`, also passed through `cellMenu`). Without it right-clicking a cell shows the browser's menu, as before. A `cellContextMenu` handler that calls `event.preventDefault()` shows its own menu instead. Where the grid shows a cell menu and the fill handle is on, it ends with **Fill series** (`fillSeries`, disabled when there is nothing to fill; see `grid.fillSeries()`); it never makes a menu appear on a cell on its own. A right click on the fill handle itself opens a menu with just **Fill series** for the selected range (select it with Shift+click first): the drag's single-pointer way (not with `cellMenu: false`). Where a column has `rowDrag` and rows can move, the cell menu also offers the row moves and a right click on the row's handle opens them (see [Moving rows](#moving-rows)).

Shift+F10 or the Menu key on a cell opens the same menu under the focused cell, as a right click there would: `cellContextMenu` fires first (its `event` is a `contextmenu` `MouseEvent` at the cell's lower left corner, so `grid.openMenu(items, { x: e.event.clientX, y: e.event.clientY })` places a menu of your own there too). With nothing to show the key is left to the browser.

The `cellMenu` option combines the built-in cell menu with the app's own, like `headerMenu` for headers. The function gets the cell (`node`, `column`, `value`, `rowIndex`, … as in `cellClick`), the `event` and the built-in `items`, and returns the items to show. It runs for every cell, group rows and special columns included (their `items` are empty); an empty list leaves the browser's menu. `cellMenu: false` turns the built-in items off.

```ts
createGrid(el, {
  notes: true,
  cellMenu: ({ node, column, items }) =>
    node.group
      ? []
      : [
          ...items, // add / edit / delete note
          'separator',
          { id: 'copy', label: 'Copy', hint: 'Ctrl+C', action: () => grid.copySelection() },
          { id: 'editRow', label: 'Edit row…', action: () => grid.openRowForm(node.id) },
          {
            id: 'filterBy',
            label: `Filter by this ${column.header}`,
            action: () => filterBy(node, column),
          },
        ],
});
```

## Extending

```ts
const myPlugin: GridPlugin = {
  name: 'my-plugin',
  init(grid) {
    grid.registerPreset('money', { type: 'number', numberFormat: { minimumFractionDigits: 2 } });
    grid.registerRenderer('badge', (p) => `<span class="badge">${p.value}</span>`);
    grid.registerAggregate('distinct', (values) => new Set(values).size);
    grid.registerEditor('color', colorEditor);
    const removeHook = grid.addHook('cell', (cell, p) => {
      if ((p.value as number) < 0) cell.classList.add('negative');
    });
    const off = grid.on('cellContextMenu', ({ event, value }) => {
      event.preventDefault();
      showMyMenu(event, value);
    });
    // runs on destroy()
    return () => {
      removeHook();
      off();
    };
  },
};

createGrid(el, {
  plugins: [myPlugin],
  columns: [
    { field: 'price', preset: 'money' },
    { field: 'state', renderer: 'badge', aggregate: 'distinct' },
  ],
  localeText: { noRows: 'Không có dữ liệu', total: 'Tổng', required: '{column} là bắt buộc' },
});
```

## Light entry point

`gridnova` brings every feature. `gridnova/lite` is the same grid without the heavy ones (rows, columns, sorting, filters, selection, editing and its controls, keyboard, ARIA, themes, grouping, tree data, server data, CSV export and import, printing all stay); each heavy feature is a module the app passes in:

```ts
import { createGrid } from 'gridnova/lite';
import { excelModule } from 'gridnova/modules/excel';
import { pdfModule } from 'gridnova/modules/pdf';

const grid = createGrid(el, { columns, rowData, modules: [excelModule, pdfModule] });
```

| Module                | Entry point                       | Brings                                                                                                                                                                                                                                   |
| --------------------- | --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `excelModule`         | `gridnova/modules/excel`          | Excel export and workbooks, .xlsx import (`importFile`, `importWorkbook`, `readXlsx`, …)                                                                                                                                                 |
| `pdfModule`           | `gridnova/modules/pdf`            | PDF export                                                                                                                                                                                                                               |
| `wordModule`          | `gridnova/modules/word`           | Word export                                                                                                                                                                                                                              |
| `chartsModule`        | `gridnova/modules/charts`         | `openChart`, `openPivotChart`, `getChartData`; `pivotChartData`, `createChart`                                                                                                                                                           |
| `pivotModule`         | `gridnova/modules/pivot`          | Pivot mode (`pivot`, `setPivot`); `serverPivot`, `PivotCache`, … The pivot service and drill-down dialog are in it too.                                                                                                                  |
| `formulaModule`       | `gridnova/modules/formulas`       | The built-in functions (SUM, IF, VLOOKUP, …); `formulaFunctionNames`                                                                                                                                                                     |
| `clipboardHtmlModule` | `gridnova/modules/clipboard-html` | Copying and pasting HTML tables with formats; `toClipboardHtml`, `parseClipboardHtml`                                                                                                                                                    |
| `aiModule`            | `gridnova/modules/ai`             | AI columns, smart paste, `ask`, `setQuery` / `getQuery`, agent tools; `agentToolsAs`                                                                                                                                                     |
| `timelineModule`      | `gridnova/modules/timeline`       | The Gantt timeline column (`renderer: 'timeline'`): bars on a date axis, its scale in the header, dragging bars ([Timeline](#timeline-gantt)); not in `gridnova/lite`                                                                    |
| `rowFormModule`       | `gridnova/modules/row-form`       | The row form (`openRowForm`, `editType: 'form'`)                                                                                                                                                                                         |
| `importModule`        | `gridnova/modules/import`         | `importFile`, `importRows`, `openImportDialog` (.xlsx also needs `excelModule`)                                                                                                                                                          |
| `findModule`          | `gridnova/modules/find`           | Find and replace: Ctrl+F / Ctrl+H, `openFind`, `find`, `findNext`, `replace`                                                                                                                                                             |
| `exportModule`        | `gridnova/modules/export`         | `exportCsv`, `downloadCsv`, `print`, `printHtml`, and the sheet `exportExcel`, `exportPdf`, `exportWord` write (those need their own module as well)                                                                                     |
| `sheetModule`         | `gridnova/modules/sheet`          | `insertColumn`, `removeColumn`, `insertRow`, `insertRows` and their menu items, with formulas following the cells; `spreadsheet` mode needs it with the name box and formula bar (merged cells, freeze panes and names stay in the core) |
| `serverRowsModule`    | `gridnova/modules/server-rows`    | `dataSource`: rows, groups and tree levels loaded in blocks, `refreshServerRows`, `applyServerTransaction`                                                                                                                               |
| `flashModule`         | `gridnova/modules/flash`          | `flashChanges`, `ColumnDef.flash`, `flashCells`                                                                                                                                                                                          |
| `alignedGridsModule`  | `gridnova/modules/aligned-grids`  | `alignedGrids`, `setAlignedGrids`                                                                                                                                                                                                        |
| `responsiveModule`    | `gridnova/modules/responsive`     | `responsive`: columns that hide on narrow screens                                                                                                                                                                                        |
| `lazyTreeModule`      | `gridnova/modules/lazy-tree`      | `treeData.getChildren`: children loaded when a row opens                                                                                                                                                                                 |
| `filterBuilderModule` | `gridnova/modules/filter-builder` | The filter builder dialog (`openFilterBuilder`); `setAdvancedFilter` works without it                                                                                                                                                    |
| `columnWidthModule`   | `gridnova/modules/column-width`   | The header menu's "Column width…" item and dialog                                                                                                                                                                                        |
| `noteEditorModule`    | `gridnova/modules/note-editor`    | Editing notes: Shift+F2, the cell menu, `openNoteEditor` (notes show without it)                                                                                                                                                         |
| `sidePanelModule`     | `gridnova/modules/side-panel`     | The side panel (`sidePanel`, `openSidePanel`)                                                                                                                                                                                            |
| `toolbarModule`       | `gridnova/modules/toolbar`        | The toolbar (`toolbar`)                                                                                                                                                                                                                  |
| `groupPanelModule`    | `gridnova/modules/group-panel`    | The group panel (`groupPanel`)                                                                                                                                                                                                           |
| `statusBarModule`     | `gridnova/modules/status-bar`     | The status bar (`statusBar`), and the question input of `queryAssistant`                                                                                                                                                                 |
| `liveViewportModule`  | `gridnova/modules/live-viewport`  | Live values for the rows in view (`viewportSource`)                                                                                                                                                                                      |
| `filterMenuModule`    | `gridnova/modules/filter-menu`    | The filter popup of a column (`filterMenu`, `openFilterMenu`); the filter row works without it                                                                                                                                           |
| `editorsModule`       | `gridnova/modules/editors`        | The calendar for `date` columns (else the browser's date input) and the editors `datetime`, `daterange`, `time`, `multiselect`, `treeselect`, `file`, `rating`, `slider`                                                                 |
| `renderersModule`     | `gridnova/modules/renderers`      | The renderers by name `rating`, `progress`, `image`, `avatar`, `tags`, `file`, `treeselect` (`sparkline` and `bar` need none)                                                                                                            |

- **A missing module throws.** The modules from `rowFormModule` on are registered by `gridnova/lite` too; the others are needed only with it. A method whose module the grid does not have throws an error that names the import to add (`gridnova: the pdf module (PDF export) is not registered for this grid. Add \`import { pdfModule } from 'gridnova/modules/pdf'\` …`); so do the options that need one at creation (`smartPaste`, `queryAssistant`, a column with `ai`). The toolbar's Export menu lists only the formats the grid can write, unless `exportFormats` names them.
- **Formulas without `formulaModule`** still work out operators, references, names and functions added with `registerFunction`; a built-in function gives `#NAME?`, and the grid warns once in the console when its columns use formulas.
- **Copy without `clipboardHtmlModule`** puts the text only on the clipboard, and paste reads the text only (no formats, no HTML tables).
- **`registerModules(...modules)`** registers modules for every grid made afterwards; `modules` adds to them for one grid. `gridnova` calls it with every module (`allModules`) when imported, so an app that imports `gridnova` anywhere has them in its lite grids too. The formula functions are shared: once a grid got `formulaModule`, every grid has them.
- `gridnova/modules` exports every module and helper at once (`allModules` too); with a bundler that drops unused code, importing one module from there costs the same as from its own entry point.
- `gridnova/lite` and the modules are ES modules only (no `require`): they share their code with each other and with `gridnova` through chunk files, which a CommonJS build cannot do.
- The framework packages (`gridnova-react`, `-vue`, `-angular`, `-svelte`, `-element`) import `gridnova`, so they have every module; they have no lite build.
- `gridnova`'s and `gridnova/lite`'s entry files are listed in `sideEffects` (package.json): their import registers modules, which a bundler must keep. `gridnova/lite` registers the modules of the features it has always held (from `rowFormModule` to `liveViewportModule` in the table above), so that apps on it keep them; the grid is being split further into such modules (docs/MODULES.md).

What each costs is under [Bundle size](#bundle-size).

## Keyboard

| Keys                                                          | Action                                                          |
| ------------------------------------------------------------- | --------------------------------------------------------------- |
| Arrows, Tab / Shift+Tab                                       | Move                                                            |
| Shift + arrows                                                | Extend the range                                                |
| Ctrl + arrows, Home / End, Ctrl+Home / End, PageUp / PageDown | Jump                                                            |
| Enter / F2 / typing                                           | Edit (Enter commits and moves down; Esc cancels)                |
| Enter / Esc / Tab in full-row editing                         | Save the row / cancel it / next editor of the row               |
| Space                                                         | Toggle a checkbox or row selection                              |
| Delete / Backspace                                            | Clear the range                                                 |
| Ctrl+C / X / V                                                | Copy / cut / paste (TSV, works with Excel)                      |
| Ctrl+Z / Ctrl+Y                                               | Undo / redo                                                     |
| Ctrl+A                                                        | Select all                                                      |
| Ctrl+F / Ctrl+H                                               | Find / find and replace                                         |
| Left / Right on a group or tree row                           | Collapse / expand                                               |
| Alt+Up                                                        | Go to the row's group row or tree parent (then Left closes it)  |
| Up on the first row                                           | Into the header (see [Header keyboard](#header-keyboard))       |
| Shift+F2                                                      | Add or edit the cell's note (`notes: true`)                     |
| Ctrl+B / I / U                                                | Bold / italic / underline on the range (`userFormatting: true`) |
| Shift+F10 or Menu key                                         | The cell menu, when the grid has one (see [Menus](#menus))      |
| Alt+Shift+Up / Down                                           | Move rows (see [Moving rows](#moving-rows))                     |
| Ctrl+Enter on a link cell                                     | Open the link (see [Links](#links))                             |

Ctrl is Cmd on a Mac (either works everywhere).

### Header keyboard

Up on the first row moves the keyboard into the header, onto the column's header. The grid keeps the focus on its grid element (the scroller), as for cells: `aria-activedescendant` points at the header cell, which gets the class `gn-header-focused`.

| Keys (in the header)  | Action                                                                                                                                                                                                                                                                                                       |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Left / Right          | The next header on the same row (a group's cell counts once)                                                                                                                                                                                                                                                 |
| Up / Down             | The group above / the row below; Down from a column's header to the rows                                                                                                                                                                                                                                     |
| Home / End            | The first / last column                                                                                                                                                                                                                                                                                      |
| Enter                 | Sort (Shift+Enter adds to the sort); on a collapsible group, open or close                                                                                                                                                                                                                                   |
| Space                 | The select-all checkbox                                                                                                                                                                                                                                                                                      |
| Alt+Down              | The column's filter popup                                                                                                                                                                                                                                                                                    |
| Alt+Right / Alt+Left  | Widen / narrow the column by 10 px (with Shift 50 px), within `minWidth` and `maxWidth`; read out ("Amount, 140 pixels wide"). On a group's cell its columns share the step in proportion to their widths ("Sales, 420 pixels wide"). Right to left the arrows swap. Not on a column with `resizable: false` |
| Shift+F10 or Menu key | The header (or header group) menu                                                                                                                                                                                                                                                                            |
| Escape / Tab          | Back to the rows (Tab then moves as it does there)                                                                                                                                                                                                                                                           |

Down lands on the first row in view (below sticky group rows), in the same column. A click, or any move of the cell focus, leaves the header.

A keyboard resize is the same as a drag: `columnResized` fires (for each column of a group that changed) and the width is kept by `getState`. Its keys are the actions `widenColumn` and `narrowColumn` (see below); Shift with either key is the larger step. Alt+Left is the browser's Back, so the grid keeps it on any header cell.

### Custom keyboard shortcuts

The command keys are named actions. `keyBindings` moves them to other keys or turns them off; the ones left out keep their keys. Moving keys (arrows, Tab, Home / End, PageUp / PageDown), Enter, Escape and Space are not actions.

| Action         | Default keys                             | Does                                                                                         |
| -------------- | ---------------------------------------- | -------------------------------------------------------------------------------------------- |
| `undo`         | `Mod+Z`                                  | Undo                                                                                         |
| `redo`         | `Mod+Y`, `Mod+Shift+Z`                   | Redo                                                                                         |
| `selectAll`    | `Mod+A`                                  | Select every cell (with range selection)                                                     |
| `find`         | `Mod+F`                                  | Open the find bar (with `findBar`)                                                           |
| `replace`      | `Mod+H`                                  | Open find and replace                                                                        |
| `copy`         | `Mod+C`                                  | Copy the range                                                                               |
| `cut`          | `Mod+X`                                  | Cut the range                                                                                |
| `paste`        | `Mod+V`                                  | Paste at the range                                                                           |
| `smartPaste`   | `Mod+Shift+V`                            | Smart paste (with the `smartPaste` option)                                                   |
| `clear`        | `Delete`, `Backspace`                    | Clear the range                                                                              |
| `edit`         | `F2`                                     | Edit the focused cell (Enter and typing too)                                                 |
| `widenColumn`  | `Alt+ArrowRight`, `Alt+Shift+ArrowRight` | On a column header: widen the column (mirrored right to left); on a group header its columns |
| `narrowColumn` | `Alt+ArrowLeft`, `Alt+Shift+ArrowLeft`   | On a column header: narrow the column                                                        |
| `fillDown`     | `Mod+D`                                  | Fill down (in spreadsheet mode only)                                                         |
| `fillRight`    | `Mod+R`                                  | Fill right (in spreadsheet mode only)                                                        |
| `fillSeries`   | none                                     | Fill series over the range, as the fill handle (any mode); e.g. `'Mod+E'`                    |
| `moveRowsUp`   | `Alt+Shift+ArrowUp`                      | Move the focused rows up (with a `rowDrag` column; else the key extends the range)           |
| `moveRowsDown` | `Alt+Shift+ArrowDown`                    | Move the focused rows down (the same)                                                        |
| `openLink`     | `Mod+Enter`                              | Open the focused cell's link (elsewhere the key stays Enter)                                 |
| `groupEarlier` | `Alt+ArrowLeft`                          | On a group panel chip: one place earlier (mirrored right to left)                            |
| `groupLater`   | `Alt+ArrowRight`                         | On a group panel chip: one place later                                                       |
| `ungroup`      | `Delete`, `Backspace`                    | On a group panel chip: ungroup it (Enter and Space on its × too)                             |

```ts
const grid = createGrid(el, {
  columns,
  rowData,
  keyBindings: {
    find: 'Mod+Shift+F', // leave Ctrl+F to the browser
    clear: ['Delete'], // Backspace no longer clears
    paste: null, // no pasting into this grid
  },
});

// your own actions; returns a function that removes the shortcut
const off = grid.registerShortcut(['Mod+S', 'F9'], () => void grid.save());
grid.registerShortcut('Mod+D', () => {
  /* fill down */
});
```

- A combination is modifiers and a key joined with `+`: `Mod` (Ctrl, or Cmd on a Mac), `Ctrl`, `Meta` / `Cmd`, `Alt` / `Option`, `Shift`, then a `KeyboardEvent.key` name in any case (`F`, `Enter`, `Delete`, `ArrowUp`, `F5`, `Space`, `Plus` for `+`). Letters and digits also match by their place on the keyboard, so `Alt+A` works on a Mac, where Alt+A types "å".
- Modifiers match exactly: `Mod+Z` does not fire on Ctrl+Shift+Z or Ctrl+Alt+Z. A combination that cannot be read is skipped with a console warning.
- A key works while the grid itself has the keyboard: not inside an editor, the find bar or a menu. `registerShortcut` keys are tried first (the newest first), after `cellKeyDown` handlers, and also on an empty grid. The key's default is prevented unless the handler returns false, which leaves the key to the grid.
- `registerShortcut(keys, handler, { inEditors: true })` also fires while a cell editor (cell or full-row editing) or the find bar has the keyboard, before their own keys: `Mod+S` can save without leaving the cell first. The editor stays open; read `grid.isEditing` and call `grid.stopEditing()` in the handler to commit first. Returning false leaves the key to the editor. Not in menus, the filter popup, the filter builder, the note editor or the row form.
- Copy, cut and paste on their own keys (`Mod+C`, `Mod+X`, `Mod+V`) go through the browser's clipboard events, as before. Moved to other keys they use the clipboard API (`copySelection`, `pasteFromClipboard`), and the old keys stop copying in the grid. Turned off, the grid also ignores the browser's Copy / Paste menu.
- `keyBindings` can change with `setOptions`. `DEFAULT_KEY_BINDINGS` holds the defaults; the `KeyAction`, `KeyBindings`, `KeyCombo`, `ShortcutHandler` and `ShortcutOptions` types are exported.

## Tooltips

```ts
createGrid(el, {
  defaultColumn: { tooltip: 'overflow' }, // full text of any cut-off cell
  columns: [
    { field: 'name', headerTooltip: 'Customer name' },
    { field: 'note', tooltip: true },
    { colId: 'amount', tooltip: (p) => `${p.row.qty} × ${p.row.price}` },
  ],
});
```

- A tooltip shows after `tooltipDelay` (500 ms) of hover, and at once when the pointer moves on to the next cell. It hides on mouse down, scroll, editing and when the pointer leaves the grid.
- Headers show `headerTooltip`, or their text when it is cut off.
- Validation messages show as a red tooltip on hover, and when the keyboard focus reaches the invalid cell. Invalid cells have `aria-invalid="true"`, and the cell under a tooltip points to it with `aria-describedby`.
- Tooltips are plain text (set with `textContent`). Theme them with `--gn-tooltip-bg`, `--gn-tooltip-fg` and `--gn-tooltip-error-bg`, or the `.gn-tooltip` class.
- A cell with a [note](#cell-notes) shows the note (class `gn-tooltip-note`) instead of its `tooltip`. A validation message wins over both.

## Data types and hidden rows

**Type inference.** With `inferTypes: true`, a column without `type` looks at its values in the first 20 rows (`inferTypes: 50` looks at 50) and becomes `number` (finite numbers), `boolean`, `date` (`Date` objects or ISO date strings such as `2024-05-01` or `2024-05-01T10:30`) or stays `text`. Every non-blank value must agree; one that does not makes the column `text`. The column then gets the matching editor, filter, alignment, format and export cell type, as if `type` were set. Strings of digits stay text: the data is never converted.

- Worked out again when the rows (`setRowData`) or the columns change, and when `inferTypes` changes with `setOptions`, so rows loaded later still count.
- A column with `type`, `options`, `lookup`, `formula` or `formulas` is left alone. With a `dataSource` there are no rows to look at: set `type`.
- `grid.getColumnType(colId)` tells what a column ended up with.

```ts
createGrid(el, {
  inferTypes: true,
  columns: [{ field: 'code' }, { field: 'qty' }, { field: 'shipped' }, { field: 'eta' }],
  rowData: [{ code: 'SO-1', qty: 3, shipped: false, eta: '2025-03-01' }],
});
grid.getColumnType('qty'); // 'number'
```

**Hidden rows.** `grid.hideRows(ids)` takes rows out of the view without filtering them; `showRows(ids)` brings them back, `showRows()` brings back all. It is not a filter: the filter model, the filter indicators and the saved state do not change, and clearing the filters does not show the rows. Hidden rows stay in the data, `getRowData()` and the changes (`getChanges`, `save`). They are left out of `getDisplayedRows()`, selection, the row numbers and the totals, like filtered rows; a hidden tree parent hides its children, and a group whose rows are all hidden goes away.

- Exports leave them out; `includeHiddenRows: true` (CSV, Excel, print, PDF) puts them back in their place. The footer totals stay those of the rows shown.
- Event `hiddenRowsChanged` with `rowIds` (every hidden row now). `getHiddenRows()`, `isRowHidden(id)`. Ids of rows that are gone after `setRowData` are forgotten. Unknown ids are skipped.
- Not saved by `getState()`, and only for rows in the grid (not with a `dataSource`).

```ts
grid.hideRows(grid.getSelectedNodes().map((n) => n.id));
grid.showRows(); // all back
```

## Tree totals

With `treeData: { aggregateParents: true }`, a parent row shows, in every column with `aggregate`, the total of the leaf rows below it instead of its own value, like a cost breakdown:

```ts
createGrid(el, {
  columns: [
    { field: 'name', tree: true },
    { field: 'cost', type: 'number', aggregate: 'sum' },
  ],
  rowData,
  treeData: { aggregateParents: true },
});
```

- Only leaf rows that pass the filters count; the footer totals the leaf rows once.
- Those parent cells are read-only and styled like totals (`.gn-cell-aggregate`). Editing a leaf updates every parent above it.
- Sorting, copy, export and the status bar use the totals; `node.aggregates` holds them.

## Sticky group rows

With `stickyGroupRows: true`, while the rows of an open group scroll under the header, the group's row stays pinned there, with the rows of its parent groups stacked above it, so you always see which group (and which branch of a tree) the rows in view belong to. It works with `groupBy`, tree data and groups from a `dataSource`.

- When a group ends, the next group's row pushes its row up and takes its place.
- Click a sticky row to collapse its group; the body first scrolls so the real group row sits where the sticky one was. From the keyboard, Alt+Up goes to the group row of the focused row (again for the group above it), and Left closes it.
- The sticky rows are drawn copies over the body (`.gn-sticky-groups`, hidden from screen readers: the real rows stay in the grid). Keyboard moves and `ensureVisible` keep the focused row below them.
- Off by default.

## Total rows

The footer (`footer`, on when a column has `aggregate`) totals every row that passes the filters and stays above the bottom edge; group rows show their group's totals. Two options put totals in rows of their own instead:

```ts
createGrid(el, {
  columns: [
    { field: 'region' },
    { field: 'product' },
    { field: 'amount', type: 'number', aggregate: 'sum' },
  ],
  rowData,
  groupBy: ['region'],
  groupTotalRow: 'bottom', // "Total North" under North's rows
  grandTotalRow: 'bottom', // "Grand total" as the last row
});
```

- `groupTotalRow: 'bottom'`: each open group gets a total row after its rows (after its subgroups when groups nest), labelled `localeText.groupTotal` (`'Total {group}'`). While a group is open its own row leaves the total cells empty; closed, it shows them again and has no total row. `'top'`, the default, keeps the totals in the group row only.
- `grandTotalRow: 'top' | 'bottom'`: one row with the totals of every row that passes the filters, first or last in the list, scrolling with the rows, labelled `localeText.grandTotal`. `'pinnedBottom'` is the footer. Unless `footer` is set as well, the footer shows only for `'pinnedBottom'`.
- Total rows are not data rows: `node.total` is `'group'` or `'grand'`, `node.group` holds the label and the totals (`node.parent` is the group of a group total), and they cannot be edited, selected, opened or dragged. They are left out of `getDisplayedRows()`, but are rows on screen (`getNodeAt`, keyboard, pages).
- They follow edits, filters and transactions like the footer. Export (Excel, print, PDF, and CSV with `includeGroupRows: true`) writes them with their labels and totals; copy gives their label, as for group rows.
- With a `dataSource`, `grandTotalRow` shows the server's `totals`, and each open group's total row shows the totals the server sent on that group's row (its `aggregate` columns). The total row sits after the group's rows even before they load. Not with a server pivot.
- Classes: `gn-row-total` with `gn-row-group-total` or `gn-row-grand-total`, and `gn-cell-total` on their cells.

## Lazy tree children

A tree too big to send at once can load each row's children when it opens. In memory, give `treeData.getChildren`; with a `dataSource`, the data source gets the open row's id as `parentId`. Either way `isParent` says which rows can open before their children are known.

```ts
// rows in memory, children fetched on demand
createGrid(el, {
  columns: [
    { field: 'name', tree: true },
    { field: 'size', type: 'number' },
  ],
  rowData: await fetchTop(),
  getRowId: (r) => r.id,
  treeData: {
    isParent: (r) => r.hasChildren,
    getChildren: (parent, { signal }) =>
      fetch(`/api/folders/${parent.id}/children`, { signal }).then((r) => r.json()),
  },
});

// a data source: one request per open row and block, like a group level
createGrid(el, {
  columns,
  getRowId: (r) => r.id,
  treeData: { isParent: (r) => r.hasChildren },
  dataSource: {
    async getRows({ parentId, startRow, endRow, sort, filter }) {
      const { rows, total } = await api.children(parentId ?? null, {
        startRow,
        endRow,
        sort,
        filter,
      });
      return { rows, rowCount: total };
    },
  },
});
```

- **In memory** (`getChildren`): opening a row with `isParent` true and no children calls it once; a loading row (grey bars, `aria-busy` on the parent) shows until it resolves. The rows become the row's children with their own `isParent`, so they open the same way. Closing and opening again does not ask again. A row whose children come back empty becomes a leaf.
- On failure the parent shows an error row, "Could not load the rows" with a **Retry** button (Enter on the row does the same), and `childrenLoadError` fires. `childrenLoaded` fires with the new nodes. `node.childrenState` is `'loading'`, `'error'` or `'loaded'`.
- The children are the server's rows: no row state (I/U/D), no undo step, as with `applyTransaction`. The user can still edit, add and delete them as usual. Rows open by default (`defaultExpanded`) or restored open load as soon as they show.
- `expandAll()` opens every row that `isParent` says can open and loads its children; rows that arrive after it open and load too, until `collapseAll()` or new data. In memory that loads the whole tree, one request per parent; with a `dataSource` only the blocks in view load, as for any open row. `collapseAll()` closes them all (loaded children are kept).
- Filters and sort work on the rows loaded so far, as for any tree.
- **With a `dataSource`** (`treeData.isParent`, no `groupBy`): each open row's children load in blocks of `serverBlockSize` with `parentId` set (and the sort and filters), the top level without it. `getChildCount(row)` can size a level before it loads. `rowsLoaded` and `rowsLoadError` carry `parentId`. Open rows stay open across a new sort or filter, and are part of the saved state.
- `refreshChildren(id)` loads a row's children again (in memory, it opens the row; with a data source, it reloads that level and forgets the levels below it, also for a group row's id).
- Texts are `childrenLoadError` and `childrenRetry` in `localeText`; classes `gn-children-error`, `gn-children-retry`.

## Group panel

`groupPanel: true` puts a bar above the header. Drag a column header onto it to group rows by that column; grouped columns show there as chips in order (`Region › Product`). Drag a chip along the bar to change the order, or off the bar (or press ×) to ungroup. The bar follows `setGroupBy` and is hidden for tree data and in pivot mode. Its text is `groupPanelEmpty` in `localeText`.

**Keyboard.** The header menu's **Group by** / **Ungroup** item (Shift+F10 on a header) does what dragging a header onto the bar does. The bar is a toolbar (`role="toolbar"`) with one Tab stop: the × of a chip, the last one used or else the first. Left / Right move between the chips (Home / End to the first and last), Delete or Backspace (or Enter / Space on the ×) ungroup, Alt+Left / Alt+Right move the chip one place earlier or later; right to left the arrows swap. The keyboard stays on the chips (the next one after an ungroup, the rows after the last), each × carries `aria-keyshortcuts`, and the grid's live region reads the new grouping ("Grouped by Product, Region"). The keys are the actions `ungroup`, `groupEarlier` and `groupLater` (see [Custom keyboard shortcuts](#custom-keyboard-shortcuts)).

## Row animation

`animateRows: true` makes rows slide (300 ms) from where they were to where they land after a sort, a filter (column filters, the filter row, the quick filter, the filter builder), opening or closing a group or tree row, moving rows (drag or `moveRows`), adding or removing rows, and `setRowData`. Rows are matched by id, so `getRowId` keeps the animation right when the data is replaced.

- Only rows that were on screen before the change move. A row that comes from outside the viewport, or a new row, appears in its place without moving. After a push that moves rows (`applyTransaction` into a sorted column) the rows that stay in view keep their elements and slide.
- It uses the Web Animations API on the row elements (`transform`), so a scroll or a click during the slide is not blocked. Detail panels, the range outline and sticky group rows take their new place at once.
- Nothing moves when the system asks for reduced motion (`prefers-reduced-motion: reduce`).
- Off by default.

## Cell flash

`flashChanges: true` makes a cell light up for a moment when its value changes, whatever changed it (typing, paste, fill, undo, `setValue`, `updateRow`): green when a number went up, red when it went down, the accent color otherwise. `flash` on a column turns it on or off for that column; `flashDuration` sets the time (default 1000 ms).

```ts
createGrid(el, { columns, rowData, flashChanges: true });
grid.flashCells({ rows: [7], columns: ['price'] }); // flash on demand
```

A cell that scrolls out and back while it flashes continues where it was. Colors are `--gn-flash-up`, `--gn-flash-down` and `--gn-flash-change`.

## Loading overlay

Show that rows are on their way while your own code fetches them:

```ts
const grid = createGrid(el, { columns, rowData: [], loading: true });
grid.setRowData(await fetchOrders());
grid.setLoading(false);

grid.setLoading('Refreshing prices…'); // a text of its own instead of `localeText.loading`
```

- The overlay covers the body only, so the header (sort, resize, filter) stays usable. It takes the mouse over the body; the keyboard still works.
- The grid gets `aria-busy="true"` and the text is a `role="status"` region, so screen readers announce it. The "No rows to show" message waits until loading is off.
- `setOptions({ loading })` does the same as `setLoading`; `isLoading` says whether it shows. With a `dataSource` the grid shows its own loading rows; this overlay is for data you load yourself.
- Style it with `.gn-loading`, `.gn-loading-spinner` and `.gn-loading-text`.

## Moving rows

Give a column `rowDrag: true` and its cells get a handle. Drag a row by it: a line shows where the row goes. With tree data, dropping on the middle of a row moves the dragged rows into it, as its last children. Dragging a selected row takes every selected row along. Esc cancels.

```ts
createGrid(el, {
  columns: [{ field: 'name', tree: true, rowDrag: true }, { field: 'budget' }],
  rowData,
  treeData: { parentIdField: 'parentId' },
});
grid.on('beforeRowMove', (e) => e.target.data.locked && e.cancel());
grid.on('rowsMoved', (e) => console.log(e.nodes.length, e.position, e.target.id));
grid.moveRows([7, 8], 3, 'inside'); // the same from code
```

- Moves can be undone (Ctrl+Z). With nested data the parent's `children` array changes; with `parentIdField` the moved rows' parent field changes and they count as changed rows, so `save()` sends them.
- Rows move in the data's own order, so there is no handle while the grid is sorted or grouped, or when rows come from a `dataSource`.
- A row cannot go inside itself or one of its own children.
- **Keyboard:** Alt+Shift+Up / Down move the focused row one place up or down, past the next sibling in view, as a drag would (undoable, `beforeRowMove` and `rowsMoved` fire). When the focused row is selected the selected rows go with it, else the rows of the range it is in; with tree data only the focused row's siblings move, so rows keep their level (drag, or `moveRows(…, 'inside')`, changes it). The focus and the range follow the rows, and the move is read out ("Row moved to position 3 of 8", `announceRowMoved` / `announceRowsMoved`). The keys work when a column has `rowDrag` and rows can move (not sorted, grouped or from a `dataSource`); elsewhere Alt+Shift+Up / Down extend the range as before. They are the actions `moveRowsUp` and `moveRowsDown`; `grid.moveFocusedRows('up' | 'down' | 'top' | 'bottom')` does the same from code (`top` / `bottom`: before the first or after the last sibling in view).
- **Without a drag:** a right click on a row's handle opens a menu with **Move up**, **Move down**, **Move to top** and **Move to bottom** (ids `moveRowUp`, `moveRowDown`, `moveRowToTop`, `moveRowToBottom`), which move the row (with the selected rows, or the range's rows, as the keys do) and read the move out; items that cannot move are disabled. The same items join the cell menu where the grid shows one (`notes`, `userFormatting`, spreadsheet mode) and the row-number menu of spreadsheet mode. Only where the keys work: a column has `rowDrag` and rows can move. A right click elsewhere in a row is left as it was. Texts: `menuMoveRowUp`, `menuMoveRowDown`, `menuMoveRowToTop`, `menuMoveRowToBottom`. In spreadsheet mode a move does not rewrite the references to the rows (as a drag does not).

### Dragging rows to another grid

`grid.addRowDropTarget(otherGrid)` lets rows dragged by their handle land in another grid, where a line shows the place. They move: the other grid adds them (`rowsAdded`, tracked as new rows) and this grid deletes them as `deleteRows` does (shown struck through until saved, unless `hideDeletedRows`). With `{ copy: true }` they are copied instead. Call it on both grids to drag both ways.

```ts
const stop = backlog.addRowDropTarget(plan);
backlog.addRowDropTarget(trashElement, { onDrop: ({ rows }) => archive(rows) });
```

- An element target only gets `onDrop({ rows, nodes, event })`; the rows stay.
- The target grid gets copies of the row objects, so the two grids never share one. Ids come from its own `getRowId`: avoid ids that are already there.
- A sorted, grouped or server-side grid shows the handles when it has a drop target, but only the other grid can take the rows. A target grid that is sorted or grouped adds them at the end.
- The target under the pointer gets the `gn-row-drop-over` class.

## Column widths

A column is `width` pixels wide (default `120`), between `minWidth` (`40`) and `maxWidth` (`2000`).

- **`fitColumns`** (default `true`): when the columns are narrower than the grid, the scrolling data columns grow to fill it, each in proportion to its `width`, and follow the grid as it is resized. They never shrink below `width`; a set wider than the grid scrolls sideways. Turn it off with `fitColumns: false` to keep the widths as given.
- **`flex`**: a share of the free width, like CSS `flex-grow`. When any column has `flex`, only the flex columns grow and `fitColumns` does nothing.
- Pinned columns, special columns (row number, checkbox, status) and any column whose width was set by dragging, `setColumnWidth`, autosize or saved state keep that width; the other columns fit around them.
- `getState()` saves the width a column asked for, not the width it grew to.
- **Without a drag:** Alt+Right / Alt+Left on a header (see [Header keyboard](#header-keyboard)), or the header menu's **Column width…**: a dialog (`role="dialog"`, named `columnWidthTitle`) with a number field (`columnWidthInput`) whose `min` / `max` are the column's `minWidth` / `maxWidth`, described by the range (`columnWidthRange`, or `columnWidthMin` when there is no maximum). Enter or OK sets the width, brought within the limits, as `setColumnWidth` does (`columnResized`), and reads it out (`announceColumnWidth`); a field that is not a number stays open marked `aria-invalid`. Tab stays inside the dialog; Escape, Cancel (`columnWidthCancel`) or a click outside closes it without a change, and the focus goes back to the grid. OK is `columnWidthApply`. Style: `.gn-width-dialog`.

## Collapsible column groups

A header group whose children say when they show gets an expand / collapse button (a chevron) in its header, as in a pivot of years and quarters:

```ts
columns: [
  {
    header: '2026',
    groupId: 'y2026',
    openByDefault: false,
    children: [
      { field: 'total', header: 'Total', columnGroupShow: 'closed' }, // only while closed
      { field: 'q1', header: 'Q1', columnGroupShow: 'open' }, // only while open
      { field: 'q2', header: 'Q2', columnGroupShow: 'open' },
      { field: 'target', header: 'Target' }, // always
    ],
  },
];
```

- A group is closed at start unless it has `openByDefault: true`. Groups without `columnGroupShow` children are not collapsible and behave as before.
- `grid.setColumnGroupOpened('y2026', true)` opens it, `isColumnGroupOpened(id)` reads it (undefined for an unknown or plain group). The id is `groupId`, else the header, with `_1`, `_2`… added when two groups share a header.
- The `columnGroupOpened` event (`{ groupId, opened }`) fires on each change. The open state is part of the saved state (`columnGroups`) and is kept when the columns are set again.
- Nested groups collapse level by level: a group can itself have `columnGroupShow`.
- Columns of a closed group are left out like hidden columns (not drawn, not exported) but are not `hidden`: `getColumns()` lists them after the shown ones.
- The button's label is `localeText.columnGroupExpand` / `columnGroupCollapse` (`{group}` is the header).
- From the keyboard: Up into the header, Up again onto the group, Enter opens or closes it (see [Header keyboard](#header-keyboard)).

## Header height

Each header row (every level of header groups, then the column headers) is `headerHeight` tall (default `38`) and its text stays on one line, cut off with an ellipsis.

- `wrapHeaderText: true` on a column or a group lets its text wrap onto more lines inside that height.
- `autoHeaderHeight: true` (implies `wrapHeaderText`) grows the row to fit: a group row fits its tallest such group, the column header row fits its tallest such column, and every header in the row takes the row's height. A row never gets shorter than `headerHeight`. Heights are measured again when columns are resized, shown or hidden.
- Set either in `defaultColumn` to apply it to every column and every group.
- The filter row, pinned rows and the body move down with the header.

```ts
columns: [
  { header: 'Shipment', autoHeaderHeight: true, children: [{ field: 'code' }, { field: 'eta' }] },
  { field: 'weight', header: 'Gross weight in kilograms', width: 110, autoHeaderHeight: true },
];
```

## Row heights

Every row is `rowHeight` tall unless you say otherwise:

- `getRowHeight: ({ data }) => (data.important ? 56 : undefined)` picks a height per row. It runs again when the data changes.
- `grid.setRowHeight(id, 80)` sets one row's height; `null` takes it back.
- A column with `autoHeight: true` grows each row to fit its content: long text wraps (`wrapText`) and rich content keeps its own height. Rows are measured as they come into view, so the scrollbar settles as you scroll. Call `resetRowHeights()` when content changed size without the grid knowing (fonts or images loaded late).

```ts
columns: [{ field: 'code' }, { field: 'note', width: 320, autoHeight: true }];
```

## Master–detail

`detailRenderer` turns rows into master rows: a toggle in the first data column (or the column with `detailToggle`) opens a panel under the row. The panel spans the visible width and holds whatever you return: an element, `{ html }`, `{ mount }` or a React / Vue component in the wrappers. Another grid works:

```ts
createGrid(el, {
  columns,
  rowData: orders,
  isRowMaster: (order) => order.lines.length > 0,
  detailHeight: 'auto', // or a number, or ({ data }) => number
  detailRenderer: ({ data }) => ({
    mount: (host) => {
      const lines = createGrid(host, { columns: lineColumns, rowData: data.lines });
      return () => lines.destroy();
    },
  }),
});
```

- Open and close with the toggle, → and ← on the toggle column, or `setDetailOpen(id, open)` / `setAllDetailsOpen(open)`. `rowDetailToggled` tells you.
- A panel stays while its row is in view, even when the row is redrawn after an edit; it is thrown away (and `mount`'s cleanup runs) when the row scrolls out or closes.
- Clicks and keys inside a panel belong to its content, not to the outer grid.
- Open panels are part of the grid state (`details`), so `getState` / `persistState` keep them.
- Style the panels with `.gn-detail` (padding is on `.gn-detail-inner`).

## Responsive columns

`responsive: true` fits the columns to narrow grids instead of scrolling sideways: when they do
not fit, columns hide one by one, and a **+** column at the left opens a panel under the row with
the hidden columns' names and values.

```ts
createGrid(el, {
  responsive: true,
  columns: [
    { field: 'name', width: 200 },
    { field: 'email', width: 220, hidingPriority: 2 },
    { field: 'phone', width: 140, hidingPriority: 1 }, // hides first
    { field: 'total', width: 100, type: 'number' }, // no priority: stays
  ],
});
```

- Columns are measured at the width they ask for (`width`, or the width set by hand), before
  `fitColumns` grows the ones left to fill the grid.
- With a `hidingPriority` on some column, only those columns hide, lowest first (on a tie, the
  later column first). Without any, the scrolling (not pinned) data columns hide from the last
  one.
- The column with the tree or group toggles never hides, and one data column always stays.
- It follows the grid's width: resizing the window shows columns again as room comes back.
  Columns the user hid stay hidden; the grid's own hiding is not part of `getState()` and does
  not change `getColumns()`.
- Open with a click on +, or with the + cell focused: Enter, Space or →; close with Enter, Space
  or ←. `rowDetailToggled` fires. The values show as the cells would (formatter, renderer,
  check box) and follow edits; they are not edited there.
- The quick filter and the exports (CSV, Excel, PDF, print) still include the hidden columns;
  copy takes the cells on screen.
- With `detailRenderer` too, the + opens both: the hidden values first, then the detail content
  (at its `detailHeight`).
- `grid.getResponsiveHidden()` → ids of the hidden columns; the `responsiveColumnsChanged` event
  (`hidden`) fires when they change.
- Texts: `localeText.responsiveExpand` / `responsiveCollapse` (the button's name) and
  `responsiveDetailLabel` (the panel's). Restyle with `.gn-expand-toggle`, `.gn-responsive-detail`,
  `.gn-responsive-label` and `.gn-responsive-value`.

## List view

`listView` shows each row as a card drawn by your renderer instead of a row of cells, for phones
and narrow panels (MUI X calls it list view). The grid keeps everything else: sort, filters, the
quick filter, grouping and tree data (group rows keep their toggle), selection (click, the
checkbox column, Shift and Ctrl), the keyboard (↑ ↓ move between cards), pagination and virtual
scrolling.

```ts
createGrid(el, {
  columns,
  rowData: orders,
  toolbar: ['search', 'spacer', 'columns', 'export'], // the header is gone: sort and filter here
  listView: {
    breakpoint: 600, // cards below 600 px, the table from 600 px; leave out for cards always
    rowHeight: 88, // or 'auto' to fit each card
    renderer: ({ data }) => ({
      html: `<b>${escape(data.customer)}</b><br>${escape(data.code)} · ${data.qty} pcs`,
    }),
  },
});
```

- `renderer({ data, node, rowIndex, api })` returns an element, `{ html }`, `{ mount }` (a
  framework component; React and Vue wrappers take components) or text. `{ html }` is not
  sanitized.
- `rowHeight` defaults to three table rows (102 px at the default `rowHeight`); `'auto'` measures
  each card as it comes into view. Group rows keep the table's row height.
- The breakpoint is compared with the grid's own width, so a grid in a narrow side panel switches
  too. The `listViewChanged` event (`active`) and `grid.isListView()` tell which is shown.
- The header, filter row and footer are hidden while cards show; the checkbox column stays. Use
  the [toolbar](#toolbar), the side panel or the API for sort and filters. Cells are not edited
  in a card (use `openRowForm`).
- Exports, the quick filter and `getColumns()` still work on the columns.
- Restyle with `.gn-list-view` (on the root) and `.gn-cell-list` (each card's cell).

## Find and replace

Ctrl+F opens a find bar over the grid, Ctrl+H the same with a replace field. Matching cells are highlighted and the current one is focused; Enter and Shift+Enter move between matches, Esc closes. The search covers every displayed row (all pages), by the text the cells show. Turn it off with `findBar: false`.

```ts
const matches = grid.find('hanoi', { matchCase: false, wholeCell: false });
grid.findNext(); // or findNext(-1)
grid.replace('Ha Noi', { all: true }); // only editable cells change; undo restores them
```

Replacements go through `beforeCellValueChange` with `source: 'replace'`.

## Excel export

`exportExcel(opts)` downloads the rows as an `.xlsx` file (`getExcelBytes(opts)` returns the bytes): header groups, group rows as an outline, totals, and the columns' number and date formats. [Cell notes](#cell-notes) become Excel notes and [cell formats](#cell-formats) become cell styles.

```ts
import { exportWorkbook } from 'gridnova';

// one file, one sheet per grid
exportWorkbook(
  [
    { grid: orders, sheetName: 'Orders' },
    { grid: lines, sheetName: 'Lines', options: { columns: ['sku', 'qty'] } },
  ],
  { fileName: 'order-2026-001' },
);
```

| Function or method                      | Returns               |                                                                                                   |
| --------------------------------------- | --------------------- | ------------------------------------------------------------------------------------------------- |
| `exportWorkbook(sheets, { fileName? })` | `Promise<void>`       | Downloads one `.xlsx` with each `{ grid, sheetName?, options? }` as a sheet, in order.            |
| `getWorkbookBytes(sheets)`              | `Uint8Array`          | The same file as bytes, e.g. to upload it. Image cells keep their address.                        |
| `getWorkbookBytesAsync(sheets)`         | `Promise<Uint8Array>` | The same, with the pictures of `includeImages` loaded.                                            |
| `grid.getExcelBytesAsync(opts)`         | `Promise<Uint8Array>` | `getExcelBytes` with the pictures of `includeImages` loaded.                                      |
| `grid.getExcelSheet(opts)`              | `XlsxSheet`           | The sheet `exportExcel` would write, as data. `getExcelSheetAsync` loads its pictures.            |
| `buildWorkbook(sheets: XlsxSheet[])`    | `Uint8Array`          | Any sheets, yours or from `getExcelSheet`, in one file. `buildXlsx(sheet)` is the one-sheet form. |

`exportExcel` and `exportWorkbook` return a promise: without `includeImages` the download has started before they return, as before; with it, once the pictures are loaded.

| Export option         | Default    |                                                                                                                                                                                                                                                |
| --------------------- | ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `includeNotes`        | `true`     | Cell notes as Excel notes (shown on hover in Excel).                                                                                                                                                                                           |
| `includeCellFormats`  | `true`     | Cell formats as cell styles: bold, italic, underline, text color, fill, alignment, number format, borders (diagonal ones too), gradient fills, font name and size. The column's number or date format stays for cells without their own.       |
| `includeCellStyles`   | `false`    | What code gives cells: `conditionalFormats` (styles, color scales, the built-in `gn-cf-*` classes), `cellStyle` and the built-in classes in `cellClass`, as cell styles. In the grid's order: rules, then the user's format, then `cellStyle`. |
| `conditionalFormats`  | `'styles'` | `'rules'` writes the columns' `conditionalFormats` Excel can work out as Excel conditional formatting, and `renderer: 'bar'` columns as data bars, so a value changed in Excel gets its new look. See below.                                   |
| `includeDropdowns`    | `false`    | A dropdown of the option labels on columns with a fixed `options` list (`type: 'select'`, `editor: 'select'` or `'combo'`). A combo column also takes other text.                                                                              |
| `freezePinnedColumns` | `false`    | Freezes the columns pinned left, beside the frozen header rows, and the grid's frozen rows (`freeze.rows`, not with `onlySelected`) under them.                                                                                                |
| `includeImages`       | `false`    | Pictures of `renderer: 'image'` columns in their cells, sized by the column's `image.width` / `image.height` or the row height. Only the async functions and the downloads place them.                                                         |
| `formulas`            | `'cells'`  | Which formulas go in as Excel formulas: `'cells'` those typed into `formulas` columns, `'columns'` also each column `formula` (in every cell of the column), `'values'` results only. See below.                                               |
| `subtotals`           | `false`    | `true`: group rows, total rows and the footer get `SUBTOTAL` formulas over their rows, by the column's `aggregate`. See below.                                                                                                                 |
| `loadImage`           | `fetch`    | `(src) => Promise<Uint8Array \| ArrayBuffer \| Blob \| null>`: gets a picture's bytes, e.g. with headers, from a cache, or for other sites without CORS.                                                                                       |

- Sheet names lose the characters Excel does not allow (`[]*?/\:`), are cut to 31 characters and made unique (`Orders`, `Orders (2)`). Without `sheetName` a sheet is `Sheet1`, `Sheet2`, ...
- The sheets share one style part, so the same format is written once.
- Header groups are merged across their columns; a column header outside a group (or under fewer groups) is merged down over the header rows, as the grid draws it.
- Row spans (`rowSpan`) and [merged cells](#merge-cells) are written as Excel merges, as the grid shows them: an area stops at a group row, at its pinned side's edge and where the exported `columns` leave the grid's order. The cells it covers are written blank, without notes, formats or pictures. An area over cells already merged is left out, as Excel refuses overlapping merges.
- Colors go into the file when they are `#rgb`, `#rrggbb` or `rgb()`; other CSS colors (names, `hsl()`, variables) are left out of the file. The menu's colors are all hex.
- [Rich text](#rich-text) is written as an inline string of runs: every run gets a whole font: its look over the cell's format (what it leaves out is the cell's). With `formatted`, or in a column with a `formatter` or labels, the cell holds its text.
- With `includeCellStyles`, only what Excel cells hold goes in: text and fill colors Excel can read (above), bold, italic, underline and alignment. Other classes in `cellClass`, borders, fonts and sizes are left out. Rules are worked out once, at export: the file holds their result, so a value changed in Excel keeps its old color, unless `conditionalFormats: 'rules'` writes them as Excel rules.
- With `conditionalFormats: 'rules'`, a column's rules become Excel conditional formatting over its data cells (group and total rows left out): comparisons and `between` on numbers and dates (dates by day for `equals`), `blank` / `notBlank`, text `contains`, `notContains`, `startsWith`, `endsWith`, `equals` (case ignored, as in the grid), row `formula`s Excel can read (see `formulas` above), color scales, and data bars for `renderer: 'bar'`. A comparison Excel would pass on an empty cell (Excel reads it as 0) is written as a formula that skips empty cells. The look is bold, italic, underline, text and fill colors; conditional formatting cannot align. The grid's last rule gets Excel's first priority, so it wins where rules disagree, as in the grid; in Excel a rule's look also wins over the cell's own format, where in the grid the user's format wins. A column with a rule Excel cannot hold (`when`, `stop` before another rule, `in`, `and` / `or` conditions, a formula with a function Excel lacks) is written as a whole as static styles of `includeCellStyles`.
- A dropdown list is written in its rule when it is short (255 characters, no comma or quote in an item); longer lists go to a hidden sheet `Lists` (`Lists (2)` if that name is taken). The dropdown covers the column from the first data row down, so new rows typed in Excel get it too. Lists that depend on the row (`options` functions, `lookup`) and multi-select columns get none.
- Formulas are written with their result, which Excel shows until it works them out again (the file asks for that on opening). Addresses point to where the cells went in the file: past the header rows, to the exported columns and to the rows as sorted, filtered and grouped (`=B1*C1` in the first data row under two header rows becomes `B3*C3`, or `A3*B3` when column A is not exported). Field names become the cell of the row (`=qty*price` → `B5*C5`), `AND` / `OR` words become functions, `==` / `!=` become `=` / `<>`. With `exportWorkbook`, `Sheet2!B3` points to that grid's sheet by its name in the file.
- A formula keeps only its value when Excel could not work it out the same way: a cell, column or sheet that is not in the file; a range whose rows are not side by side in the file (sorting or grouping split them); a name the file cannot define (below); a function Excel lacks or reads differently (`COALESCE`, `ERROR.TYPE`, `ROW()`, `COLUMN()`, the ones you register; the full list is under [Function reference](#function-reference)); an `INDIRECT` whose text is not a constant A1 address (the file's cells are not the grid's), an `OFFSET` that could move over rows or columns the file holds in another order; a spilling result whose cells are not side by side in the file. Formulas are not written with `formatted`, in pivot mode, from a server data source, or in columns that show labels or a `formatter`'s text. Operators on ranges inside a function (`SUM(B1:B3*C1:C3)`) are written as one-cell array formulas, which every Excel version reads alike. A formula whose result is a day (`DATE`, `EDATE`) is written as Excel's serial number with a date format, in any column. A `FILTER` without its third argument is written with `NA()` there: the grid gives `#N/A` when no row is kept (as Google Sheets does), Excel and LibreOffice `#CALC!`.
- **Named ranges** ([`names`](#named-ranges), and a workbook's shared names) become the file's defined names, so `=qty*Rate` is written `B2*Rate` and `SUM(Prices)` stays as it is. A definition is written with absolute references to where its cells went (`Prices: 'C1:C20'` → `'Sheet1'!$C$2:$C$21`); a grid's own names are names of its sheet, a workbook's names are names of the file (one per sheet when the same text means other cells on each sheet, as `A1` does). A name whose definition the file cannot hold (a field of the row, rows not side by side, another name that cannot be written) or whose spelling Excel reads as a reference (`R`, `C`, `R2C3`) is left out, and formulas using it keep their value. A column or field of the same spelling wins over a name, as in the grid.
- **Spilling formulas** (`=SEQUENCE(3, 2)`, `=SORT(B1:B9)`, `=B1:B3*2`, a range name used cell by cell) are written as Excel 365 dynamic arrays: the formula in its cell over the range it spilled into, with the cell metadata and `xl/metadata.xml` part Excel 365 writes and its prefixes (`_xlfn.UNIQUE`, `_xlfn.SEQUENCE`, `_xlfn._xlws.SORT`, `_xlfn._xlws.FILTER`); the spilled cells hold the grid's values. A formula that calls such a function inside another (`SUM(UNIQUE(B1:B9))`) is dynamic over its own cell. Excel 2019 and older read an array formula over the same range, with the same values. When the spilled cells are not side by side in the file (a column of the spill not exported, rows sorted apart) the formula keeps its value; `UNIQUE` and `SORT` with Excel's extra `by_col` arguments are not written. `LET`, `LAMBDA`, the functions that call one and the array functions (`TAKE`, `VSTACK`, `TEXTSPLIT`, …) exist only in Excel 2021 and 365, so they are written the same way, with `_xlfn.` and with `_xlpm.` before `LET` names and `LAMBDA` parameters (`_xlfn.LET(_xlpm.x,A2,_xlpm.x*2)`); a name holding a `LAMBDA` is written as a defined name and called by it (`Tax(B2)`). `INDIRECT("B3")` is written with its text moved to where the cell went (`INDIRECT("B4")` under one header row).
- **`subtotals: true`** gives group rows, total rows (`groupTotalRow`, `grandTotalRow`) and the footer `SUBTOTAL` formulas over the rows they total, by the column's `aggregate`: sum 9, avg 1, min 5, max 4, count 3 (`COUNTA`). Inner groups are written first: an outer group's range runs over its inner group rows, which `SUBTOTAL` skips. A cell keeps its value where Excel would not give the grid's total from the cells in the file: a collapsed group (its rows are not in the file), deleted rows, text the grid read as numbers, a `count` over empty cells (the grid counts rows, `COUNTA` filled cells), `min` / `max` of no numbers, your own aggregates. Not with `formulas: 'values'` or `formatted`.
- Pictures are PNG, JPEG or GIF; others (SVG, WebP), and pictures that do not load, keep their address as text. One address is loaded once, and one picture file is shared by every cell and sheet that shows it. Rows with a picture grow to fit it.

## Importing files

`openImportDialog()` lets the user pick a CSV, TSV or Excel (`.xlsx`) file; `importFile(file)` reads one you already have (from a drop or an `<input type="file">`). File headers are matched to column headers, ids or fields; `columns` maps the others. Values are converted to the column types (numbers, dates, booleans, select options).

```ts
const result = await grid.importFile(file, {
  mode: 'update', // 'append' (default), 'replace' or 'update'
  key: 'code', // update mode: rows with the same code are changed, others added
  columns: { 'Customer name': 'customer' },
});
// { added, updated, deleted, skipped, errors, unmatched }
```

- Imported rows are tracked as changes (I / U / D) and validated, so `save()` sends them and `revertChanges()` drops them.
- `beforeImport` (cancelable) can change `rows` before they go in; `imported` reports the result.
- `importRows(table)` takes rows of cells you parsed yourself. The `.xlsx` reader has no dependencies and is exported as `readXlsx(bytes, { sheet? })`.

| Import option (`.xlsx`) | Default |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ----------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sheet`                 | `0`     | The sheet to read: its name (case ignored) or its place from 0. A sheet that is not there rejects the promise.                                                                                                                                                                                                                                                                                                                                                                                                        |
| `includeNotes`          | `false` | The file's notes (Excel comments) become [cell notes](#cell-notes) of the rows added or updated.                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `includeCellFormats`    | `false` | The file's cell styles become [cell formats](#cell-formats): bold, italic, underline, text and fill colors given as RGB, left / center / right. `'full'` also reads theme and indexed colors (with their tint), number formats, borders, font names and sizes (when not the workbook's normal font) pattern fills (as their foreground color), gradient fills (`gradient`, with `background` its first stop) and diagonal borders, and gives cells the style of their row or column when they have none of their own. |
| `formulas`              | `false` | Cells holding a formula get it as a typed formula, in columns that take formulas (`formulas: true`); see below.                                                                                                                                                                                                                                                                                                                                                                                                       |
| `merges`                | `false` | Merged ranges of the data become [merged cells](#merge-cells).                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `richText`              | `false` | Text cells formatted in part (runs of [rich text](#rich-text)) keep their runs in columns with `richText: true`; other columns get the text.                                                                                                                                                                                                                                                                                                                                                                          |
| `freeze`                | `false` | The sheet's frozen panes become [freeze panes](#freeze-panes): the rows frozen under the header row, and as many columns as the frozen file columns that were imported.                                                                                                                                                                                                                                                                                                                                               |
| `protection`            | `false` | The sheet's protection protects the grid: its flags and password hash, and `locked: false` on its unlocked cells. See [Sheet protection](#sheet-protection).                                                                                                                                                                                                                                                                                                                                                          |
| `hyperlinks`            | `false` | Cells that link to an http, https or mailto address keep the link: the address in a `renderer: 'link'` column, `=HYPERLINK(url, text)` in a `formulas` column. See [Links](#links).                                                                                                                                                                                                                                                                                                                                   |
| `headerRows`            | `1`     | How many lines at the top are headers. Over several lines the last one names the columns and the lines above name their header groups, which pick between columns of the same header (`Q2` › `Sales` goes to the `Sales` column under the `Q2` group). `'auto'` (`.xlsx`): as many lines as the merged header cells at the top take, as the Excel export writes header groups (1 without them).                                                                                                                       |
| `names`                 | `false` | The file's defined names (the workbook's and the sheet's own) become the grid's [names](#named-ranges), so formulas using them stay formulas. See below.                                                                                                                                                                                                                                                                                                                                                              |
| `xlsx`                  |         | `'full'` turns on everything above: `includeNotes`, `includeCellFormats: 'full'`, `formulas`, `merges`, `richText`, `freeze`, `protection`, `hyperlinks`, `headerRows: 'auto'`, `names`. Options given beside it win (`{ xlsx: 'full', freeze: false }`).                                                                                                                                                                                                                                                             |

- Notes and formats go on with the source `api`, as one undo step each after the import's own. The short date format (built-in 14) is left to the column's date format. With a `beforeRowsAdd` handler that changes the list of rows, the added rows get none.
- **Formulas** (`formulas: true`): addresses of the file are mapped back to the grid's: the file's columns to the columns they were matched to (in definition order, as formulas letter them), its rows to the rows the import added or updated, as the grid numbers them (under one header row, `B3*C3` of the file reads the second data row: it is `=B2*C2` in an empty grid, `=B4*C4` when the grid had two rows before). A range past the last row of the file runs on past the imported rows. Shared formulas are given to each of their cells; newer functions lose their `_xlfn.` prefix, `LET` names and `LAMBDA` parameters their `_xlpm.`. A range whose rows or columns are not side by side in the grid, a reference to a column or row that was not imported (the header row, a skipped empty line) or to another sheet (see `importWorkbook`), a defined name, a table reference, an array constant, a function the grid lacks or works out differently (`INDIRECT`, `OFFSET`, `ROW()`, a function you registered under an Excel name) and `^` where Excel and the grid group it differently (`-2^2`, `2^3^2`) keep the value Excel saved. An array formula over several cells goes into its first cell and clears the others, so its result spills into them. Formulas and the rows are one undo step; merges and panes join it.
- A round trip keeps them: `exportExcel` then `importFile(file, { xlsx: 'full' })` into a grid with the same columns gives back the typed formulas (field names come back as addresses: `=qty*price` is `=B1*C1`), the merged cells, the frozen panes (exported with `freezePinnedColumns`) and the cell formats.
- **Header rows over several lines** (`headerRows`): a merged cell gives its text to every cell it covers; a cell merged down over the header lines is a column header, not a group. Data rows, formulas, merges and panes are counted from the first line under the headers. A file exported with header groups imports back into a grid with the same groups (`xlsx: 'full'`) without `header: false` or `columns`.
- **Defined names** (`names`): a definition goes in with its addresses moved to where the cells went (`'Orders'!$C$2:$C$9` → `$C$1:$C$8`), constants and formulas as they are, a name over another name once that one is in. Left out (formulas using them keep their values): names whose definition reads another sheet (with `importFile`; `importWorkbook` reads them), a cell or column that was not imported, a relative address (Excel moves those with the cell that uses the name, the grid's names always read the same cells), a function the grid lacks; names spelled like a column or field of the grid (the column would win); Excel's own names (`_xlnm.Print_Area`, filters) and hidden ones. A sheet's own name hides the workbook's of the same spelling, as in Excel. The names are an undo step of the import's.
- **Totals and group rows are not data.** CSV leaves them out when written (see [Group rows in CSV](#group-rows-in-csv)). The group rows, group total rows and footer totals that `exportExcel` writes are left out on import (they count as `skipped`). The file marks them with hidden defined names (`_GridNova_SummaryRows`, then `…2`, … when long), which Excel does not show in its Name Manager; `readXlsxSheet` returns them as `summaryRows`, by place in `cells`. A file without the mark is read as before.
- Not read: charts and pictures.
- `{ richText: true }` adds `richText` to `readXlsxSheet`: `{ row, col, runs }` of the text cells whose runs have fonts of their own (a font name, size or color the same as the cell's font is not one: a run keeps what differs from its cell); `cells` keeps their text.
- `readXlsxSheetNames(bytes)` lists the sheets (hidden ones too); `readXlsxSheet(bytes, { sheet? })` returns `{ name, cells, notes, formats }`, with notes and formats by place in `cells`; `readXlsxSheet(bytes, { formats: 'full' })` reads formats as `includeCellFormats: 'full'` does and adds `columnFormats`, the styles of whole columns. `{ formulas: true }` adds `formulas` (`{ row, col, formula, rows?, cols? }`, the formula as the file has it, `B2*C2`, shared ones given to each cell, `rows` / `cols` for an array formula over several cells), `{ merges: true }` adds `merges` (`{ row, col, rows, cols }`), `{ freeze: true }` adds `freeze` (`{ rows, columns }`, header rows counted; absent without frozen panes) and `{ names: true }` adds `names` (`{ name, formula, local }`, the definitions as the file has them, `local` for the sheet's own).

### Importing a workbook

`importWorkbook(bytes, target, options?)` imports every sheet of an `.xlsx` file into a grid, and links the grids as the sheets of one workbook, so that a formula that reads another sheet (`Rates!B2`) reads that sheet's grid. Each sheet is imported as `importFile` does it; the formulas are written once every sheet's rows are in, with references to other sheets pointing to their grids under their names in the workbook.

```ts
import { createWorkbook, importWorkbook, linkSheets } from 'gridnova';

// grids made from the file: the factory sees each sheet's headers first
const book = createWorkbook(el, { sheets: [] });
const { sheets } = await importWorkbook(file, (sheet) =>
  book.addSheet(sheet.name, {
    columns: sheet.headers.map((h) => ({ field: String(h), formulas: true })),
    editable: true,
    spreadsheet: true,
  }),
);

// or into grids you have: a workbook's sheets by name, `{ Orders: grid }` or `[grid, grid]`
await importWorkbook(bytes, linkSheets({ Orders: orders, Rates: rates }), { mode: 'replace' });
```

| `target`                                    |                                                                                                                                                                                                                   |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| a workbook (`createWorkbook`, `linkSheets`) | Each sheet into the workbook's sheet of the same name (case ignored); sheets without one are left out                                                                                                             |
| `{ [sheetName]: grid }`                     | By name in the file (case ignored)                                                                                                                                                                                |
| `[grid, grid, …]`                           | In the file's order; a missing entry leaves the sheet out                                                                                                                                                         |
| `(sheet) => grid \| null`                   | Called for each sheet with `{ name, index, headers, headerGroups, sheet }` (`headers` from the last header line, `headerGroups` the groups over each column, outermost first; `sheet` as `readXlsxSheet` read it) |

- The data is `Uint8Array`, `ArrayBuffer` or a `Blob` / `File`. It resolves to `{ sheets: [{ name, grid, result }], links }`: `result` is the sheet's `ImportResult`, null for a sheet left out.
- Grids that are not sheets of a workbook yet are linked by their names in the file: into the workbook the other grids belong to (a factory that calls `book.addSheet`), else into a new one, returned as `links` (`links.dispose()` unlinks them). A grid whose name is taken stays on its own, and references to it keep their values.
- Options are those of `importFile` (not `sheet` or `separator`), for every sheet, with `sheets: { Rates: { mode: 'replace' } }` over them for single sheets. The default is everything (`xlsx: 'full'`); `{ includeNotes: false }` and the like leave parts out.
- The file's defined names: the workbook's go into the workbook (`defineName` of the linking object, so every sheet sees them, and their definitions may read any imported sheet); a sheet's own go into its grid. The workbook's names are not part of a grid's undo history.
- The hidden sheets the Excel export adds for itself (`Lists` for long dropdown lists, `Chart data` for chart helpers, also as `Lists (2)`) get no grid: they are listed in `sheets` with `grid: null`, and the factory is not called for them.
- Each grid keeps its own undo history: in a grid, the rows (with merges and panes) are one undo step and the formulas the next.

## Group rows in CSV

CSV is data to read back, so `getCsv` and `exportCsv` leave group rows and total rows out by default: the file holds the data rows, those of closed groups included, in the grid's order, and `importFile` reads it back as they were. `includeGroupRows: true` writes the group rows (label and count, and their totals) as before. A pivot keeps its rows, which are its data, and server groups keep theirs (the rows of a closed server group are not loaded). Excel, print, PDF and Word still write group rows by default; with `includeGroupRows: false` they too write the rows of closed groups in their place.

## Printing

`grid.print()` prints the displayed rows of every page through a hidden frame, so the page itself does not change. It works under a strict Content Security Policy (see [Content Security Policy](#content-security-policy)). Column headers (with header groups) repeat at the top of each printed page; group rows and the totals row are included and numbers stay right-aligned.

```ts
await grid.print({ title: 'Orders, May', orientation: 'landscape', fontSize: 10 });
const html = grid.getPrintHtml({ onlySelected: true }); // print it your own way
```

`includeCellFormats: true` prints the [cell formats](#cell-formats): bold, italic, underline, text and fill colors, alignment, number formats, borders, font names and sizes (default false, as before). They go in as classes of the page's stylesheet, not inline styles, so a strict Content Security Policy still applies them; a color, border or font that is not a plain CSS value is left out. [Rich text](#rich-text) prints its runs as spans with classes of the same stylesheet, with or without `includeCellFormats`.

## PDF export

`grid.getPdfBytes()` returns a PDF of the same table `print()` prints, built by the grid's own
PDF writer (no dependency); `grid.exportPdf()` downloads it.

```ts
grid.exportPdf({ fileName: 'orders', title: 'Orders, May', pageSize: 'letter' });

// Vietnamese, CJK or any text outside Latin-1: embed a TrueType font
const [regular, bold] = await Promise.all(
  ['/fonts/NotoSans-Regular.ttf', '/fonts/NotoSans-Bold.ttf'].map((u) =>
    fetch(u).then((r) => r.arrayBuffer()),
  ),
);
const bytes = grid.getPdfBytes({ title: 'Đơn hàng', fonts: { regular, bold } });
```

| Option                                        | Default    | Meaning                                                                          |
| --------------------------------------------- | ---------- | -------------------------------------------------------------------------------- |
| `title`                                       |            | Heading on the first page, and the document title.                               |
| `pageSize`                                    | `'a4'`     | `'a4'` or `'letter'`.                                                            |
| `orientation`                                 | auto       | Portrait, unless the columns at their grid widths would not fit; then landscape. |
| `fontSize`                                    | `9`        | In points (`print()` takes px).                                                  |
| `margin`                                      | `34`       | Page margin in points (12 mm).                                                   |
| `fonts`                                       | Helvetica  | `{ regular?, bold?, families? }`: `.ttf` files as `ArrayBuffer` or `Uint8Array`. |
| `subsetFonts`                                 | `true`     | Embed only the glyphs the document draws; `false` embeds the whole files.        |
| `compress`                                    | `true`     | Flate-compress page contents and fonts; `false` writes them as plain bytes.      |
| `fileName`                                    | `'export'` | `exportPdf` only; `.pdf` is added.                                               |
| `includeCellFormats`                          | `false`    | [Cell formats](#cell-formats): see below.                                        |
| `onlySelected`, `columns`, `includeGroupRows` |            | As for `print()` and the other exports.                                          |

- The column headers (header groups included) repeat at the top of each page. Columns keep
  their relative grid widths and are scaled to fill the page width.
- Numbers are right-aligned as in the grid (a column's `align` wins); group rows and the
  totals row are bold, tree levels are indented. Each page has "Page x of y" at the bottom
  (`localeText.pdfPageNumber`).
- Text does not wrap: what does not fit its cell is cut with an ellipsis (…).
- **Fonts.** Without `fonts` the PDF uses the standard Helvetica that every viewer has, in the
  WinAnsi encoding: Western European text works, other characters (most Vietnamese letters,
  CJK) print as `?` and boolean cells print `localeText.yes`. With `fonts`, the TrueType file
  is embedded (Type0 / CIDFontType2, Identity-H) with a ToUnicode map, so the text can be
  searched and copied. Any `.ttf` with the letters works, for example Noto Sans or Roboto.
  Without `bold`, bold text is drawn by stroking the regular font.
- **File size.** Only the glyphs the document draws are embedded: the grid writes a subset
  TrueType font (outlines, metrics and hinting of those glyphs, plus the glyphs that accented
  letters are built from) named `ABCDEF+FontName` as PDF requires. Page contents and fonts
  are Flate-compressed by the grid's own deflate (no dependency). A one-page Vietnamese table
  with Arial regular and bold comes to about 40 KB, against 2 MB with the whole files. The
  font files still have to be fetched, so fetch them only when the user asks for a PDF.
- `subsetFonts: false` embeds the files as given and `compress: false` leaves the streams
  readable, which helps when a PDF is post-processed or debugged. A font without `glyf`
  outlines is always embedded whole.
- With `includeCellFormats: true`, cells draw their format: fill, text color, bold (the bold
  font), italic (slanted), underline, alignment, number format, borders (solid, dashed or
  dotted lines, their width and color), diagonal borders, and font size (at most what the row
  holds). A gradient fill draws its first stop (`background`). Colors must be hex or `rgb()`.
- **Font names.** A cell whose format names a font (`fontFamily`) is drawn in it when
  `fonts.families` gives that font's file, alone or as `{ regular, bold? }`:
  `{ families: { Arial: arialTtf, Georgia: { regular, bold } } }`. Names match the first family of the format's list, case ignored; a
  bold cell uses the family's `bold` file, else its regular one stroked. Cells naming a font
  not given use `regular` / `bold` (or Helvetica), as before. Each family used is embedded
  (subset as above) once, as `/F3`, `/F4`, … on every page; families no cell uses are not
  embedded. `regular` may be left out to keep Helvetica for the other text.
- [Rich text](#rich-text) draws each run in its own font (bold, `fonts.families`), size, color, slant and lines (underline, strike) on one line; a run that does not fit is cut with an ellipsis and the runs after it are left out.
- Not supported: CFF-based `.otf` fonts and `.ttc` collections (an error is thrown), right-
  to-left shaping, ligatures and kerning, conditional formats, images.
- The font's embedding permissions (OS/2 `fsType`) are not checked: make sure its licence
  allows embedding (Noto and Roboto do).

## Word export

`grid.getWordBytes()` returns a Word document (`.docx`) of the same table `print()` prints,
built by the grid's own writer (no dependency); `grid.exportWord()` downloads it. Word,
LibreOffice and Google Docs open it as an editable table.

```ts
grid.exportWord({ fileName: 'orders', title: 'Đơn hàng tháng Năm', orientation: 'landscape' });
const bytes = grid.getWordBytes({ columns: ['code', 'qty'], fontFamily: 'Arial' }); // upload it
```

| Option                                        | Default     | Meaning                                                                          |
| --------------------------------------------- | ----------- | -------------------------------------------------------------------------------- |
| `title`                                       |             | Heading above the table, and the document title.                                 |
| `pageSize`                                    | `'a4'`      | `'a4'` or `'letter'`.                                                            |
| `orientation`                                 | auto        | Portrait, unless the columns at their grid widths would not fit; then landscape. |
| `fontSize`                                    | `9`         | In points.                                                                       |
| `margin`                                      | `34`        | Page margin in points (12 mm).                                                   |
| `fontFamily`                                  | `'Calibri'` | The document font; Word substitutes a similar one when the reader lacks it.      |
| `pageNumbers`                                 | `true`      | "Page x of y" in the footer (`localeText.pdfPageNumber`), as Word fields.        |
| `includeCellFormats`                          | `true`      | [Cell formats](#cell-formats): see below.                                        |
| `fileName`                                    | `'export'`  | `exportWord` only; `.docx` is added.                                             |
| `onlySelected`, `columns`, `includeGroupRows` |             | As for `print()` and the other exports.                                          |

- The column headers (header groups spanning their columns) are marked as header rows, so
  Word repeats them at the top of each page; rows do not break across pages. Columns keep
  their relative grid widths, scaled to the page width.
- Numbers are right-aligned as in the grid (a column's `align` or a cell format wins); group
  rows are shaded and bold, tree levels indented, the totals row bold under a rule.
- Unlike the PDF, text wraps inside its cell, and any Unicode text works without a font file:
  the reader's Word draws it.
- Cell formats: bold, italic, underline, text color, fill, alignment, number format, borders
  (as cell borders), font name and size.
- [Rich text](#rich-text): a Word run per run, its look over the cell's format; strike as
  `<w:strike/>`.
- Colors go into the file when they are `#rgb`, `#rrggbb` or `rgb()`, as in the Excel export.
- The parts are compressed with the grid's own deflate. Not exported: notes, conditional
  formats, `cellStyle`, cell renderers and images.

## Side panel

`sidePanel: true` puts tabs at the right edge of the grid. They open:

- **Columns**: every data column (header groups shown as `Group › Column`), with a box to show or hide it, a search field, a grip to drag it to another place (hidden columns included; pinned columns stay on their side), and a ⊞ button to group rows by it. Grouped columns show at the top, with × to ungroup.
- **Filters**: the columns that can be filtered. A click opens the column's filter popup; filtered columns are marked, with × to clear one and "Clear all" for every filter and the quick filter.
- **Pivot** (add `'pivot'` to `panels`): a Pivot mode box, the Rows, Columns and Values of the pivot as chips (× removes one; values have a sum / average / min / max / count picker), and every field with buttons to add it to the rows (≡), the columns (⦀) or the values (Σ). Pivot mode starts with the first value.

```ts
sidePanel: { panels: ['columns'], open: 'columns', width: 280 },
grid.openSidePanel('filters');
```

The grid gets narrower while a panel is open. Texts are in `localeText` (`sideColumns`, `sideFilters`, …).

## Pivot

Pivot mode shows the rows turned around: one row per value of the `rows` fields, one column per value of the `columns` fields, and in each cell the `values` combined over the rows it covers.

```ts
grid.setPivot({
  rows: ['region', 'city'], // two fields: cities grouped by region, with subtotals
  columns: ['month'], // one column per month, then a Total column
  values: ['amount', { field: 'qty', aggregate: 'avg', header: 'Avg qty' }],
});
grid.setPivot(null); // the rows again, with their sort, filters and grouping
```

| Setting       | Default |                                                                                                                                               |
| ------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `rows`        |         | Fields (column ids or fields) whose values become rows. With more than one, the first ones group the rows.                                    |
| `columns`     | `[]`    | Fields whose values become columns, nested as header groups. None: one column per value.                                                      |
| `values`      |         | A name alone uses `sum` for number columns and `count` for the others. `aggregate` takes any built-in or registered aggregate, or a function. |
| `rowTotals`   | `true`  | A Total column per value at the right.                                                                                                        |
| `grandTotals` | `true`  | The total row in the footer and the subtotals of grouped rows.                                                                                |
| `filter`      |         | `(row) => boolean`: rows to leave out first.                                                                                                  |

- Totals and subtotals are worked out again from the rows, so an average of a group is the average of its rows, not of its cells' averages.
- The pivot is read-only. Sort, filters, the quick filter, the footer, export (header groups included), the status bar and the side panel work on the pivot rows.
- The rows stay as they are: `getRowData`, `setValue`, `addRows` and the other data methods work on them, and the pivot follows their changes. Formula columns can be pivoted too.
- `pivot` in the options starts in pivot mode; the `pivot` state part keeps it in `getState` / `persistState`; `pivotChanged` fires when it changes. With `dataSource`, see [Pivot on the server](#pivot-on-the-server).
- Generated column ids are `pivot:<value index>:<column values joined by />`, and `pivot:<value index>:*` for totals, for `setSortModel` and filters.

`computePivot(config)` works out the same data without showing it: `{ columns, rows, totals, groupBy }`, ready for another grid:

```ts
const p = grid.computePivot({ rows: ['region'], columns: ['month'], values: ['amount'] });
createGrid(el, { columns: p.columns, rowData: p.rows, groupBy: p.groupBy });
```

### Date intervals

A field followed by `:` and an interval groups dates by that interval, in `rows`, `columns` and `groupBy` alike, so no helper column is needed:

```ts
grid.setPivot({
  rows: ['orderDate:year', 'orderDate:quarter'],
  columns: ['region'],
  values: ['amount'],
});
grid.setGroupBy(['orderDate:year', 'orderDate:month']);
```

| Interval        | Key                              | Label               |
| --------------- | -------------------------------- | ------------------- |
| `year`          | 1 January of the year (a `Date`) | `2026`              |
| `quarter`       | first day of the quarter         | `Q1 2026`           |
| `month`         | first day of the month           | `Jan 2026` (locale) |
| `week`          | Monday of the ISO week           | `W5 2026`           |
| `day`           | the day, without time            | the locale's date   |
| `quarterOfYear` | `1`–`4`                          | `Q1`                |
| `monthOfYear`   | `1`–`12`                         | `January` (locale)  |
| `dayOfWeek`     | `1` (Monday) – `7` (Sunday)      | `Monday` (locale)   |

- The first five cut the timeline: March 2025 and March 2026 are two groups. The last three repeat: every March is one group, to compare years side by side.
- The header is `Order date (month)` (`intervalHeader` and `interval…` in `localeText`); labels use `intervalQuarterLabel`, `intervalQuarterYearLabel`, `intervalWeekLabel` and the grid's `locale`. Keys sort in time order; filters on the pivot's row field test the key.
- Values that are not dates fall in the blank group. ISO weeks belong to the year of their Thursday, so 1 January 2027 is in `W53 2026`.
- With a `dataSource` the name is sent as it is (`groupBy: ['orderDate:month']`); `serverPivot` understands it.
- The side panel's Pivot tab has a picker on the chips of date fields.

### Showing values as shares, running totals, differences and ranks

`showAs` on a value shows it another way:

| `showAs`                              | Each cell shows                                                                                                  |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `percentOfTotal`                      | its share of the value's grand total                                                                             |
| `percentOfRow`                        | its share of the row's total (over every `columns` value)                                                        |
| `percentOfColumn`                     | its share of the column's total (over every pivot row)                                                           |
| `runningTotal`                        | the sum of this cell and the cells above it, in the pivot's own row order, starting again in each row group      |
| `percentOfParentRow`                  | its share of its parent row group's total (of the grand total for the outermost rows): Excel's "% of Parent Row" |
| `percentOfParentColumn`               | its share of its parent column's total in the same row; with one column field, of the row's Total                |
| `{ differenceFrom, item?, percent? }` | `value − base` (or `(value − base) / base` with `percent`), the base being the cell of another item of a field   |
| `'rank'` / `{ rank, field? }`         | its rank among the items of a field, the other fields the same; `'rank'` is `{ rank: 'descending' }` (largest 1) |

```ts
values: ['amount', { field: 'amount', showAs: 'percentOfTotal', header: 'Share' }],
```

- Shares are fractions (`0.25`) shown with a percent format unless the value sets `numberFormat`; a share of a blank or zero total is blank.
- Subtotals and the footer are shares too, worked out from their rows (a region's share of the total, 100 % in the footer). A running total's subtotal is the group's total, where its running total ends.
- Totals are those of every row pivoted (after `filter`), not only of the pivot rows a filter leaves on screen. A running total follows the order the pivot built its rows in; sorting the grid moves the rows, not the sums.
- The side panel has a "show as" picker on each value.

`differenceFrom` names a row or column field of the pivot (as in `rows` / `columns`, or its column id).
`item` is `'previous'` (the default) or `'next'` among that field's items under the same parent, or one
value of the field (a `Date` for date fields), as Excel's "Difference From" and "% Difference From":

```ts
// change since the previous year, and growth in percent
columns: ['orderDate:year'],
values: [
  { field: 'amount', showAs: { differenceFrom: 'orderDate:year' }, header: 'Change' },
  { field: 'amount', showAs: { differenceFrom: 'orderDate:year', percent: true }, header: 'Growth' },
  { field: 'amount', showAs: { differenceFrom: 'region', item: 'North' }, header: 'vs North' },
],
```

- The other fields stay the same: Hanoi in 2025 is compared with Hanoi in 2024. Cells with nothing to
  compare with (the first item for `previous`, the base item itself, a combination the rows do not
  have, a base of 0 for `percent`) are blank.
- Totals over the field are blank (the Total column for a column field; the grand total, and the
  subtotals of groups the field is inside of, for a row field). Subtotals of outer fields compare as
  cells do: with `differenceFrom: 'region'`, the South subtotal minus the North subtotal.
- `rank` ranks along `field` (default the last row field, or the last column field without rows):
  each city among the cities of its region, each year among the years with `field: 'year'`. Equal
  values share a rank and the next one is skipped (1, 2, 2, 4) as Excel's `RANK`; blanks are not
  ranked; totals over the field are blank.
- Parent shares, differences and ranks read cells at other places of the pivot, so they too use every
  row pivoted, not what a filter on the pivot leaves. Parents are the pivot's own row fields: when the
  grid is grouped by other fields, a group's parent is worked out from the keys its rows share.
- Formats: percents for shares and percent differences, whole numbers for ranks, the field's format for
  differences, unless the value sets `numberFormat`.
- The picker offers the parent shares, a rank, and a difference (or percent difference) from the
  previous item of the last row field; a `differenceFrom` set in code keeps its field and item there.

### Calculated values

A value with `calculate` is worked out from the other values of the same cell, by their `id` (default: their `field`):

```ts
values: [
  { field: 'revenue' },
  { field: 'cost', hidden: true }, // used, not shown
  { id: 'margin', header: 'Margin', calculate: (v) => (v.revenue ?? 0) - (v.cost ?? 0) },
  { id: 'rate', calculate: (v) => (v.revenue ? v.margin! / v.revenue : null), numberFormat: { style: 'percent' } },
],
```

- `v` holds every plain value and the calculated values listed before this one, as numbers or null.
- `calculate` can also be an expression over those ids in the [formula](#formulas) syntax: `{ id: 'margin', calculate: 'revenue - cost' }`, `'IF(revenue = 0, 0, margin / revenue)'`. Names match the ids (then without case; `[Sum of x]` for ids that are not plain names), functions include the grid's own, and an unknown name, a syntax error or an error result (`#DIV/0!`) show a blank. It is worked out by the grid's formula parser, never with `eval`. Unlike a function, an expression is kept by `getState` and can be sent to a data source.
- Subtotals and totals calculate again from the totals of those values, as Excel's calculated fields do: the total margin rate is the total margin over the total revenue, not a sum of rates.
- A `calculate` that throws, or gives `Infinity` or `NaN`, shows a blank. `showAs` works on calculated values too.
- Functions cannot be saved: calculated values given as functions are left out of `getState` (so the values after them move up one index); give an expression to keep them.

### Drill-down

`pivotDrillDown: true` lets a double-click (or Enter) on a pivot number open the source rows behind it, in a dialog with a read-only grid of the grid's own columns. It works on value cells, subtotals of row groups and the footer totals; Esc or × closes it. A function receives the rows instead, to show them its own way:

```ts
pivotDrillDown: (({ rows, rowKeys, columnKeys, value, cellValue }) => openMyDialog(rows),
  grid.getPivotCellRows('…row id…', 'pivot:0:*')); // the rows, without opening anything (null for the grand total row)
grid.openPivotDrillDown(null, 'pivot:0:Jan'); // the footer total of Jan
grid.closePivotDrillDown();
```

- A subtotal gives the rows of its pivot rows that pass the filters; the footer those of every pivot row shown.
- `rowKeys` are the values of the row fields (fewer for a subtotal, none for the footer), `columnKeys` those of the column fields (null for a Total column).
- Texts: `pivotDrillTitle` (`{cell}: {count} rows`), `pivotDrillAll`, `pivotDrillClose`.

### With a data source

Calculated values, `showAs` and `hidden` values are worked out by the grid from the rows it holds, so with a `dataSource` they are left out of the request and of the pivot (with a console warning), and drill-down is not available, unless the data source says it works them out with `pivotSupport`: see [Pivot on the server](#pivot-on-the-server).

## Pivot on the server

With a `dataSource`, pivot mode asks the server for the pivot. `params.pivot` holds `{ rows, columns, values }` (values with their `aggregate`), and `params.groupKeys` says which pivot row group is being opened, as for grouping. The server answers with pivot rows: `rowCount`, `rows` keyed by the pivot column ids (`pivot:<value index>:<column values joined by />`, see [Pivot](#pivot)), and, in its answer to the top level, `pivotKeys`: the column values found, as arrays (`[['Jan'], ['Feb']]`), from which the grid builds the columns.

For rows the server holds in memory, `serverPivot(rows, params)` gives that answer:

```ts
import { serverPivot } from 'gridnova';
const dataSource = {
  getRows: async (p) => (p.pivot ? serverPivot(await query(p.filter), p) : plainRows(p)),
};
```

### Shares, calculated values and drill-down on the server

By default the request carries plain aggregates only. `pivotSupport` on the data source says what else the server works out; the grid then sends it instead of leaving it out:

```ts
const dataSource = {
  pivotSupport: { showAs: true, calculate: true, drillDown: true },
  getRows: async (p) => (p.pivot ? serverPivot(await query(p.filter), p) : plainRows(p)),
};
grid.setPivot({
  rows: ['region', 'city'],
  columns: ['orderDate:year'],
  values: [
    'revenue',
    { field: 'cost', hidden: true },
    { field: 'revenue', showAs: 'percentOfParentRow' },
    { id: 'margin', calculate: 'revenue - cost' },
  ],
});
// params.pivot.values:
// [{ field: 'revenue', aggregate: 'sum' },
//  { field: 'cost', aggregate: 'sum', hidden: true },
//  { field: 'revenue', aggregate: 'sum', showAs: 'percentOfParentRow' },
//  { field: '', aggregate: '', id: 'margin', calculate: 'revenue - cost' }]
```

| `pivotSupport` | Sent                                                                                               | The server answers                                                           |
| -------------- | -------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `showAs`       | `showAs` on each value, as given (a `differenceFrom` item that is a `Date` goes as text over JSON) | the numbers as shown: the shares, running totals, differences and ranks      |
| `calculate`    | calculated values whose `calculate` is an expression, `hidden` values, and `id` where one is set   | the expressions' results, and nothing for hidden values (they get no column) |
| `drillDown`    | a `getRows` request with `pivotDrillDown` when a cell is drilled into                              | the source rows behind the cell                                              |

- Cells, group rows (the subtotals at each `groupKeys` level) and `totals` carry the numbers as shown, under the same column ids as without `pivotSupport`. The grid formats them as it does in memory (percents for shares, whole numbers for ranks).
- `serverPivot` answers all of it with the grid's own pivot code, so a Node server gets the same numbers as the browser would: it builds the whole pivot for each request (shares and differences read other places of it; see [Caching the pivot](#caching-the-pivot)) and gives a group level the subtotals the grid's grouping would. An SQL version must follow [the same rules](#showing-values-as-shares-running-totals-differences-and-ranks): totals over every pivoted row, running totals restarting in each row group, calculated values from the totals of their inputs.
- A calculated value given as a function is never sent (it is code in the browser): it is left out with the warning, even with `calculate` support. Without the flag for a feature, its values are left out as before.
- Drill-down (`pivotDrillDown` on, and `drillDown` support) asks `getRows` with `params.pivot` and `params.pivotDrillDown`: `{ colId, valueIndex, rowKeys, columnKeys }` (`rowKeys` shorter for a subtotal, empty for the grand total; `columnKeys` null for a Total column). Answer with the source rows, sorted and filtered by `sort` and `filter` (the dialog grid's own, over the grid's columns), as a plain request. The built-in dialog shows them as a server grid, loading as it scrolls; its title counts the rows once `rowCount` comes. A `pivotDrillDown` function gets `rows: []` and a `dataSource` that asks for them. `getPivotCellRows` stays null with a data source.
- `serverPivotDrillDown(rows, params)` answers a drill-down from rows in memory (`serverPivot` calls it for such requests). Keys that went through JSON are text; it compares them as the pivot's ids do, dates of an interval by their day.

### Caching the pivot

`serverPivot` builds the whole pivot for a request. A grid asks for blocks as it scrolls and for each group it opens, so without a cache one view builds the same pivot many times. Pass a `PivotCache` to keep it between requests:

```ts
import { PivotCache, serverPivot } from 'gridnova';
const cache = new PivotCache({ size: 20 }); // queries kept, least recently used dropped first
let version = 0; // bump it when the rows change
const dataSource = {
  getRows: async (p) =>
    p.pivot ? serverPivot(await query(p.filter), p, undefined, { cache, version }) : plainRows(p),
};
```

- A query is the request's `pivot`, `filter`, `quickFilter` and `advancedFilter`, written with the keys in order, so the same query is found whatever order its parts come in. Its blocks, sorts and group levels are cut from the one pivot (the last 64 levels and sorts are kept too).
- The rows are not watched. A new `version` (any string or number) drops every pivot kept; `cache.clear()` does the same without one. `cache.size` says how many queries it holds.
- The cache keeps the pivots, and through them the rows they were built from: size it for the memory you have. Use one cache per set of rows and aggregate registry; drill-down requests are not cached.

### Date keys

Keys of date intervals that cut the timeline (`'orderDate:year'`, `quarter`, `month`, `week`, `day`) are dates, which JSON writes as the instant of the server's midnight: a browser west of the server would read the day before. `serverPivot` sends them as their day instead (`'2026-01-01'`), in `pivotKeys`, in the rows and in the column ids (`pivot:0:2026-01-01`). The grid knows which pivot fields are date intervals and turns their text back into dates as the rows come, so labels show `Jan 2026` and `Q1 2026` in the browser's time zone, and sorting and export see dates. Group keys and drill-down keys go back to the server as the text that came, so a server that sends ISO instants of its own still finds them. A server of your own should send days too.

## Conditional formats

`conditionalFormats` on a column styles its cells by rules. Each rule has a test (`condition`, `formula` or `when`) and what to apply (`className`, `style`, or a `colorScale`). Every rule that applies is used, in order, until one with `stop: true`.

```ts
{
  colId: 'amount', type: 'number',
  conditionalFormats: [
    { condition: { op: 'lt', value: 0 }, className: 'gn-cf-bad', stop: true },
    { formula: 'amount > 1000 AND region = "North"', className: 'gn-cf-strong' },
    { when: ({ row }) => row.flagged, style: { fontStyle: 'italic' } },
    { colorScale: { colors: ['#fde2e1', '#ffffff', '#d9f2e3'] } },
  ],
}
```

- `condition` is a filter condition on the cell value (any [filter operator](#methods)); `formula` is a [formula](#formulas) on the row; `when` is code.
- `colorScale` colors the background from the first color (lowest) to the last (highest), through the middle one when there are three. The range is the column's over the rows that pass the filters, unless `min` / `max` are set. Cells redraw when an edit changes that range.
- Built-in classes: `gn-cf-good`, `gn-cf-bad`, `gn-cf-warn`, `gn-cf-strong`, themed for light and dark.
- A [cell format](#cell-formats) the user set wins over conditional formats.
- `exportExcel({ conditionalFormats: 'rules' })` writes the rules as Excel conditional formatting; see [Excel export](#excel-export).

## Cell notes

A note is text kept beside a cell, like an Excel note: a mark in the cell's top-left corner, and the text in a tooltip on hover.

```ts
const grid = createGrid(el, {
  notes: true, // "Add / Edit / Delete note" in the cell menu, and Shift+F2
  cellNotes: [{ rowId: 7, colId: 'qty', text: 'Waiting for the supplier' }],
});
grid.setNote(7, 'price', 'Price agreed by phone');
grid.on('noteChanged', (e) => api.saveNote(e.rowId, e.colId, e.text)); // text null: deleted
```

| Option      | Type                                    | Default |                                                                |
| ----------- | --------------------------------------- | ------- | -------------------------------------------------------------- |
| `notes`     | `boolean`                               | `false` | The user can add, edit and delete notes (cell menu, Shift+F2). |
| `cellNotes` | `CellNote[]` (`{ rowId, colId, text }`) |         | Notes to start with.                                           |

| Method                                | Returns          |                                                                                               |
| ------------------------------------- | ---------------- | --------------------------------------------------------------------------------------------- |
| `setNote(rowId, colId, text \| null)` |                  | Sets a note; null or blank text deletes it. One undo step.                                    |
| `getNote(rowId, colId)`               | `string \| null` |                                                                                               |
| `getNotes()`                          | `CellNote[]`     | Every note of the rows the grid has.                                                          |
| `openNoteEditor(rowId?, colId?)`      | `boolean`        | Opens the note editor on a cell (default: the focused one). False when the cell is not shown. |

| Event         | Payload                                                                       |                                                         |
| ------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------- |
| `noteChanged` | `rowId`, `colId`, `oldText`, `text`, `source` (`edit`, `api`, `undo`, `redo`) | One per cell. `text` is null when the note was deleted. |

- The editor saves with Ctrl+Enter, the **Save** button or a press outside it, and cancels with Escape. Blank text deletes the note.
- Notes belong to the row id and the column id, so they follow the row through sort, filter, grouping and paging.
- Undo and redo (Ctrl+Z / Ctrl+Y) restore notes. A note is not row data: it does not mark the row changed, and `save()` does not send it. Save notes yourself from `noteChanged` or `getNotes()`.
- `setRowData` keeps the notes of rows whose ids are still there (data reloaded) and drops the others; so does `commitChanges` for rows that were deleted. A new row removed by delete keeps its notes until then, so undo brings them back, but `getNotes()` leaves them out. With a `dataSource` nothing is dropped: rows come and go as they load.
- Notes are not part of `getState()`: they are data, not how the grid is shown.
- Group, pinned and pivot rows have no notes. Theme with `--gn-note-mark`, `--gn-note-bg`, `--gn-note-fg` and `--gn-note-border`.
- `exportExcel` and `exportWorkbook` write notes as Excel notes. See [Excel export](#excel-export).

## Cell formats

Formats the user (or your code) puts on single cells, as in a spreadsheet: bold, italic, underline, text color, fill and alignment.

```ts
const grid = createGrid(el, {
  userFormatting: true, // Ctrl+B / I / U and the cell menu, on the selected range
  cellFormats: [{ rowId: 7, colId: 'qty', format: { bold: true, background: '#fef9c3' } }],
});
grid.setCellFormat([{ rowId: 7, colId: 'price' }], { color: '#dc2626', bold: null }); // null removes
grid.setCellFormat({ startRow: 0, endRow: 4, startCol: 1, endCol: 2 }, { align: 'center' }); // a range
grid.on('cellFormatChanged', (e) => api.saveFormats(grid.getCellFormats()));
```

`CellFormat` is `{ bold?, italic?, underline?, color?, background?, gradient?, align?, numberFormat?, borderTop?, borderRight?, borderBottom?, borderLeft?, borderDiagonalUp?, borderDiagonalDown?, fontFamily?, fontSize?, locked? }` (`locked`: see [Sheet protection](#sheet-protection)) (`align`: `left`, `center`, `right`; colors are CSS colors). `numberFormat` is an Excel number format code (`#,##0.00`, `0%`, `d mmm yyyy`): the cell shows its number or date through it instead of the column's format (colors such as `[Red]`, padding `_)` and fill `*` are left out of the text). Borders are CSS borders (`1px solid #000`). `fontFamily` is a font name, `fontSize` a size in points. `gradient` is a CSS `linear-gradient()` or `radial-gradient(circle at x% y%, …)` of hex or `rgb()` stops, drawn over `background` (other values are not drawn); an Excel import sets `background` to its first stop, so exports without gradients (PDF, Word) still show a fill. `borderDiagonalDown` runs from the top left to the bottom right corner, `borderDiagonalUp` from the bottom left to the top right; Excel holds one line style for both, so when both are set its file takes `borderDiagonalDown`'s. The grid and print draw both as background gradients, the PDF as lines, Word as `tl2br` / `tr2bl`. The menu sets none of these; an Excel import with `includeCellFormats: 'full'` does, and the Excel export writes them back. Print and PDF draw formats with `includeCellFormats: true`, Word by default.

| Option           | Type                                                          | Default |                                                                                                                                                                                        |
| ---------------- | ------------------------------------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `userFormatting` | `boolean \| { textColors?: string[], fillColors?: string[] }` | `false` | The user can format the selected range: Ctrl+B / I / U, and the cell menu (bold, italic, underline, text color, fill color, align, clear formats). The object picks the menu's colors. |
| `cellFormats`    | `CellFormatEntry[]` (`{ rowId, colId, format }`)              |         | Formats to start with.                                                                                                                                                                 |

| Method                         | Returns              |                                                                                                                                                                                                                                |
| ------------------------------ | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `setCellFormat(cells, format)` |                      | `cells` is `{ rowId, colId }[]` or a range of display positions (data cells of data rows only). In `format` a value sets that part, null removes it and a missing key keeps it; `null` clears the whole format. One undo step. |
| `getCellFormat(rowId, colId)`  | `CellFormat \| null` |                                                                                                                                                                                                                                |
| `getCellFormats()`             | `CellFormatEntry[]`  | Every format of the rows the grid has.                                                                                                                                                                                         |

| Event               | Payload                                                                                             |                                                                   |
| ------------------- | --------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `cellFormatChanged` | `changes: { rowId, colId, oldFormat, format }[]`, `source` (`edit`, `api`, `paste`, `undo`, `redo`) | Once per operation. `format` is null when the cell has none left. |

- Ctrl+B / I / U turn the style on for the whole range, or off when the focused cell already has it (as Excel does).
- Precedence: the column's `align` and `conditionalFormats` < the cell format < the column's `cellStyle` (code has the last word). Formats are drawn as inline styles (alignment as the `gn-align-*` class) and the cell gets `gn-cell-formatted`.
- Like notes, formats belong to the row id and column id, are undoable, do not mark rows changed, are not sent by `save()` and are not part of `getState()`. `setRowData` keeps those of rows still there, and `commitChanges` drops those of deleted rows.
- Group, pinned and pivot rows cannot be formatted. Copy puts the formats on the clipboard as HTML, and a paste takes them with `pasteFormats` (see [Clipboard](#clipboard)); the fill handle moves values only.
- `exportExcel` and `exportWorkbook` write formats as cell styles. See [Excel export](#excel-export).

## Sheet protection

As Excel's **Protect Sheet**: while the sheet is protected the user can change only the cells
whose format has `locked: false`. Every cell is locked unless it says so, as in Excel, so
unlock the input cells first, then protect.

```ts
const grid = createGrid(el, {
  editable: true,
  userFormatting: true,
  protection: false, // not protected yet, but "Locked" is in the format menu
});
grid.setCellFormat({ startRow: 0, endRow: 9, startCol: 2, endCol: 3 }, { locked: false });
grid.protectSheet({ password: 'secret', allowSort: true, allowFilter: true });
grid.on('protectionBlocked', (e) => toast(`${e.colId} is protected`));
grid.unprotectSheet('wrong'); // false: still protected
```

| Method                      | Returns                   |                                                                                                         |
| --------------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------- |
| `protectSheet(protection?)` |                           | Protects the sheet with the `allow…` flags and `password` given. Starts a new undo list, as Excel does. |
| `unprotectSheet(password?)` | `boolean`                 | False, and the sheet stays protected, when it has a password and this is not it.                        |
| `isSheetProtected()`        | `boolean`                 |                                                                                                         |
| `getSheetProtection()`      | `SheetProtection \| null` | The flags and the password's `hash`, never the password; null when not protected.                       |

The option `protection` (`true` or a `SheetProtection`) protects the sheet from the start;
`protection: false` leaves it unprotected and adds **Locked** (`locked`, a check item) to the cell
menu of `userFormatting`, shown while the sheet is not protected. `SheetProtection` holds
`password?`, `hash?` and the check boxes of Excel's dialog, all false by default:
`allowFormatCells` (Ctrl+B / I / U, the format menu, and the formats of a paste with
`pasteFormats`), `allowFormatColumns` (resize, autosize, hide and show columns from the header),
`allowFormatRows` (hide and show rows from the row numbers), `allowInsertColumns`,
`allowInsertRows`, `allowDeleteColumns`, `allowDeleteRows` (the spreadsheet cell and row number
menus), `allowSort` (header click, keys and menu), `allowFilter` (filter button and popup,
filter row, filter builder) and `allowNotes` (Excel's "Edit objects": the note items and
Shift+F2).

- **Locked cells** refuse typing, F2, double-click, the formula bar, the row form, paste, fill,
  Delete and find and replace, which skip them as they skip read-only cells. A cut over a locked
  cell is refused whole, as in Excel, since its cells could not be cleared. The refusal is read
  out (`protectedCell` in `localeText`) and reported once per operation by `protectionBlocked`
  (`action`: `edit`, `paste`, `fill`, `cut`, `clear` or `replace`, with the first refused
  cell's `rowId` and `colId`). Enter on a locked cell moves on quietly. A cell that is read-only
  for another reason stays read-only when unlocked.
- Merging and unmerging are refused while protected, as in Excel; freezing panes, selecting,
  copying, pinning and moving columns stay allowed.
- **Code is not stopped**: `setValue`, `applyTransaction`, `setCellFormat`, `insertColumn`,
  `setSortModel` and the rest work as before (as Excel's macros can with `UserInterfaceOnly`).
  `setOptions({ protection: false })` takes the protection off without a password.
- `locked` is a part of the cell format: `setCellFormat(cells, { locked: false })` unlocks,
  `{ locked: null }` (or `true`) locks again; only `false` is kept. It is undoable like any
  format, and a paste with formats keeps the target cell's `locked` (HTML says nothing of it).
- **A password is not security.** Only its hash is kept (SHA-512 over a random salt, 100 000
  rounds, as Excel writes it; setting or checking one takes about half a second), but the grid
  runs in the user's browser, where any script can call `setOptions`, and anyone with an
  exported file can take its protection out. Like Excel's, it keeps users from changing cells
  by mistake. Check changes on the server.
- **Excel export** writes `<sheetProtection>` with the flags and the hash, and `locked: false` as
  the cell style's protection, so Excel and LibreOffice protect the same cells (also with
  `includeCellFormats: false`). **Import** with `protection: true` (part of `xlsx: 'full'`)
  protects the grid as the sheet was, with its flags and password hash (SHA-512 or Excel's old
  16-bit hash; a hash of another algorithm cannot be checked, and `unprotectSheet` then refuses
  every password), after the rows are in, and gives the unlocked cells `locked: false`.
  `readXlsxSheet(bytes, { protection: true })` returns both (`protection`, and `locked` in
  `formats`).

## Links

A cell shows a link in two ways:

```ts
columns: [
  // the value is the address; `label` (optional) is the text shown
  { field: 'site', renderer: 'link', link: { label: (url) => new URL(url).hostname } },
  // in a `formulas` column (or a column `formula`), a cell that is one HYPERLINK call
  { field: 'docs', formulas: true }, // '=HYPERLINK("https://example.com/manual", "Manual")'
];
```

- `HYPERLINK(url, [label])` gives its label (else the address), as in Excel. A cell whose formula
  is a single HYPERLINK call is drawn as a link to `url`; `=1 & HYPERLINK(…)` is only a value.
- **Only `http`, `https` and `mailto` addresses** are links. Anything else (`javascript:`,
  `data:`, `file:`, a relative path) is shown as plain text and never opened.
- **A click selects the cell**, as on any cell, so a link can be edited, copied and dragged
  over. **Ctrl+click** (Cmd+click on a Mac), a middle click, or **Ctrl+Enter** on the focused
  cell opens the link in a new tab (`noopener`, `noreferrer`). Ctrl+Enter on other cells keeps
  its meaning; it is the action `openLink` (see
  [Custom keyboard shortcuts](#custom-keyboard-shortcuts)).
- `beforeLinkOpen` (`url`, `rowId`, `colId`) fires first; `cancel()` to open it your way (a
  router, a confirmation) or not at all.
- The link is an `<a class="gn-link">` without a tab stop (the grid moves the keyboard by cell):
  screen readers read the cell as a link. Its tooltip is the address and how to open it
  (`linkOpenHint` in `localeText`). Its color is `--gn-link-color` (the accent by default).
- A registered renderer named `link`, or a column `renderer` of its own, wins: the cell is then
  drawn by it.

In files:

- **Excel export**: a link column's cells are Excel hyperlinks, with the label as the cell's
  text; a HYPERLINK formula is written as the formula (with `formulas: 'values'`, as a
  hyperlink on its value). Link cells without a format of their own are blue and underlined.
- **Import** (`hyperlinks: true`, or `xlsx: 'full'`): an Excel hyperlink to an outside address
  becomes the value of a `renderer: 'link'` column, or `=HYPERLINK("url","text")` in a
  `formulas` column; other columns keep the text. HYPERLINK formulas come with `formulas`.
- **PDF**: link annotations over the cells. **Word**: hyperlinks. **Print**: `<a href>`.

## Rich text

A text cell may hold rich text, as in Excel: runs of text, each with its own look (one word bold, another red).

```ts
const grid = createGrid(el, {
  columns: [{ field: 'note', richText: true }],
  rowData: [
    {
      note: {
        richText: [
          { text: 'Due ' },
          { text: 'today', bold: true, color: '#dc2626' },
          { text: ', call first', italic: true },
        ],
      },
    },
  ],
  pasteFormats: true, // pastes from Excel keep runs in the note column
});
```

`RichText` is `{ richText: RichTextRun[] }`; a `RichTextRun` is `{ text, bold?, italic?, underline?, strike?, color?, fontFamily?, fontSize? }` (colors are CSS colors, `fontSize` in points). What a run leaves out is the cell's look (its [format](#cell-formats), else the grid's).

- **Drawn** in any column without a `renderer`, a `formatter` or labels (`select` options, `lookup`): plain runs as text, the others as spans whose look is set through the CSSOM, so the [Content Security Policy](#content-security-policy) holds. The text is never read as HTML; a color must be hex, `rgb()` / `hsl()` or a name, a font name letters, digits, spaces, dots and dashes, a size between 0 and 410 points; anything else is left out of the run.
- **Its text** is the runs' texts joined: sorting, filters, the quick filter, find, rules, formulas (`=LEN(A1)`), CSV and the clipboard's text read that. A column's own `formatter` gets the value as it is.
- **Editing** a rich cell edits its text. On saving, the text the old and new texts share at the start and at the end keeps its runs, and what was typed between takes the look of the character before it (of the first character when typed at the start), as a word processor or Excel's cell editor would; text deleted takes its runs with it. A text no run of which has a look left becomes a plain string; an unchanged text changes nothing; a typed formula replaces the runs. Undo puts the old runs back.
- **Where rich text comes from**: the app's rows; a paste with `pasteFormats` of a cell formatted in part, and an Excel import with `richText` (on with `xlsx: 'full'`), into columns with `richText: true`. Other columns get the text from those, as before.
- **Where it goes**: Excel export (inline runs), print (spans with classes), PDF (each run in its own font and color), Word (a run per run), copy (a styled span per run). See each section.
- `isRichText(value)`, `richTextString(value)`, `editRichText(value, text)` (the edit above) and `richValue(runs)` (runs as a value: a string when no run has a look) are exported.
- Not done: the cell menu and Ctrl+B / I / U format whole cells, not runs; runs inside a formula's result; wrapping runs onto several lines in the PDF (one line, cut with an ellipsis, as other text).

## Clipboard

Ctrl+C / Ctrl+X put the selected range on the clipboard as tab-separated text, the format Excel and Google Sheets read, and beside it as an HTML table that carries the cells' formats. Ctrl+V pastes the text; with `pasteFormats` it also takes the formats of the HTML the copying app wrote, and with `pasteMerges` its merged areas.

```ts
const grid = createGrid(el, {
  userFormatting: true,
  pasteFormats: true, // off by default
});
grid.on('beforePaste', (e) => {
  if (e.formats && !confirm('Paste the formats too?')) e.formats = null; // values only
});
```

**Copy.** The HTML is the table Excel itself puts on the clipboard: bold, italic, underline, text and fill colors, alignment, borders, font name and size as inline CSS; number formats as `mso-number-format` (the cell's `numberFormat`, else the column's `numberFormat` or ISO dates for a column without a `formatter`); numbers and dates as `x:num` (dates as serial numbers), so Excel stores the number, not the text; merged areas as `colspan` / `rowspan`; [rich text](#rich-text) as a `<span style>` per run with a look of its own. Excel, LibreOffice Calc and Google Sheets paste the formats; an app that reads text gets the same text as before. `copySelection()` writes both through the clipboard API (`ClipboardItem`) where the browser has it, else the text. Formulas stay off the system clipboard (a grid of the same page still pastes them, see [Cell addresses](#cell-addresses)).

**Paste.** With `pasteFormats: true` (default false), a paste reads the clipboard's `text/html` from Excel, LibreOffice Calc, Google Sheets, a web page or another grid, and when its cells hold the same texts as the plain text (white space aside) each pasted cell gets the format of its source cell. Otherwise, or with the option off, a paste is the text as before.

- Values always come from the text; the HTML only gives formats. A cell without a format in the source loses its own, as a paste from Excel does (`Paste all`). Values and formats are one undo step; `cellFormatChanged` reports `source: 'paste'`.
- A cell formatted in part (`<b>` round one word, Excel's `<font class="font5">`, a styled span, `<s>` / `<strike>`) goes into a column with `richText: true` as [rich text](#rich-text): runs laid over the cell's pasted text (white space in the HTML matched loosely), with the looks the cell's own format and the source's normal style do not already give. Other columns, or a cell whose text has one look, get the text and the cell format as before. `beforePaste` gets the runs as `richText` (laid out as `data`), to change or drop.
- Read: `font-weight`, `font-style`, `text-decoration`, `color`, `background` / `background-color` / `bgcolor`, `text-align` (and `align="center"`), `border*` (Excel's `.5pt` / `1pt` / `1.5pt` as thin / medium / thick), `font-family` (the first named font), `font-size` (pt or px), `<b>` / `<i>` / `<u>` / `<font>` round the whole text, Excel's style classes (`.xl65`), `mso-number-format` (also `Standard`, `Percent`, `Short Date`…), Calc's `sdnum` and Sheets' `data-sheets-numberformat`. The source's normal cell style (Excel's Calibri 11, Calc's Liberation Sans, Sheets' Arial 10 and its gray grid lines) is not a format. A number's right alignment is the app's default, not a format.
- `beforePaste` gets `formats` beside `data`: the formats laid out as `data` (null for a cell without one), or null when there are none. Change it, or set it to null for values only.
- `pasteFromClipboard()` reads the HTML through `navigator.clipboard.read()` when `pasteFormats` or `pasteMerges` is on, else `readText()` as before. `pasteText(text, html)` pastes both from code.
- Merged areas: with `pasteMerges: true` (default false; independent of `pasteFormats`), a pasted table's `colspan` / `rowspan` become [merged cells](#merge-cells) over the cells they land on, and the cells pasted over lose the merged areas they had (an area reaching out of the pasted range is unmerged whole), as Excel's paste does. Values, formats and areas are one undo step. An area is cut at the last row of the grid and at the pasted columns; one whose first cell is read-only, that crosses a pinned edge or a column that is not a data column, is left out; one value filling a range merges nothing. `beforePaste` gets the areas as `merges` (`{ row, col, rowSpan, colSpan }` by place in `data`). Without the option the areas are not merged and the covered cells get the area's format.

Safety: the HTML is parsed with `DOMParser`, which runs no script and loads nothing (no images, links or styles), and is never put into the page. Only the text, the properties above and the attributes named are read; colors must be colors (hex, `rgb()`, `hsl()`, names), font names letters and digits, number formats short and without markup; `url()`, `expression()` and anything else are dropped. Formats are drawn through the CSSOM like any cell format, so the [Content Security Policy](#content-security-policy) still holds.

## Right to left

`rtl: true` lays the grid out right to left for Arabic, Hebrew and Persian: columns run from the right, left-pinned columns sit at the right edge, the scrollbar moves to the left, and the arrow keys, resizing, column dragging and the side panel follow. The text in cells keeps its own direction.

## Range charts

`grid.openChart()` charts the selected cells in a panel over the grid that can be moved and resized; the user switches between chart types in it. The first column of the range names the rows when it holds text (otherwise row numbers do); each number column is a series. The chart follows edits of its cells until closed.

```ts
const chart = grid.openChart({ type: 'line', title: 'Sales' });
chart.setType('bar');
chart.setRange({ startRow: 0, endRow: 11, startCol: 1, endCol: 3 });
chart.close();

grid.openChart({ type: 'pie', container: document.querySelector('#chart') }); // in your own element
grid.getChartData(); // { categories, series } of the selection, for your own chart library
```

| `type`        | Draws                                                                                                            |
| ------------- | ---------------------------------------------------------------------------------------------------------------- |
| `bar`         | Bars side by side, one per series (default)                                                                      |
| `line`        | One line per series; a missing value leaves a gap                                                                |
| `area`        | Lines filled down to zero                                                                                        |
| `stackedBar`  | One bar per category, the series stacked (negatives below zero)                                                  |
| `percentBar`  | Stacked bars scaled to 100% per category; tooltips show the value and its share                                  |
| `stackedArea` | Areas stacked on each other                                                                                      |
| `combo`       | The first series as bars, the others as lines (change it per series with `series`)                               |
| `scatter`     | The first series as x against the others as y (with one series, the row number against it)                       |
| `pie`         | The first series; more than eight slices put the rest in "Other"                                                 |
| `doughnut`    | A pie with a hole, the total in it                                                                               |
| `histogram`   | Counts of the first series' values in bins on round edges (Sturges' rule for their number)                       |
| `waterfall`   | The first series as steps from one total to the next, ending with the total; rises and falls in their own colors |
| `treemap`     | A box per category, its area the first series' value (negatives and blanks left out)                             |
| `heatmap`     | Every value as a colored cell: categories down, series across; the value written in it where it fits             |
| `radar`       | Each series as a shape round the categories (one spoke per category)                                             |
| `boxPlot`     | One box per series: quartiles, the median, whiskers at 1.5 × the interquartile range, outliers as dots           |

| Option        | Default                  |                                                                                                              |
| ------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------ |
| `type`        | `'bar'`                  | See above.                                                                                                   |
| `range`       | the selection            | Cells to chart.                                                                                              |
| `container`   |                          | Draw into this element instead of a panel.                                                                   |
| `title`       | the series names         |                                                                                                              |
| `series`      |                          | Per column id: `{ type: 'bar' \| 'line' \| 'area', axis: 'primary' \| 'secondary' }`. Not for stacked types. |
| `types`       | `['bar', 'line', 'pie']` | The type buttons in the chart's head.                                                                        |
| `format`      |                          | How it looks (below); the format panel edits it.                                                             |
| `crossFilter` | `false`                  | A click on a category's mark filters the grid to it (below).                                                 |
| `tools`       | `true`                   | The Format and download (⤓) buttons in the head.                                                             |

**Format.** The Format button opens a panel beside the plot: which series are shown, their colors, the legend's place, data labels, axis titles and the value axis range. The same as code:

```ts
chart.setFormat({
  hidden: ['cost'], // series by column id
  colors: { sales: '#0f766e' }, // by series; in a pie or treemap by category; waterfall: increase, decrease, total; heatmap: heat
  legend: 'bottom', // 'top' (default; 'right' for pies), 'right', 'bottom', 'none'
  dataLabels: true,
  xTitle: 'Month',
  yTitle: 'EUR',
  yMin: 0,
  yMax: 1000, // fixes the value axis; values past it are cut at the plot's edge
});
chart.getFormat(); // the format now, to store and pass back as `format`
chart.setFormat({ yTitle: undefined }); // undefined removes a setting
```

A hidden series keeps its color slot, so the others do not change color.

**Export.** `chart.toSvg()` returns a standalone SVG document (the theme's colors and fonts written on each element, so it looks the same outside the page); `chart.toPng(scale = 2)` a PNG `Blob`; `chart.toCanvas(scale)` the canvas. The ⤓ button downloads either. To put charts into a file with the rows:

```ts
await grid.exportExcel({ charts: [chart] }); // pictures under the rows, at their size on screen
await grid.exportPdf({ title: 'Sales', charts: [chart] }); // on pages after the table
const bytes = await grid.getPdfBytesAsync({ charts: [chart] });
```

In Excel the charts are pictures by default: they do not follow edits made in Excel. The sync calls (`getExcelBytes`, `getPdfBytes`) cannot draw them and leave them out. PNG and PDF need a canvas, so they work in a browser, not in Node.

**Native Excel charts.** With `chartFormat: 'native'`, bar, line, area, scatter, pie, doughnut, combo, stacked bar, 100% bar and stacked area range charts become Excel charts (DrawingML chart parts) over the exported cells, so they follow edits made in Excel and can be restyled there:

```ts
await grid.exportExcel({ charts: [chart], chartFormat: 'native' });
const bytes = grid.getExcelBytes({ charts: [chart], chartFormat: 'native' }); // no canvas needed
```

- The categories point to the range's text column and each shown series to its column, as `'Sheet1'!$B$2:$B$13`; the file also keeps the grid's values beside the references, for readers that do not work them out. The chart sits under the rows like a picture, at its size on screen.
- What carries over: the title, series names and colors (the format's colors, else the theme's `--gn-chart-N` when they are hex or `rgb()`), hidden series, per-series `type` (`'bar'` / `'line'` / `'area'`) and `axis: 'secondary'` (a second value axis at the right), legend place, data labels, axis titles, `yMin` / `yMax`. A combo is bars, areas and lines on the same axes. Stacked kinds stack every series on one axis (`grouping` `stacked` / `percentStacked`, the 100% axis as percents and not fixed). Areas are see-through as in the grid. A scatter plots the first shown series as x (`xVal`) against the others; with one series the points are numbered. A doughnut has the grid's hole (58%); pie and doughnut data labels are the slices' shares.
- Pie and doughnut slices follow the grid: only values above zero are slices, colored by their place among them, and with more than eight the eighth and later fold into one slice named by `chartOther` ("Other"). The folded chart reads eight cells of a hidden sheet, `Chart data`, whose formulas point at the sheet's cells (`='Sheet1'!B5` for a kept slice, `=SUMIF('Sheet1'!B11:B13,">0")` for the rest), so it follows edits of the values; which categories are kept is fixed when the file is written. A number or date category is written as text. For `buildXlsx` give `other` (and `otherColor`) on the `XlsxChart`; without it every category is a slice.
- Stay pictures (drawn by the async exports only): histogram, waterfall, treemap, heatmap, radar and box plot, pivot charts (their values are not cells), charts of another grid than the sheet's, and charts whose rows are not one run of the file's rows in the chart's order or whose columns are not exported. With `formatted` the cells are text, so all charts stay pictures.
- Only parts of the 2006 chart schema that Excel 2007 and later and LibreOffice read are written (`c:barChart`, `c:lineChart`, `c:areaChart`, `c:scatterChart`, `c:pieChart`, `c:doughnutChart`, cached values, a `twoCellAnchor`).

**Cross-filter.** With `crossFilter: true`, a click on a bar, slice, point, box or heatmap cell filters the grid to that category's value (an `in` filter on the range's first, text column); a click on the same category clears it, on another one moves it. The other categories' marks are dimmed. The chart keeps the rows it was opened on, so it still shows every category while the grid is filtered; clearing the filter elsewhere ends the highlight. Ranges without a text column do not cross-filter; for pivot charts see [Pivot charts](#pivot-charts).

**Keyboard.** The plot is one Tab stop (`role="group"`, labelled by `chartMarks`, or `chartMarksFilter` when it cross-filters). On it the arrow keys move between the marks: Left / Right along a series (the next category), Up / Down across the series of one category (in a heatmap, whose categories are rows, the other way round: Up / Down down the rows of a series, Left / Right across the series of a row); marks without a series (pie slices, tiles, waterfall steps, bins, boxes) go in drawing order with any arrow; Home and End go to the first and last. The focused mark is outlined (`.gn-chart-focus`) and its tooltip is read out by a polite live region (`.gn-chart-live`), since the SVG is one image to assistive technology. With `crossFilter`, Enter or Space on a category's mark filters as a click does and says so (`chartFiltered`, `chartUnfiltered`). The outline is left out of `toSvg`, `toPng` and the exports. The keys stay in the chart: they do not reach the grid.

**Second value axis.** A series with `axis: 'secondary'` is drawn against its own scale at the right, for a measure of another size next to the first (revenue and margin):

```ts
const chart = grid.openChart({
  type: 'combo',
  types: ['combo', 'bar', 'line'],
  series: { margin: { type: 'line', axis: 'secondary' } },
});
chart.setSeries({ margin: { axis: 'secondary' } }); // later
```

Two scales on one plot are easy to misread (where the lines cross means nothing), so use it when the two measures are read together, and keep both in the legend: a secondary series is marked `(→)` there and drawn dashed, so the axis is never told by color alone.

### Pivot charts

`grid.openPivotChart()` charts a pivot: the pivot rows are the categories and its value columns the series (without the Total columns when there are column fields; with several values a series is named `Jan · Sum of Sales`). Without `pivot` it charts the grid's [pivot mode](#pivot) and follows it as it changes; with one, it charts that pivot of the grid's rows whatever the grid shows. Both follow edits of the rows.

```ts
grid.setPivot({ rows: ['region'], columns: ['month'], values: ['amount'] });
const chart = grid.openPivotChart({ type: 'stackedBar' }); // null when there is no pivot

grid.openPivotChart({ pivot: { rows: ['product'], values: ['qty'] }, container: el });
chart.setPivot({ rows: ['month'], values: ['amount'] }); // null: back to the grid's pivot
pivotChartData(grid.computePivot(config)); // the same numbers, for your own chart library
```

It takes the options of `openChart` except `range`; its type buttons default to bar, stacked, line, area and pie.

**Cross-filter.** A category of a pivot chart is a pivot row, made of every row field (`North / Hanoi`). With `crossFilter: true`, a click (or Enter) on its mark sets an `in` filter on each of those fields; the same category again clears them, another one moves them, and filters on other columns stay. In pivot mode that filters the pivot's rows, and its subtotals and footer add up the rows left, as with any filter on a pivot; with `pivot`, it filters the grid's own rows on the row fields that are columns of the grid, and a date interval field (`orderDate:month`), which is not one, is left out. The chart works its pivot out from every row, so it keeps showing every category.

```ts
grid.setPivot({ rows: ['region', 'city'], values: ['amount'] });
grid.openPivotChart({ crossFilter: true }); // a click on "North / Hanoi" filters region and city
```

Series colors are `--gn-chart-1` … `--gn-chart-8`, with their own values in the dark theme, assigned in order. Texts are the `chart…` keys of `localeText` (type names, `chartTypes` for the button group's label, `chartClose`, the format panel's labels, `chartOther`, `chartTotal`, `chartIncrease`, `chartDecrease`, and the tooltip templates `chartBin` and `chartBox`, and for the keyboard `chartMarks`, `chartMarksFilter`, `chartFiltered`, `chartUnfiltered`). Each mark has a tooltip with its value; the SVG's `aria-label` lists every series.

### Charts without a grid

`createChart(element, options)` draws the same charts from rows of your own, with no grid: every type above, the same themes, texts and exports. It comes with the charts module (`gridnova` or `gridnova/modules/charts`).

```ts
import { createChart } from 'gridnova'; // or 'gridnova/modules/charts'

const chart = createChart(document.querySelector('#sales'), {
  data: [
    { month: 'Jan', sales: 120, units: 30 },
    { month: 'Feb', sales: 150, units: 42 },
  ],
  category: 'month',
  series: [
    { field: 'sales', name: 'Sales' },
    { field: 'units', name: 'Units', type: 'line', axis: 'secondary' },
  ],
  type: 'combo',
  title: 'Sales and units',
  onMarkClick: (point) => console.log(point.category, point.series, point.value),
});
chart.setData(nextRows);
chart.destroy();
```

- **Data.** `data` is the rows, one category each. `category` is the field naming it, or a function of the row; without it the first text field does, and with none the rows are numbered. `series` lists the fields to chart, each with a `name`, `type` (`bar`, `line`, `area`), `axis` (`secondary`: a second value axis) and `color`, or a `value(row, index)` function instead of the field; without `series`, every number field of the first row is one.
- **Size.** The chart takes the element's width and height, and draws again when they change (ResizeObserver). An element with no height gets `height` (default 320px). The SVG does not give the page a width back, so a chart in a grid or flex track can shrink with it.
- **Head.** `title`, `types` (type buttons, default none) and `tools` (the format panel and downloads, default false). With none of them there is no head.
- **Hover tips.** The chart draws its own tip by the pointer (`tooltip: true`, default), or what `tooltip(point)` returns (null: none); `false` leaves the browser's. The SVG keeps each mark's `<title>`, so exports and screen readers have it.
- **Legend.** A press on a series in the legend hides it and shows it again (`legendToggle`, default true); a hidden series stays in the legend, faded and struck through, and the last one shown cannot be hidden. The entries are buttons (`aria-pressed`) the keyboard reaches with Tab and presses with Enter or Space. Hidden series are `format.hidden`.
- **Marks.** `onMarkClick(point, event)` gets a press on a mark, or Enter / Space on the mark the arrow keys are on: `point` is `{ index, category, row, field, series, value, text }`. The arrow keys move between marks as in the grid's charts. `onTypeChange(type)` tells that the user picked another type with the head's buttons.
- **Later changes.** Every option but `data` can change with `setOptions` on a drawn chart, `tooltip`, `legendToggle` and `animate` included.
- **Motion.** Marks grow in when first drawn and after `setData` (`animate`, default true; never with `prefers-reduced-motion`).
- **Look and texts.** `theme` takes the grid's theme classes (`gn-theme-dark`, your own), `format` the format panel's settings, `locale` formats the numbers, `localeText` the texts (any locale pack), `components` the format panel's controls.

The handle: `setData(rows)`, `setType(type)`, `setOptions(patch)` (anything but `data`), `setFormat(format)`, `getFormat()`, `getData()` (`{ categories, series }`), `toSvg()`, `toPng(scale?)`, `toCanvas(scale?)`, `download('png' | 'svg', fileName?)`, `resize()`, `destroy()`. The framework packages wrap it as `GridNovaChart` (React, Vue, Svelte), `<gn-chart>` (Angular, `GnChartComponent`) and `<gridnova-chart>` (the custom element).

## Pinned rows

`pinnedTopRowData` rows stay under the header and `pinnedBottomRowData` rows above the footer while the other rows scroll. Use them for targets, a summary or a second totals line. They use the columns' formats, renderers and classes, and are left out of sorting, filters, pages, selection, editing, export and `getRowData()`. Replace them with `grid.setPinnedRows({ top, bottom })`. They carry `node.pinned` (`'top'` / `'bottom'`) for `rowClass` and renderers.

## Aligned grids

`alignedGrids` keeps the columns of several grids lined up, for a totals grid under the main grid, a second header band above it, or two grids compared side by side:

```ts
const main = createGrid(el, { columns, rowData });
const totals = createGrid(totalsEl, {
  columns,
  rowData: [totalsRow],
  headerHeight: 0,
  alignedGrids: [main],
});
totals.elements.scroller.style.overflowX = 'hidden'; // scrolls with the main grid
```

- **Both ways.** Linking `totals` to `main` links `main` to `totals` too: horizontal scroll, column widths (a drag, `setColumnWidth`, a fit to a new grid width), order, visibility and pinning of either one follow in the other. A grid passes a change on to the grids it is linked with, so chains (A–B–C) work.
- **Shared columns only.** Columns are matched by `colId`. A column only one grid has keeps its place there; the shared columns take the other grid's order around it.
- **Joining.** A grid created with `alignedGrids`, or given them with `grid.setAlignedGrids(grids)`, first takes the layout and scroll position of the first grid listed. `setAlignedGrids([])` unlinks it; `getAlignedGrids()` lists the links; destroying a grid unlinks it.
- **Widths.** A copied width counts as set by hand (`fitColumns` and `flex` leave it alone in that grid). Aligned grids have the class `gn-aligned`, which keeps room for the vertical scrollbar (`scrollbar-gutter: stable`) so a grid with few rows has the same column area as one that scrolls.
- The grid that follows fires no column events (`columnResized`, `columnMoved`, …) for the changes it copies; listen on the grid where they happen. Vertical scroll, sort and filter are not shared.

## Formulas

A column can be computed from the other fields of its row with `formula`. It is read-only, and sorting, filtering, totals, copy and export all use the result:

```ts
{ colId: 'amount', type: 'number', formula: 'qty * price' },
{ colId: 'vat', type: 'number', formula: 'ROUND(amount * 0.1, 2)' }, // uses another formula column
```

With `formulas: true`, users may type a formula into a cell: `=qty * price`. The text is stored in the row as typed, the cell shows the result, and editing the cell shows the formula again. Validators check the result.

Formulas are read by the grid's own parser and never run as JavaScript, so it is safe to let users type them.

- **Names:** a column id, a field (`customer.city` for nested fields) or a header in brackets (`[Unit price]`).
- **Cell addresses:** `B3`, `$B$3`, ranges `C1:C10`, whole columns `C:C` (see below).
- **Values:** numbers, `50%`, `"text"` (`""` for a quote), `TRUE`, `FALSE`.
- **Operators:** `+ - * / ^`, `&` to join text, and `= <> < > <= >=` (text compares without case), and the words `AND` / `OR` (`qty > 10 AND status = "late"`). A date plus a number moves it by days; a date minus a date gives days.
- **Functions:** about 240, listed below. Names may be in any case.

A formula that fails shows an error code, styled with `.gn-cell-formula-error`: `#ERROR!` (bad syntax), `#NAME?` (unknown name or function), `#VALUE!` (text where a number is needed), `#DIV/0!`, `#NUM!` (a number out of range), `#N/A` (a lookup found nothing), `#REF!` (an address past the last column, a deleted column, or a copy moved off the sheet), `#CYCLE!` (a formula that uses itself, directly or through other cells), `#CALC!` (an empty array, or a `LAMBDA` left uncalled). Blank values count as 0 in sums.

Add your own functions:

```ts
grid.registerFunction('tax', (amount: number, rate = 0.1) => amount * rate);
// { colId: 'tax', formula: 'TAX(amount, 0.08)' }

grid.evaluateFormula('=qty * price', row); // works out a formula against any row
```

`formulaFunctionNames()` (exported) lists the built-in names, for an autocomplete of your own.

### Cell addresses

Formulas may also read other rows, the way a spreadsheet does: `=B3 * C3`, `=SUM(D1:D10)`, `=VLOOKUP(A2, $F$1:$G$20, 2, FALSE)`.

- **Columns** are lettered A, B, C… in the order of the column definitions (special columns such as row numbers and checkboxes are not counted; hidden columns keep their letter). Moving a column does not change its letter.
- **Rows** are numbered from 1 in the order of the data (`getRowData()`), not the order on screen, so sorting or filtering never changes what a formula reads. Deleted rows that are not saved yet keep their number.
- `$` marks an absolute part (`$B$3`, `B$3`); the grid keeps it in the text. A range past the last row stops at the last row (the cells below are empty); an address past the last column gives `#REF!`.
- A column or field of the row wins over an address with the same spelling: with a field `ab1`, `ab1` is that field.
- When a cell changes, every formula is worked out again (results are cached until the data changes again), and the rows in view, the footer and the open charts are redrawn. Change rows in place outside the grid? Call `refreshCells()`.
- `ROW()` and `COLUMN()` without an argument give the formula's own row and column.
- **Copying a formula** moves its references, as in Excel. The fill handle, Fill Down / Fill Right (`grid.fillDown()`, `grid.fillRight()`; Ctrl+D / Ctrl+R in spreadsheet mode) and pasting the grid's own copy write a typed formula into each target cell with the relative parts of its addresses moved by the distance from the source cell: `=B1*C1` filled one row down is `=B2*C2`; `$` parts stay (`=$B$1*C1` → `=$B$1*C2`). The distance is counted in sheet rows and columns (data order, definition order), so it is the same after sorting. A reference moved above row 1 or left of column A becomes `#REF!`, which the formula then gives. References to other sheets (`Rates!A1`) move too; names, field names (`=qty*price`) and text in quotes are kept. A cut moves the formula unchanged and pastes once. Between the sheets of a [workbook](#workbooks-and-other-sheets), a paste of a copy made in another sheet writes its formulas too: copied, the relative parts move by the distance between the cells and references without a sheet name read the sheet pasted into (`=B1*2` copied from Rates!B2 to Orders!C3 is `=C2*2` of Orders); cut, references without a sheet name get the source sheet's, so they still read the same cells (`=B1*2` → `=Rates!B1*2`), as in Excel. A cut pasted into another sheet also moves the cells for the formulas that read them, as Excel does: every reference to a cut cell, in any linked sheet, in the `names` of the grid pasted into and of the grid cut from, and in the workbook's names, then points at the cell it went to (`=Rates!B1*2` in a third sheet becomes `=Orders!C3*2`; in the sheet pasted into, `=C3*2`). A range follows when all its cells were cut; one only partly cut stays. It is one undo step of the grid pasted into, with its paste; its own rewritten cells count as edits (marked changed), those of the other sheets are written without marking, as for an inserted column, and its undo puts them back. The cut itself (clearing the cells) stays an undo step of the source grid. The source grid's rewritten `names` are put back by the same undo step. The last copy in the page counts: a copy made in another grid since then means the text is that grid's, and a grid outside the workbook takes the text. Text pasted from outside the grid (or changed by a `beforePaste` handler) is taken as it is. A formula going into a column without `formulas` writes its result instead; a fill with no formula in its source still continues series. `shiftReferences(formula, rows, cols)` is exported for apps that copy formulas themselves.
- A range in a cell shows its first value; functions that return ranges (`UNIQUE`, `SORT`, `FILTER`, `SEQUENCE`, `TRANSPOSE`, `INDEX` with row or column 0, the [arrays](#function-reference) group, `TEXTSPLIT`, `MAP`, `INDIRECT` and `OFFSET` over a range) are meant to feed other functions: `=COUNTA(UNIQUE(A1:A50))`.

Pivot mode and the server row model do not use addresses: the pivot has no sheet. Excel export writes formulas with the addresses of the exported cells; see [Excel export](#excel-export).

### Function reference

Arguments in `[brackets]` are optional. Results match a spreadsheet's (the tests compare with Excel's documented examples). Dates are `Date` objects; a time of day is a fraction of a day (`0.5` is noon), as in a spreadsheet.

| Group                       | Functions                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Math                        | `SUM`, `SUMSQ`, `PRODUCT`, `SUMPRODUCT(range1, range2…)`, `ABS`, `SIGN`, `SQRT`, `SQRTPI`, `POWER`, `EXP`, `LN`, `LOG(x, [base=10])`, `LOG10`, `PI`, `MOD`, `QUOTIENT`, `INT`, `TRUNC(x, [digits])`, `ROUND(x, [digits])`, `ROUNDUP`, `ROUNDDOWN`, `MROUND(x, multiple)`, `CEILING(x, [significance=1])`, `FLOOR(x, [significance=1])`, `CEILING.MATH` / `CEILING.PRECISE`, `FLOOR.MATH` / `FLOOR.PRECISE`, `EVEN`, `ODD`, `GCD`, `LCM`, `FACT`, `FACTDOUBLE`, `COMBIN`, `COMBINA`, `PERMUT`, `MULTINOMIAL`, `RAND`, `RANDBETWEEN`, `SIN`, `COS`, `TAN`, `ASIN`, `ACOS`, `ATAN`, `ATAN2(x, y)`, `SINH`, `COSH`, `TANH`, `DEGREES`, `RADIANS`, `SUBTOTAL(code, range…)` (1–11 and 101–111)                                                                                                                                                                                         |
| Conditional sums and counts | `SUMIF(range, criteria, [sum_range])`, `SUMIFS(sum_range, range1, criteria1, …)`, `COUNTIF`, `COUNTIFS`, `AVERAGEIF`, `AVERAGEIFS`, `MAXIFS`, `MINIFS`. Criteria: `5`, `">5"`, `"<>x"`, `"a*"` (`*` and `?` wildcards, `~` escapes them), `""` for blanks                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Statistics                  | `AVERAGE` / `AVG`, `AVERAGEA`, `COUNT`, `COUNTA`, `COUNTBLANK`, `MIN`, `MAX`, `MINA`, `MAXA`, `MEDIAN`, `MODE.SNGL` / `MODE`, `LARGE(range, k)`, `SMALL`, `RANK.EQ(x, range, [ascending])` / `RANK`, `RANK.AVG`, `PERCENTILE.INC` / `PERCENTILE`, `PERCENTILE.EXC`, `QUARTILE.INC` / `QUARTILE`, `QUARTILE.EXC`, `PERCENTRANK.INC` / `PERCENTRANK`, `STDEV.S` / `STDEV`, `STDEV.P` / `STDEVP`, `STDEVA`, `STDEVPA`, `VAR.S` / `VAR`, `VAR.P` / `VARP`, `VARA`, `VARPA`, `AVEDEV`, `DEVSQ`, `GEOMEAN`, `HARMEAN`, `CORREL` / `PEARSON`, `COVARIANCE.P` / `COVAR`, `COVARIANCE.S`, `SLOPE(ys, xs)`, `INTERCEPT`, `RSQ`, `FORECAST.LINEAR(x, ys, xs)` / `FORECAST`, `STANDARDIZE`                                                                                                                                                                                                    |
| Text                        | `CONCAT` / `CONCATENATE`, `TEXTJOIN(separator, ignore_empty, …)`, `LEN`, `UPPER`, `LOWER`, `PROPER`, `TRIM`, `CLEAN`, `LEFT(text, [n=1])`, `RIGHT`, `MID(text, start, n)`, `FIND(find, within, [start])` (with case), `SEARCH` (without case, wildcards), `SUBSTITUTE(text, old, new, [nth])`, `REPLACE(text, start, n, new)`, `REPT`, `EXACT`, `TEXT(value, format)`, `VALUE`, `NUMBERVALUE(text, [decimal], [group])`, `FIXED(x, [decimals=2], [no_commas])`, `DOLLAR`, `CHAR`, `CODE`, `UNICHAR`, `UNICODE`, `T`, `N`, `TEXTBEFORE(text, delimiter, [instance=1], [match_mode 0 / 1], [match_end], [if_not_found])`, `TEXTAFTER`, `TEXTSPLIT(text, col_delimiter, [row_delimiter], [ignore_empty], [match_mode], [pad_with])` (a delimiter may be an array: `{",",";"}`), `COALESCE(…)` (the first value that is not blank), `HYPERLINK(url, [label])` (a [link cell](#links)) |
| Dates and times             | `DATE(y, m, d)`, `TIME(h, m, s)`, `TODAY`, `NOW`, `YEAR`, `MONTH`, `DAY`, `HOUR`, `MINUTE`, `SECOND`, `WEEKDAY(date, [type=1])`, `WEEKNUM(date, [type=1])`, `ISOWEEKNUM`, `EDATE(date, months)`, `EOMONTH(date, months)`, `DAYS(end, start)`, `DAYS360(start, end, [european])`, `DATEDIF(start, end, "Y" / "M" / "D" / "MD" / "YM" / "YD")`, `NETWORKDAYS(start, end, [holidays])`, `WORKDAY(start, days, [holidays])`, `YEARFRAC(start, end, [basis 0–4])`, `DATEVALUE`, `TIMEVALUE`                                                                                                                                                                                                                                                                                                                                                                                            |
| Logic                       | `IF(test, then, [else])`, `IFS(test1, value1, …)`, `IFERROR(value, fallback)`, `IFNA`, `AND`, `OR`, `XOR`, `NOT`, `SWITCH(value, case1, result1, …, [default])`, `CHOOSE(index, value1, …)`, `TRUE()`, `FALSE()`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Information                 | `ISBLANK`, `ISNUMBER`, `ISTEXT`, `ISNONTEXT`, `ISLOGICAL`, `ISERROR`, `ISERR`, `ISNA`, `ISEVEN`, `ISODD`, `NA()`, `ERROR.TYPE`, `TYPE`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Lookup                      | `VLOOKUP(value, table, column, [approximate=TRUE])`, `HLOOKUP`, `XLOOKUP(value, lookup, return, [if_not_found], [match_mode 0 / -1 / 1 / 2], [search_mode 1 / -1])`, `LOOKUP(value, lookup, [result])`, `MATCH(value, range, [type 1 / 0 / -1])`, `XMATCH(value, range, [match_mode], [search_mode])`, `INDEX(range, row, [column])`, `ROW([ref])`, `COLUMN([ref])`, `ROWS`, `COLUMNS`, `TRANSPOSE`, `UNIQUE`, `SORT(range, [index], [order])`, `FILTER(range, include, [if_empty])`, `SEQUENCE(rows, [columns], [start], [step])`, `INDIRECT(text, [a1=TRUE])`, `OFFSET(reference, rows, cols, [height], [width])`                                                                                                                                                                                                                                                               |
| Finance                     | `PMT(rate, periods, pv, [fv], [type])`, `IPMT(rate, period, periods, pv, [fv], [type])`, `PPMT`, `FV(rate, periods, payment, [pv], [type])`, `PV`, `NPER`, `NPV(rate, values…)`, `IRR(values, [guess])`, `RATE(periods, payment, pv, [fv], [type], [guess])`, `SLN(cost, salvage, life)`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Arrays                      | `TAKE(array, rows, [columns])` (negative counts from the end), `DROP(array, rows, [columns])`, `CHOOSEROWS(array, row1, …)`, `CHOOSECOLS(array, col1, …)`, `VSTACK(array1, …)`, `HSTACK(array1, …)`, `TOCOL(array, [ignore 0 / 1 blanks / 2 errors / 3], [by_column])`, `TOROW`, `WRAPROWS(vector, count, [pad_with])`, `WRAPCOLS`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| LET and LAMBDA              | `LET(name1, value1, …, result)`, `LAMBDA(param1, …, body)`, `MAP(array1, …, lambda)`, `REDUCE([initial], array, lambda(acc, value))`, `SCAN([initial], array, lambda(acc, value))`, `BYROW(array, lambda(row))`, `BYCOL(array, lambda(column))`, `MAKEARRAY(rows, columns, lambda(row, column))`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |

`TEXT` format codes: `0`, `0.00`, `#,##0.00`, `0%`, `0.00E+00`, a trailing `,` per thousand, quoted text, up to three sections (`0;(0);"zero"`), and dates `yyyy yy mmmm mmm mm m dddd ddd dd d hh h mm ss AM/PM`.

Differences from a spreadsheet, kept from 1.0 so existing formulas work the same: `COUNT` of a value given directly (not a range) counts any value that is not blank; text compares to a number as text (`qty = "3"` holds for 3); `TRUE` joins as `true`. Ranges skip text that does not read as a number, but read numeric text (`"12"`) as a number. Functions are worked out again on every change, so `NOW()`, `TODAY()` and `RAND()` change only then. Arithmetic and comparisons work cell by cell on ranges and range results spill (see [Arrays and spilling](#arrays-and-spilling)); other sheets are read as `Sheet2!A1` once grids are linked in a [workbook](#workbooks-and-other-sheets).

**`LET` and `LAMBDA`.** `=LET(x, B2 * 2, x + x)` names values inside one formula; each name sees the ones before it and wins over a column, field or named range spelled the same. `=LAMBDA(x, y, x * y)(3, 4)` makes a function and calls it. A `LAMBDA` in a name is called like a built-in function: with `names: { Tax: 'LAMBDA(amount, ROUND(amount * 0.07, 2))' }`, `=Tax(B2)` works, and a name may call itself. A `LAMBDA` keeps the `LET` names around it. Names and parameters are plain names (`x`, `rate`), not addresses (`A1`). A `LAMBDA` left in a cell without being called gives `#CALC!`; one called with the wrong number of values gives `#VALUE!`. Errors reach a `LAMBDA` as values, so an `IFERROR` inside it can catch them. Optional parameters in brackets (`[x]`) and `ISOMITTED` are not supported.

**`INDIRECT` and `OFFSET`** read cells known only when the formula runs: `=INDIRECT("B" & A1)`, `=INDIRECT("R2C3", FALSE)` (R1C1 text, relative parts counted from the formula's own cell), `=INDIRECT("Prices")` (a named range), `=SUM(OFFSET(B1, 2, 0, 3))`. A grid with either works every formula out again on any change, as it does for addresses, so they always read the current cells. `OFFSET` takes an address, a range, a name holding one, or another `INDIRECT` / `OFFSET`; a negative height or width runs up or left (as in Excel 365 and LibreOffice); moving off the sheet gives `#REF!`. `ROW` and `COLUMN` read the cells they stand for: `=ROW(INDIRECT("B7"))` is 7.

**Array constants and left-out arguments.** `{1,2;3,4}` is an array of two rows (values split by `,`, rows by `;`; numbers, text and `TRUE` / `FALSE` only). An argument may be left empty, as in Excel: `=TAKE(A1:C9,, 2)`, `=TEXTSPLIT(A1,, ";")`. An empty array (`=TAKE(A1:A3, 0)`, `=DROP(A1:A3, 3)`, a `TOCOL` that skipped everything) is `#CALC!`, and `ERROR.TYPE` gives it 14, as Excel does. `IFERROR` and `IFNA` over an array replace each error cell by cell.

A function an app registered with `registerFunction` under one of the round 7 names (`MAP`, `OFFSET`, …) keeps working as before: the app's function wins.

**Not written to Excel:** `COALESCE`, `ROW`, `COLUMN`, `ERROR.TYPE`, `CEILING.PRECISE`, `FLOOR.PRECISE`. A formula using one keeps its value in the file (see [Excel export](#excel-export)); every other function in the table is written as Excel stores it, the newer ones with their `_xlfn.` prefix. A test checks that this table, the engine and the Excel writer list the same functions.

## Spreadsheet mode

`spreadsheet: true` makes the grid look and work like a sheet, for users who know Excel:

- **Column letters** (A, B, C…) in a row over the headers. Click one to select the column, Shift+click to extend.
- **Row numbers**, the row number column numbering rows as formulas do.
- **Name box** at the top left: the address of the active cell (`D3`) or range (`A1:C4`). Type an address or a range and press Enter to go there; a wrong one is marked and stays. Ctrl+G (Cmd+G) puts the keyboard there, Escape goes back to the grid.
- **Formula bar** next to it: the raw value of the active cell, or its formula (`=B3*C3`, or `=qty * 2` for a `formula` column). Edit it and press Enter (or Tab, or click away) to write the cell, as one undo step, through the same checks as the cell editor; Escape leaves the cell as it was. It is read-only for read-only cells and formula columns.

```ts
createGrid(el, {
  columns: [
    { field: 'item' }, // A
    { field: 'qty', type: 'number', formulas: true }, // B
    { field: 'price', type: 'number', formulas: true }, // C
    { field: 'total', type: 'number', formulas: true }, // D
  ],
  rowData: [{ item: 'Pen', qty: 3, price: 2, total: '=B1*C1' }],
  editable: true,
  spreadsheet: true, // or { columnLetters, rowNumbers, nameBox, formulaBar } to pick parts
});

grid.getCellAddress(rowId, 'total'); // 'D1'
grid.getCellAt('B2'); // { rowId, colId: 'qty' }, shown or not
grid.goToCell('C12'); // focus and scroll; false when the cell is filtered out or hidden
grid.goToCell('A1:C4'); // select a range
```

Addresses are the ones [formulas](#cell-addresses) use: columns lettered in definition order (a moved column keeps its letter, a hidden one leaves a gap), rows numbered in data order (after sorting the numbers run out of order, so the number on screen is still the one to type). The address methods work without the mode too.

Every part defaults to on; switch the mode or a part at any time with `setOptions({ spreadsheet })`. The bar is hidden in pivot mode. Texts are `sheetBar`, `sheetNameBox`, `sheetNameBoxHint`, `sheetFormulaBar`, `sheetFunctionMark` (`fx`) and `sheetColumnLetter` in `localeText`; colors follow the header (`.gn-sheet-bar`, `.gn-sheet-name`, `.gn-sheet-formula`, `.gn-sheet-letter`), the bar's height is `--gn-sheet-bar-height` (34px).

### Insert and delete columns

In spreadsheet mode with `editable`, right-clicking a cell offers **Insert column left**, **Insert column right** and **Delete column** (turn the sheet items off with `spreadsheet: { cellMenu: false }`). From code: `grid.insertColumn(colId, 'left' | 'right', def?)` and `grid.removeColumn(colId)`.

- A new column gets a field no column or row uses yet (`col1`, `col2`…), is editable, takes formulas and is headed by its field. `spreadsheet.newColumn: (field) => Partial<ColumnDef>` changes that; `def` overrides both.
- The columns after it move one letter on, and cell references in formulas follow, as in Excel: `=C1*D1` becomes `=D1*E1`. Deleting a column turns references to it into `#REF!` and shrinks ranges across it (`SUM(A1:C1)` → `SUM(A1:B1)`). This rewrites typed formulas (`formulas` columns) in the row data of this grid and of linked workbook sheets (also `ThisSheet!A1` references inside this grid), the grid's `names` and the workbook's names; `formula` column definitions are not rewritten.
- Inserting or deleting a column is **one undo step** with everything it rewrote: Ctrl+Z puts back the columns (with their pins, hidden state, widths and the order the user moved them into), the formulas, the names and the merged areas as they were. The rewritten formulas of this grid are edits: their rows are marked changed (`getChanges()`), and undo unmarks them. Those of linked sheets are written to their row objects without marking (each sheet keeps its own change tracking); undo puts them back too.
- A merged area across the place of an inserted column takes it in, as in Excel; deleting a column takes it out of the areas over it.
- A deleted column's values stay in the row objects. Pins, hidden columns, widths, moved columns and frozen columns are kept. The new column takes its definition's width (`defaultColumn.width`, else 120), not that of a column deleted before under the same id, and shows right after the column left of it, also when columns were moved.
- Events: `columnInserted` (`{ colId, field, index }`), `columnRemoved` (`{ colId, field }`), then `columnsChanged`.

### Insert and delete rows

In spreadsheet mode with `editable` (not with a data source), the cell menu also offers **Insert row above**, **Insert row below** and **Delete row**, and so does a right click on a **row number**, which adds **Hide row** and, while rows are hidden, **Show hidden rows** (hiding needs no `editable`). A right click on a row number outside the selected rows selects its row first. From code: `grid.insertRow(rowId, 'above' | 'below', data?)` → the new row node, or null; `grid.insertRows(rowId, 'above' | 'below', count | rows)` → the new row nodes.

- The new row is an added row (`I` in `getChanges()`), as `addRows` makes, placed next to the row in data order (among its siblings in a tree). Its object is `data`, else `spreadsheet.newRow()`, else `{}`; give `newRow` when `getRowId` reads an id from the row.
- Rows after it move one number on, and references follow, as in Excel: inserting above row 2 turns `=B2` into `=B3` and `=SUM(D1:D3)` into `=SUM(D1:D4)`, in this grid, linked sheets and names, as for columns. A merged area across the place takes the new row in.
- With several rows selected (the cell or row number among them) the items work on all of them: **Insert 3 rows above** inserts as many rows as are selected, above the first, **Insert 3 rows below** below the last, as Excel does; one undo step.
- **Delete row** deletes the rows of the selected range when the cell is in it, else the cell's row, as `deleteRows`: saved rows are marked `D` and keep their row number until saved, so references to them stay; new rows go at once, references to them become `#REF!` and those after them move up.
- Each is one undo step with the formulas it rewrote.
- In spreadsheet mode `addRows` and `deleteRows` from code rewrite references the same way, in the same undo step as the rows (the formulas of the rows added are taken as written, for where they are). `applyTransaction` adds and removes do too, but like the rest of a transaction the rewritten cells are not the user's changes (not marked changed, no undo step). The saved values of changed rows move with them (`revertChanges()` puts back a formula as it reads now), and so do the formulas kept by the undo steps made before, in this grid and in linked sheets: an undo after the server added a row above writes `=B3` back as `=B4`. The workbook's names kept by an undo step of a column insert are not rewritten. Outside spreadsheet mode neither rewrites references.
- **Hide row** hides the rows as `hideRows` does; the others keep their numbers, so formulas still read the same rows.
- Texts: `menuInsertRowAbove`, `menuInsertRowBelow`, `menuDeleteRow`, `menuInsertRowsAbove`, `menuInsertRowsBelow`, `menuDeleteRows` (with `{count}`), `menuHideRow`, `menuHideRows` and `menuShowRows` in `localeText`.

### Merge cells

`mergeCells: [{ rowId, colId, rowSpan, colSpan }]` (or `[{ rowIds, colIds }]`) merges areas into one box; in spreadsheet mode with `editable` users select a range and choose **Merge cells** or **Unmerge cells** from the cell menu. From code: `grid.mergeCells(range?)`, `grid.unmergeCells(range?)` (default: the selected range), `grid.getMergedCells()`, `grid.setMergedCells(list)`. The event is `mergedCellsChanged`.

- The box shows, edits and validates the value of its top-left cell. The covered cells are not drawn, are read-only (paste, fill and Delete skip them) and copy as blank, as Excel keeps only the top-left value on screen; their data is not cleared.
- A selection that touches a box grows to hold all of it; arrows step over it.
- An area is kept by the **ids of its rows and columns** (`rowIds`, `colIds` in `getMergedCells()`; `rowId` / `colId` are the first of them, `rowSpan` / `colSpan` their counts). It is drawn over those of its rows and columns that show, when they are next to each other in their order on one pinned side: a filtered-out row leaves the rest merged; a sort that parts its rows or turns them around hides the area until they are back (Excel refuses to sort merged ranges; the grid does not). An area given by `rowSpan` / `colSpan` only takes the rows and columns next to its anchor in display order when the anchor first shows, stopping at the edge of its pinned side and at group rows. Merging a range across a pinned edge, or with group rows, is refused (`false`).
- Merging and unmerging (menu, `mergeCells`, `unmergeCells`) are undo steps; `setMergedCells` and the option are not.
- Areas are saved as the `merges` part of `getState` (and of `persistState` by default), by row and column ids; `setState({ merges })` replaces them.
- Excel export writes them as merged cells, and an Excel import with `merges: true` reads them back. CSV, print, PDF and Word do not merge.
- A paste with `pasteMerges: true` merges the areas of the pasted table (see [Clipboard](#clipboard)).

### Freeze panes

`freeze: { rows, columns }` keeps the first `rows` rows at the top while the rest scroll and pins the first `columns` data columns left. In spreadsheet mode the cell menu has **Freeze panes** (rows above and columns left of the cell, as in Excel) and **Unfreeze panes**. From code: `grid.freezePanes({ rows, columns })`, `grid.freezePanes({ rowIndex, colIndex })` (display indexes, like Excel's active cell), `grid.freezePanes(null)`, `grid.getFreeze()`. The event is `freezeChanged`.

- The frozen rows are the first rows **in view** (after sorting and filtering), drawn in a band under the header (`.gn-frozen-rows`); they can be clicked, selected and edited like other rows. Dragging rows by their handle does not start in the band.
- Frozen columns are pinned left; unfreezing unpins only the columns the freeze pinned.
- Excel export with `freezePinnedColumns` writes the frozen rows and columns as Excel's frozen panes, and an Excel import with `freeze: true` reads them back.

### Named ranges

`names: { Prices: 'C1:C20', TaxRate: '0.1', Rates: 'Sheet2!$A$1:$B$5' }` lets formulas use names (`=SUM(Prices)*TaxRate`). A name holds a reference or any formula, with or without `=`. `grid.defineName(name, formula | null)` adds, changes or removes one; `grid.getNames()` lists them. A name starts with a letter or `_` and must not read as a cell address (`B2` is refused). A column or field of the same spelling wins over a name, and an unknown name still reads as an empty field. Typing a name into the name box selects its range. A name holding a `LAMBDA` is called like a function: `=Tax(B2)` (see [LET and LAMBDA](#function-reference)).

### Arrays and spilling

Arithmetic, `&` and comparisons work cell by cell on ranges, as in Excel 365: `=SUM(B1:B3*C1:C3)`, `=FILTER(A1:A9, C1:C9 > 15)`. A single value, row or column is repeated to the other range's size; cells past the smaller range give `#N/A`.

A formula whose result has more than one cell (`=SEQUENCE(3, 2)`, `=SORT(A1:A9)`, `=B1:B3*2`) shows its first value and **spills** the rest into the cells below and to the right. Spilled cells show the values but stay empty (their raw value is unchanged, the formula bar shows nothing). The formula gives `#SPILL!` when a cell in the way holds a value, belongs to a `formula` column, is claimed by another spill or lies past the last row or column. The spill range operator (`A1#`) is not supported, and spilled cells are not outlined.

### Serial dates

By default dates in formulas are `Date` objects, and where a number is needed they count in milliseconds. `dateSerials: true` makes them Excel serial numbers instead (days since 1899-12-30; 45292 is 2024-01-01):

- `=A1*1`, `=INT(NOW())`, `=VALUE(A1)`, sums and comparisons with numbers give serials;
- date functions read a number as a serial (`=YEAR(45292)` is 2024);
- a number a formula gives in a `date` column shows as a date, and a date a formula gives in a `number` column shows as its serial.

Stored values do not change: a date column still holds `Date` objects or ISO text, and typing `45292` into a date column is not read as a serial.

### Workbooks and other sheets

`createWorkbook(container, { sheets: [{ name, options }] })` makes a grid per sheet and a tab strip under them, as in Excel: click a tab to show its sheet, double-click (or F2) to rename it, arrow keys move between tabs. Formulas read other sheets as `Sheet2!B3` or `'Q1 sales'!A1:C4`; a change in one sheet works out the formulas of the others again.

```ts
import { createWorkbook } from 'gridnova';

const book = createWorkbook(el, {
  sheets: [
    { name: 'Orders', options: { columns, rowData: orders, spreadsheet: true, editable: true } },
    { name: 'Rates', options: { columns: rateColumns, rowData: rates } },
  ],
  names: { Vat: 'Rates!$B$1' }, // shared by every sheet
  newSheet: (name) => ({ columns: [{ field: 'col1', formulas: true }], rowData: [] }), // the + tab
});
// in Orders: total: '=B1 * C1 * (1 + Vat)'
book.setActiveSheet('Rates');
book.renameSheet('Rates', 'Tax rates'); // references follow: 'Tax rates'!$B$1
book.exportExcel('book'); // one .xlsx, a sheet per grid
```

| Workbook member                                                                |                                                                                   |
| ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------- |
| `sheets()`, `getSheet(name)`, `activeSheet`, `activeGrid`                      | The sheets and their grids; names match without case                              |
| `setActiveSheet(name)`                                                         | Shows a sheet                                                                     |
| `addSheet(name?, options)`, `removeSheet(name)`                                | The last sheet cannot be removed; removing destroys its grid                      |
| `renameSheet(from, to)`                                                        | Rewrites references to the sheet in every sheet's typed formulas and in the names |
| `defineName(name, formula \| null)`, `getNames()`                              | Names every sheet can use; a sheet's own `names` win                              |
| `getExcelBytes(options?)`, `exportExcel(fileName?, options?)`                  | Export options by sheet name                                                      |
| `on('sheetActivated' \| 'sheetAdded' \| 'sheetRemoved' \| 'sheetRenamed', fn)` | Returns a function that unsubscribes                                              |
| `destroy()`                                                                    | Destroys every grid                                                               |

`linkSheets({ Orders: gridA, Rates: gridB })` links grids made elsewhere (no tabs) and returns the same linking object (`link`, `unlink`, `rename`, `defineName`, `dispose`). A reference to a sheet that is not linked gives `#REF!`. The tab texts are `workbookTabs`, `workbookAddSheet`, `workbookRenameSheet` and `workbookSheetName` (`Sheet{n}`), passed as `localeText` in the workbook options.

Copying in one sheet and pasting in another moves formulas as a paste inside one sheet does (see [Cell addresses](#cell-addresses)). Limits: sheets stay separate grids (each with its own options, undo history and change tracking); `rewriteReferences(formula, fn)` is exported for apps that store formulas elsewhere. To open an `.xlsx` file as a workbook, with its formulas across sheets, see [Importing a workbook](#importing-a-workbook).

## Sparklines and data bars

Two renderers are built in.

`renderer: 'sparkline'` draws a small chart of the numbers in a cell. The value is an array (`[12, 18, 9]`) or text (`"12, 18, 9"`); a blank entry leaves a gap.

```ts
{
  field: 'sales',
  renderer: 'sparkline',
  sparkline: { type: 'area', labels: ['Jan', 'Feb', 'Mar'] },
}
```

| `sparkline` option       | Default               |                                                                                           |
| ------------------------ | --------------------- | ----------------------------------------------------------------------------------------- |
| `type`                   | `'line'`              | `line`, `area`, `bar` (columns), `winloss` (up for positive, down for negative)           |
| `color`, `negativeColor` | theme                 | Also as CSS: `--gn-spark-color`, `--gn-spark-negative`                                    |
| `min`, `max`             | the cell's own values | Set them to give every row the same scale                                                 |
| `height`                 | `22`                  | Pixels, at most the row height                                                            |
| `markers`                | `true`                | Lines: `true` marks the lowest, highest and last point; `'all'` every point; `false` none |
| `labels`                 |                       | Point names for the tooltips (`Feb: 18`)                                                  |

`renderer: 'bar'` draws a bar behind a number, sized by its value, like Excel's data bars. The scale runs from 0 (or the column's lowest negative value) to the column's highest value among the rows that pass the filters. `dataBar: { min, max, color, negativeColor, showValue }` changes it; `showValue: false` shows only the bar.

Copy and export see the plain values (`12, 18, 9`). Registering a renderer under the name `sparkline` or `bar` replaces the built-in one.

## Timeline (Gantt)

`renderer: 'timeline'` turns a column into a Gantt chart: each row is a bar from its start to its end, on a time axis that fills the column, and the header shows the dates. It comes from `timelineModule` (`gridnova/modules/timeline`), which `gridnova` registers and `gridnova/lite` does not.

```ts
import { createGrid } from 'gridnova/lite';
import { timelineModule } from 'gridnova/modules/timeline';

createGrid(el, {
  modules: [timelineModule],
  treeData: { defaultExpanded: true },
  columns: [
    { field: 'name', tree: true },
    { field: 'start', type: 'date', editable: true },
    { field: 'end', type: 'date', editable: true },
    {
      colId: 'plan',
      header: 'Plan',
      renderer: 'timeline',
      flex: 1,
      sortable: false,
      filter: false,
      timeline: { start: 'start', end: 'end', progress: 'done', label: 'name' },
    },
  ],
  rowData: tasks,
});
```

| `timeline` option | Default                       |                                                                                                                         |
| ----------------- | ----------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `start`           | required                      | The row's property with the start: a `Date`, a timestamp or text (`'2026-03-01'`)                                       |
| `end`             |                               | The row's property with the end. An end without a time covers its whole day. No end: a milestone                        |
| `progress`        |                               | The row's property with the share done, 0 to 100: the darker part of the bar                                            |
| `dependsOn`       |                               | The row's property with the tasks it waits for: an array, or text (`'3, 7SS+2'`). See below                             |
| `autoSchedule`    | `false`                       | With `dependsOn`: the tasks that wait move later when a task they wait for ends later; `'asap'`, earlier too. See below |
| `criticalPath`    | `false`                       | Marks the critical path: the tasks with no slack, and the links between them. See below                                 |
| `workingDays`     | every day                     | The days of the week work is done on, 0 (Sunday) to 6: `[1, 2, 3, 4, 5]`. See below                                     |
| `holidays`        | none                          | Days off on top of `workingDays`: dates, timestamps or text. See below                                                  |
| `label`           |                               | Text in the bar: a property of the row, or `(row) => string`                                                            |
| `color`           | `--gn-accent`                 | A CSS colour, or `(row) => string`; also as CSS: `--gn-timeline-color`                                                  |
| `from`, `to`      | the rows' dates, a day around | The first and last day shown, whole days                                                                                |
| `scale`           | by the room a day gets        | The header's lower row: `'day'` (from 18 pixels a day), `'week'` (from 4, weeks from Monday), `'month'`                 |
| `draggable`       | `true`                        | Bars can be dragged (see below)                                                                                         |
| `today`           | `true`                        | A dashed line at the start of today                                                                                     |

- **The axis fills the column.** `from` sits at the left edge and `to` at the right edge, so a wider column (`flex`, a resize) gives each day more room; to zoom, change `from` and `to` with `setColumns`. Without them the range follows the rows: when an edit moves the earliest start or the latest end, every bar and the scale are drawn again.
- **The header** shows two rows of dates in the grid's `locale`: months over days or weeks, or years over months. Its name stays for screen readers. A `headerRenderer` of the column replaces the scale.
- **Tree data.** A parent without dates of its own is drawn as a thin summary bar from its children's earliest start to their latest end; it follows them when they change, and is not dragged.
- **Dragging.** Pressing the middle of a bar and dragging moves it; the ends move the start or the end. Steps are whole days, the time of day stays, and an end never passes the other. Letting go writes the dates, in the form they were read (`Date`, timestamp or text), as one edit: tracked, undoable, with `cellValueChanged` for each column. Escape during the drag leaves them. Dragging needs columns for `start` and `end` (hidden ones count) whose cells are editable, since the drag writes through them; `editable: false` on the timeline column or `draggable: false` turn it off.
- **From the keyboard.** On a focused timeline cell whose bar a drag could change, Alt+→ and Alt+← move the bar a day later or earlier, and Alt+Shift+→ and Alt+Shift+← move its end (a bar keeps a day). Each press is one edit, as a drag is (undoable, auto-scheduled), and the new dates are announced to screen readers. Right to left, the keys keep their meaning: → is later.
- **Dependencies.** With `dependsOn`, an arrow runs from the end of each task a row waits for to the start of the row (finish to start). When the row starts before that task ends, the arrow turns back between the rows and is red and dashed. Arrows only show: a drag that breaks a link moves nothing else and is not refused. Ids are row ids (`getRowId`); a task that is filtered out, under a closed parent or not in the grid draws no arrow. The arrows are drawn over the rows in view, so they follow scrolling, drags and edits; links are changed through the `dependsOn` field (a column of it, `updateRow`).
- **Accessibility.** Each bar is an image named by its label and dates (`Dig: Mar 2, 2026 – Mar 4, 2026`), then the tasks it waits for and whether it starts too early (`; after Dig; starts too early`, texts `timelineAfter` and `timelineLate`); the arrows are hidden from screen readers. Dragging needs a pointer: edit the start and end columns from the keyboard.
- **Copy and export** see the column's own value (its `field`, blank without one), not the bar.
- **Drawing links.** When the rows' `dependsOn` can be written (a column of it whose cells are editable), each bar has a dot past its end, shown on the row under the pointer. Drag from it to another bar to make that task wait for this one; the bar it would link to is outlined. Without dragging, click the dot, then click the task (Escape, or a click elsewhere, gives up). A link to the task itself, one that is there, and one that would close a loop (the task already waits, directly or not, for the one it would wait for) are refused. Press an arrow (or right-click it) for **Remove link Dig → Pour**. Both write the waiting row's `dependsOn` as one edit (undoable, tracked), in the form it holds its ids: an array (numbers kept as numbers) or text (`'3, 1'`). From the keyboard, edit the `dependsOn` column.
- **Auto-scheduling.** With `autoSchedule: true`, when a task ends later (a drag, a typed or pasted date, a new link), every task that waits for it moves later too, keeping its length, so it starts when all the tasks it waits for have ended; the tasks after those follow, along the whole chain. A start without a time moves by whole days (a task waiting for one that ends on the 7th starts on the 8th). The moves are written with the change that caused them, through `beforeCellValueChange`, so they are one undo step and fire `cellValueChanged` like the change; undo and redo move nothing more. Tasks are never moved earlier (a gap stays when a task ends sooner), and a task moved by hand is not held back: it may start before what it waits for, and shows late. Tasks on a loop typed into the data stay where they are.
- **As soon as possible.** With `autoSchedule: 'asap'` the tasks that wait also move earlier: when a task ends sooner, or a link a task waited on is removed, the tasks after it start as soon as their links let them, and gaps close. A task that waits for nothing keeps its dates, and a task moved by hand still stays where it is put (the tasks after it follow it, either way).
- **Link types and lag.** An entry can name the type of link after the id: `FS` finish to start (the default), `SS` start to start (the task starts after the other starts), `FF` finish to finish (it ends after the other ends), `SF` start to finish (it ends after the other starts), then a lag in days, which may be negative or a fraction: `'3, 7SS+2, 9FF-1'`. Types are capital letters, and a lag needs a type before it (`T-12` is an id). In an array, an entry can also be `{ id, type?, lag? }`. The arrow leaves the start or end of the first task and enters the start or end of the second as the type says (`data-type` on the arrow when it is not `FS`), and turns around a bar when the ends face away. Lateness, auto-scheduling and the critical path follow the type and lag. The bar's name says the type when it is not a plain finish to start: "after Dig (SS+2)". Links drawn with the dot are finish to start; removing a link keeps the others as they were written.
- **Critical path.** With `criticalPath: true`, the tasks that cannot end later without the plan ending later get a red ring (`--gn-timeline-critical`; the bar keeps its colour), and the arrows between them are drawn bold in that colour. It is the critical path method over the dates as they are: from the plan's end (the latest end of all tasks), each task's latest end is the earliest latest start of the tasks that wait for it, or the plan's end when nothing does; a task whose latest start is its start (no slack), or earlier (already late for what follows), is critical. A link is critical when both its tasks are and no gap lies between them. Summary rows are not tasks, and tasks on a loop in the data are left out. Screen readers hear "critical" in the bar's name (text `timelineCritical`).
- **Working days.** With `workingDays` or `holidays`, the other days are shaded behind the bars (one background per row, `--gn-timeline-off`, when a day has 3 pixels or more) and in a scale of days, and links count working days: a lag is in working days, a task is late when it starts before the working day its links allow, and the critical path's slack is in working days (a Friday task and the Monday task after it leave no slack). Auto-scheduling moves a task to start on a working day and keeps its number of working days, so a weekend inside it makes it longer in dates; a holiday that was inside it never counted. A drag moves a bar by calendar days, as before. A week with no working day counts every day.
- **Not built yet:** drawing the bars in Excel or PDF export.

## Column spans

`colSpan` lets a cell run over the columns to its right, for example a section title across a row:

```ts
{ field: 'title', colSpan: (p) => (p.row.isSection ? 3 : 1) }
```

A span stops at the edge of its pinned side. The covered cells are not drawn; arrows step over them, a range that touches a spanning cell takes all of it, and copy / export still see every column's value. For cells that merge downwards, see `merge`.

## Row spans

`rowSpan` lets a cell run down over the rows below it, for example an order over its lines:

```ts
{ field: 'order', rowSpan: (p) => p.row.lineCount ?? 1 }
```

Unlike `merge`, which draws equal neighbours as one box while every row keeps its own value, a row span is one real cell: it shows, edits and validates the value of its first row.

- **Where it stops.** A span is cut before a group row, a loading row (server data), a cell under a `colSpan`, and at the end of the page. It works in pinned columns. On the same column `rowSpan` wins over `merge`.
- **Scrolling.** The cell is drawn while any of its rows is in view, even when its first row has scrolled away; an open editor on it stays open.
- **Keyboard and mouse.** It is one focus stop: a click anywhere on it, and the arrows up and down, land on its first row; ArrowDown, and Enter after an edit, go on below the whole span. ArrowLeft / ArrowRight and Tab along a row it covers step past it. A range that touches it takes all of it.
- **The covered cells** are not drawn (they are `aria-hidden`), are read-only (paste, fill, Delete and the row editor skip them) and copy as blank, as merged cells do in a spreadsheet.
- **Export.** Excel gets a merged cell; CSV has the value on the first row and blanks under it; print uses `rowspan`; the PDF draws one box per span and page, repeating the text at the top of a page that a span runs onto. Exports ask `rowSpan` again for the exported rows (every page), with `rowIndex` their place in the export.
- **Accessibility.** The cell has `aria-rowspan`.
- Rows in `pinnedTopRowData` / `pinnedBottomRowData` do not span.

## Status bar

`statusBar: true` adds a bar under the grid. On the left it shows the row count ("1,200 rows", "35 of 1,200 rows" while filtered, "· 3 selected"). Select two or more cells and the right side shows their average, count (cells that are not blank) and sum, as in a spreadsheet; text cells only count.

```ts
statusBar: { aggregates: ['count', 'sum', 'avg', 'min', 'max'], rows: true },
```

The labels are in `localeText` (`statusRows`, `statusSum`, …). `grid.getRangeSummary()` gives the same numbers for your own display.

### Status bar panels

`panels` picks the panels, their order and their side, and adds panels of your own:

```ts
const saved = (api: GridApi<Order>) => (api.hasChanges() ? 'Unsaved changes' : 'Saved');

statusBar: {
  aggregates: ['sum', 'avg'],
  panels: [
    'rows',
    'selected',
    { id: 'saved', render: saved, update: saved },
    { id: 'version', align: 'right', render: () => ({ html: '<small>v2.4</small>' }) },
    'aggregates',
  ],
},
```

- Built-in ids: `rows` ("1,200 rows", "35 of 1,200 rows"), `selected` ("3 selected", empty while no row is selected) and `aggregates` (the numbers of a selected range of two or more cells, as `aggregates` lists them).
- A panel of your own is `{ id, align, render(api), update?(api) }`. `render` gives its content: text, an element, `{ html }` or `{ mount }` (a framework component; React and Vue elements returned here are mounted like a cell's). It runs when the bar is built, and again when `statusBar` or `localeText` changes; mounted content is cleaned up then and when the grid is destroyed.
- `update` runs after `render` and then on the same changes as the built-in panels: rows added, changed or removed, filters, the quick filter, row selection and the selected range. Return new content to replace the panel's, or nothing to keep it (after changing the element `render` gave, say).
- `align` is `'left'` (the start: the right side in a right-to-left grid) or `'right'`; default `'right'` for `aggregates`, else `'left'`. Panels keep the list's order on each side. `{ id: 'aggregates', align: 'left' }` (no `render`) moves a built-in panel; a panel with `render` and a built-in id replaces that panel.
- Each panel is a `span.gn-statusbar-panel` with `data-id`; built-in ones also have `gn-statusbar-panel-<id>`, yours `gn-statusbar-custom`. The sides are `.gn-statusbar-left` and `.gn-statusbar-right`; empty panels take no room.
- Without `panels` the bar is as before: the row count with "· 3 selected" in one text, and `rows: false` hides it. With `panels`, `rows` is not used (leave `'rows'` out instead). The bar keeps `role="status"`, so keep your panels short: screen readers read its changes.

## Toolbar

`toolbar: true` adds a bar above the grid (and above the group panel) with:

- a **search** box: the quick filter over every shown column, applied 250 ms after the last key
  (`searchDelay`); Escape clears it, ↓ moves on to the rows;
- **Columns**: a menu to show and hide columns;
- **Filters**: opens the [filter builder](#filter-builder) (marked while a cross-column filter is on);
- **Density**: compact, standard or comfortable rows (the `density` option);
- **Export**: CSV, Excel, PDF and print, and Word when the grid has `exportWord`.

Pick the items and their order with a list, or an object for the export menu too:

```ts
toolbar: ['search', 'spacer', 'undo', 'redo', 'separator', 'columns', 'export'],

toolbar: {
  items: ['search', 'spacer', 'export', { id: 'refresh', label: 'Refresh', onClick: (api) => reload(api) }],
  exportFormats: ['excel', 'pdf'],
  exportOptions: { excel: { fileName: 'orders' }, pdf: { fonts: { regular: notoSans } } },
},
```

Built-in items: `search`, `columns`, `filterBuilder`, `density`, `export`, `print`, `undo`, `redo`
(disabled when there is nothing to undo or redo), `separator` and `spacer` (pushes the items after
it to the far end). An item of your own is `{ id, label, icon, title, disabled, onClick(api) }`,
`{ id, label, items }` for a button with a menu (`MenuItem[]` or a function returning them), or
`{ id, render(api) }` for any content (an element, `{ html }`, `{ mount }`).

The bar is a WAI-ARIA toolbar (`aria-label` from `localeText.toolbarLabel`): one tab stop, ←
and → move between the items, Home and End go to the first and last, ↓ opens a menu. Under
560 px the buttons show their icons only; their names stay for screen readers and tooltips.
Texts are in `localeText` (`toolbarSearch`, `toolbarColumns`, `densityCompact`, `exportCsv`, …).
Restyle with the `.gn-toolbar*` classes and `--gn-toolbar-height` (44px).

**Density.** `density: 'compact' | 'standard' | 'comfortable'` scales `rowHeight` and
`headerHeight` (0.75, 1, 1.3: 34 px rows become 26 or 44 px) and adds the class
`gn-density-compact` / `gn-density-comfortable` to the root (cells get less or more padding).
`grid.setDensity(d)` and the toolbar's menu change it and fire `densityChanged`;
`grid.getDensity()` reads it. `setOptions({ density })` works too, without the event. The density
is not part of `getState()`.

## Touch

On phones and tablets the grid follows the usual touch gestures:

- A finger that moves right away scrolls the grid.
- A tap focuses a cell (or sorts by a column); a double tap edits the cell.
- A long press, then a drag, selects a range of cells; released in place it is the context menu (`cellContextMenu`, or the header menu on a header).
- The fill handle, row drag handles and column resize handles drag at once, and are larger on touch screens.
- On a header, a long press then a drag moves the column.

The mouse keeps its own behaviour; pens work like fingers.

## Accessibility

The grid follows the ARIA grid pattern:

- The scroller inside the root (`.gn-scroller`, `api.elements.scroller`) is the `grid` (a `treegrid` with tree data or grouping) and the Tab stop; it holds only the header, the rows and the footer. Toolbars, the group panel, the pager, the status bar and pop-ups sit beside it in the root. `root.focus()` passes the focus to it. Give it a name with `ariaLabel`.
- Only rows in view exist in the page, so the grid states its full size (`aria-rowcount`, `aria-colcount`) and each row and cell its place (`aria-rowindex`, `aria-colindex`). The header (`rowgroup`) has a row per column group level, then the column headers, then the filter row (`filterRow`), so with no groups and no filter row the first data row is row 2; the totals row is the last row.
- Column group headers are `columnheader`s in their own rows, with `aria-colindex` and `aria-colspan` over their columns, so a screen reader names a cell's groups with its column. A group split by pinning has a header in each pane, each spanning its own columns. The filter row's cells are `gridcell`s with the `aria-colindex` of their column.
- The keyboard focus stays on the grid; `aria-activedescendant` points at the focused cell, so screen readers read each cell as the arrows move.
- Selected cells and rows carry `aria-selected`. Sorted columns carry `aria-sort`. Tree and group rows carry `aria-level` and `aria-expanded`.
- Pinned columns split a row over three elements, each a `row` with the same `aria-rowindex`; the `aria-colindex` of each cell keeps the column order.
- Check boxes, progress bars and cell editors are named after their column (the selection column's boxes "Select row" and "Select all rows"). Expand arrows are hidden; the row or cell carries `aria-expanded`.
- A polite live region beside the grid (`.gn-live`, visually hidden) reads out what a change did, which screen readers cannot hear from `aria-sort` or `aria-rowcount`: "Sorted by Amount, descending" (several columns joined by ", then "), "3 filters, 120 of 4,000 rows" (the quick filter and the advanced filter count as one each; with a `dataSource` only the number of filters), "Grouped by Region", "Amount, 140 pixels wide" after a keyboard resize (of a column or a column group), and "Row moved to position 3 of 8" after a keyboard row move.
- Every drag has a keyboard path: column resize (Alt+Left / Alt+Right on a header or a group header), grouping (the header menu, and the group panel's chips by keys), the fill handle (`fillSeries`, the cell menu's "Fill series", Ctrl+D / Ctrl+R in spreadsheet mode) and row drag (Alt+Shift+Up / Down). Column reordering by drag has the header menu's Move left / Move right and `moveColumn`. Every drag also has a single-pointer way: the header menu (Move left / right, Column width…, Group by), the row handle's menu (Move up / down / to top / to bottom) and the cell menu's Fill series. Changes that come in a burst (typing in the filter row) are read once, 300 ms after the last. Texts are in `localeText` (`announce*`, and `statusRows` / `statusRowsFiltered` for the rows). On by default; `announcements: false` turns it off.
- The default themes keep text at 4.5:1 or more. Escape hides a tooltip.
- A browser test runs axe-core (WCAG 2.2 A and AA rules) over every story and the pop-ups, in Chromium, Firefox and WebKit, and checks forced-colors mode with each browser's emulation (see [Forced colors](#forced-colors-windows-high-contrast)). The conformance report, a self-assessment in the VPAT layout, is [ACCESSIBILITY.md](ACCESSIBILITY.md); it has not been tested with screen readers.

## Content Security Policy

The grid runs under a policy without `'unsafe-inline'`: it sets styles through the CSSOM (`element.style`), which `style-src` allows, and never writes a `style` attribute or adds a `<style>` element. A browser test serves a page with this policy and drives the grid through grouping, sticky rows, menus, the filter popup, editors, charts, the find bar, the side panel, notes, formats, the pivot, the filter builder, the row form, tooltips, spreadsheet mode, merged cells, frozen panes, details, sparklines, the list view and `print()`, and fails on any refusal:

```
default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:;
font-src 'self' data:; object-src 'none'; base-uri 'none'
```

- Link `gridnova/style.css` as a file. The icons are `data:` URLs in it, so `img-src` needs `data:`.
- The framework adapters size the element they mount in with the class `gn-host` (and the Angular element `gn-grid`) from that file, not a style attribute, so server-rendered markup passes too. A `style` you pass to an adapter is yours.
- The CDN build of the custom element (`gridnova-element.global.js`) adds the CSS as a `<style>`, with the nonce of the `<script>` that loaded it (`<script src="…" nonce="…">`). Or link the CSS with `data-gridnova` and it adds nothing.
- Cell renderers and `{ html }` you return are yours: a `style="…"` in them is refused like any other.
- `print()` writes its page into a frame, which takes the page's policy. The page has no `style` attributes (tree and group indents are classes), and its stylesheet is a constructed one (`CSSStyleSheet` adopted by the frame), which the policy does not refuse. A browser without constructable stylesheets (older than Chrome 73, Firefox 101, Safari 16.4) gets a `<style>` instead: pass the page's nonce as the grid option `cspNonce` and allow it in `style-src 'nonce-…'`. `getPrintHtml()` returns the page with its `<style>`, for printing your own way.

## Translations

The grid's own texts are in English. Fifteen translations ship with the package, each as its own entry point, so an app loads only the language it imports:

| Import                   | Language              | Export | `locale` |
| ------------------------ | --------------------- | ------ | -------- |
| `gridnova/locales/vi`    | Vietnamese            | `vi`   | `vi-VN`  |
| `gridnova/locales/ja`    | Japanese              | `ja`   | `ja-JP`  |
| `gridnova/locales/zh`    | Chinese (simplified)  | `zh`   | `zh-CN`  |
| `gridnova/locales/ko`    | Korean                | `ko`   | `ko-KR`  |
| `gridnova/locales/fr`    | French                | `fr`   | `fr-FR`  |
| `gridnova/locales/de`    | German                | `de`   | `de-DE`  |
| `gridnova/locales/es`    | Spanish               | `es`   | `es-ES`  |
| `gridnova/locales/pt-BR` | Portuguese (Brazil) ¹ | `ptBR` | `pt-BR`  |
| `gridnova/locales/it`    | Italian ¹             | `it`   | `it-IT`  |
| `gridnova/locales/nl`    | Dutch ¹               | `nl`   | `nl-NL`  |
| `gridnova/locales/pl`    | Polish ¹              | `pl`   | `pl-PL`  |
| `gridnova/locales/ru`    | Russian ¹             | `ru`   | `ru-RU`  |
| `gridnova/locales/tr`    | Turkish ¹             | `tr`   | `tr-TR`  |
| `gridnova/locales/id`    | Indonesian ¹          | `id`   | `id-ID`  |
| `gridnova/locales/th`    | Thai ¹                | `th`   | `th-TH`  |

¹ Added in round 7 and not yet reviewed by a native speaker. Counted texts are worded so they read for any number (Polish and Russian have several plural forms, which `{count}` cannot choose between). Corrections are welcome.

Each module exports the texts under the language code and a `locale` for numbers and dates:

```ts
import { createGrid } from 'gridnova';
import { vi, locale } from 'gridnova/locales/vi';

createGrid(el, { columns, rowData, localeText: vi, locale });
```

- A translation is a full `LocaleText`. Change a few texts by spreading it: `localeText: { ...vi, noRows: 'Chưa có đơn hàng' }`.
- Switch language at run time with `setOptions({ localeText, locale })`.
- Texts with `{placeholders}` keep the same names in every language. The package's tests check that each translation has exactly the English keys and the same placeholders, so a new English text cannot ship without its translations.
- Column headers, options and messages of your own are your texts: the grid does not translate them.

## Performance

`pnpm --filter gridnova bench` runs the benchmark in `packages/core/bench` (100,000 rows; set `ROWS=1000000` for a million). Median milliseconds at 1,000,000 rows and six columns, Node 20 with jsdom on one laptop, before and after the performance pass:

| Case                                   | Before | After |
| -------------------------------------- | -----: | ----: |
| create grid                            |  1,507 | 1,026 |
| sort text (customer)                   |  1,633 |   253 |
| sort select (region)                   |  1,036 |   184 |
| sort whole numbers (qty)               |  1,102 |   152 |
| sort computed decimals (amount)        |  1,500 |   678 |
| sort date                              |  1,285 |   207 |
| quick filter, first key                |  6,095 | 3,249 |
| quick filter, next keys                |    319 |   107 |
| column filter on + off                 |  1,001 |   459 |
| setValue one cell while sorted         |  1,937 |   633 |
| group by region + ungroup              |  2,726 |   551 |
| sort formula column                    |  5,597 | 1,798 |
| filter formula column on + off         |  9,765 | 3,657 |
| computePivot region × qty              |  5,503 | 4,412 |
| getCsv                                 | 18,773 | 7,750 |
| getExcelBytes                          | 17,330 | 7,714 |
| create tree grid, parent totals        |  4,196 | 2,859 |
| setValue under a parent, parent totals |  3,076 |     3 |

What changed, none of it visible in the API:

- Sorting without a custom `comparator` reads every value once, turns it into a number (text through one shared collator), ranks the numbers and orders the rows with counting sorts, one per sorted column: no comparison callback. A `comparator` keeps the comparison sort.
- Built-in totals (`sum`, `avg`, `min`, `max`) are worked out in one pass over the rows; footer totals are kept while only the order changes.
- Number and date formatting reuses one `Intl` formatter per column and remembers recent results; Excel export looks styles up once per column; the zip CRC reads four bytes at a time.
- Editing under `treeData: { aggregateParents: true }` moves the totals of the edited row's parents instead of working the whole tree out again, unless a sort or filter is active (rows may then move).

### Bundle size

`pnpm --filter gridnova size` (also part of `pnpm test`) bundles a minimal app per entry point with esbuild (ES modules, unused code dropped, minified), from the source, and fails when one is larger than its budget in `packages/core/size-budget.json` (the size when set, plus 5 %). An app that only calls `createGrid`:

| Entry point                                         | Minified |     Gzip |
| --------------------------------------------------- | -------: | -------: |
| `gridnova`, before the split (round 6)              | 725.4 KB | 241.6 KB |
| `gridnova`                                          | 723.7 KB | 241.3 KB |
| `gridnova/lite`                                     | 533.0 KB | 171.4 KB |
| `gridnova/lite` + `excelModule`                     | 590.7 KB | 193.5 KB |
| `gridnova/lite` + `pdfModule`                       | 555.2 KB | 181.5 KB |
| `gridnova/lite` + `wordModule`                      | 546.4 KB | 176.8 KB |
| `gridnova/lite` + `chartsModule`                    | 568.0 KB | 184.6 KB |
| `gridnova/lite` + `pivotModule`                     | 542.8 KB | 175.5 KB |
| `gridnova/lite` + `formulaModule`                   | 557.6 KB | 180.0 KB |
| `gridnova/lite` + `clipboardHtmlModule`             | 542.0 KB | 174.9 KB |
| `gridnova/lite` + `aiModule`                        | 562.1 KB | 180.0 KB |
| `gridnova/lite` + every module (`gridnova/modules`) | 723.7 KB | 241.8 KB |
| `gridnova/locales/vi` (one translation)             |  17.7 KB |   5.3 KB |

KB are 1,024 bytes; gzip at level 9. The light grid is 26 % smaller (29 % gzipped) than the full one, and a module costs about what it brings, so an app pays for the features it imports. What `gridnova/lite` still holds is the grid itself and the features that stay in it: the largest parts are the body and the row and column models, the CSV and print export with the code they share with the file writers (about 27 KB), merged cells, freeze panes and named ranges (about 17 KB), the date picker (about 14 KB), the side panel, server rows and the English texts (about 12 KB each). Grids built for size alone (about 100 KB) carry far less: splitting those out further is left for later.

### Scroll frame times in a browser

`pnpm --filter gridnova-e2e bench` (after `pnpm --filter gridnova build`) opens a page with 1,000,000 rows in headless Chromium and scrolls one step per frame for 300 frames, recording the time between frames and Chromium's own script, style and layout time. `ROWS`, `FRAMES` and `BENCH_OUT=file.json` change it. On one laptop (Ryzen 9 8940HX, Playwright 1.66 Chromium, 1280 × 800 grid, display at 60 Hz):

| Case                                 | Median frame | p95 frame | Dropped frames | Script / frame | Style + layout / frame |
| ------------------------------------ | -----------: | --------: | -------------: | -------------: | ---------------------: |
| Smooth, 100 px a frame               |      16.7 ms |   16.7 ms |        1 / 300 |         1.0 ms |                 0.6 ms |
| Fling, 3,000 px a frame              |      16.7 ms |   16.7 ms |        0 / 300 |         4.9 ms |                 2.8 ms |
| Jump to a random place each frame    |      16.7 ms |   16.7 ms |        1 / 300 |         4.9 ms |                 2.8 ms |
| Sideways, 40 columns, 120 px a frame |      16.7 ms |   16.8 ms |        0 / 300 |         1.7 ms |                 1.4 ms |

Building the million rows took 0.7 s and `createGrid` 0.9 s. A frame that redraws every row in view (fling, jump) costs about 8 ms of the 16.7 ms budget; the row at the top of the view was missing in 1 frame of 300 in those two cases. Headless Chromium paints without a GPU, so paint and compositing are not in these numbers, and a slower machine or a 120 Hz display has less room.

### Firefox and WebKit

The bench runs in the three browsers of Playwright (`BENCH_BROWSERS=firefox` or a comma list runs fewer; `BENCH_OUT=out.json` writes `out.chromium.json`, `out.firefox.json`, `out.webkit.json`). Firefox and WebKit have no DevTools protocol, so script and layout time per frame are only measured in Chromium, and both round `performance.now()` to whole milliseconds. Same laptop, Playwright 1.66 (Firefox 162, WebKit 27.2 for Windows), 1,000,000 rows, one run while other work shared the machine (Chromium in the same run for comparison):

| Case                                 | Chromium median / p95 | Firefox median / p95 | WebKit median / p95 |
| ------------------------------------ | --------------------: | -------------------: | ------------------: |
| Smooth, 100 px a frame               |        16.7 / 16.8 ms |        8.3 / 10.5 ms |          58 / 64 ms |
| Fling, 3,000 px a frame              |        16.7 / 33.4 ms |        8.4 / 15.6 ms |          79 / 86 ms |
| Jump to a random place each frame    |        16.7 / 33.4 ms |        8.3 / 12.0 ms |          78 / 85 ms |
| Sideways, 40 columns, 120 px a frame |        16.7 / 16.8 ms |       17.3 / 46.3 ms |          66 / 78 ms |
| Push 20 prices, unsorted (call)      |          5.2 / 7.1 ms |             6 / 8 ms |            7 / 9 ms |
| Push, sorted by another column       |          5.4 / 7.3 ms |             6 / 8 ms |            6 / 8 ms |
| Push, sorted by the pushed column    |          138 / 158 ms |         254 / 836 ms |        208 / 284 ms |

Headless Firefox runs its frames at 120 Hz, not 60, so 8.3 ms is its full rate: smooth, fling and jump keep it; sideways scrolling over 40 columns drops to about 60 fps with some long frames (36 of 300 over 25 ms). WebKit for Windows (Playwright's build, software painting) takes 58–79 ms a frame whatever the grid does: a push that costs 7 ms of script still gives 33 ms frames, so its frame times measure that build, not the grid; Safari on a Mac needs its own run. The grid's own work per push (the call times) is close in the three browsers, except the push into the sorted column, where Firefox and WebKit are slower at the million-row totals and list copies.

### Server pushes in a browser

The same bench also pushes 20 new prices of rows in view with `applyTransaction` once a frame, for 120 frames, at 1,000,000 rows, and counts the row elements each push builds. Same laptop, before and after updates were drawn in place (the machine was busy with other work, so take the numbers as a ratio, not absolutes):

| Case                               | Median call before | Median call after | Median frame before | Median frame after | Rows built / push before | after |
| ---------------------------------- | -----------------: | ----------------: | ------------------: | -----------------: | -----------------------: | ----: |
| Unsorted                           |              54 ms |            3.6 ms |               50 ms |            16.7 ms |                       56 |     0 |
| Sorted by a column the push leaves |             156 ms |            3.0 ms |              167 ms |            16.7 ms |                       56 |     0 |
| Sorted by the pushed column        |             360 ms |            456 ms |              367 ms |             467 ms |                       56 |    56 |

Sorted by the pushed column, rows move, so the million rows were sorted again on each push; the difference between the two runs there is noise of the busy machine (a second pair of runs gave 444 and 462 ms).

Since the changed rows alone are moved (round 5), the same case on the same laptop, run after run in one session: a median call of 303 ms before, 97 ms after (p95 372 → 130 ms). Of what is left, about 7 ms moves the rows, 43 ms works the footer totals (`sum` of Qty, `avg` of Price) out over the million rows and 9 ms lays the rows in view out again; the rows still move, so the 56 rows in view are built again.

Since the totals of such a push come from the kept numbers (round 6), same case, same laptop, one session: a median call of 133 ms before, 42 and 45 ms after in two runs (p95 160 → 57 and 65 ms). `qty` holds whole numbers, so its sum moves by the difference; `price` has cents, so its average is added up again from its kept numbers (about a millisecond for a million).

Since a push that moves rows keeps the elements of the rows that stay in view (round 6), same case, same laptop, one session: 42 and 45 ms → 34 and 28 ms a call in two runs (p95 57 / 65 → 68 / 44 ms, noisy), rows built per push 56 → 0.3. The bench pushes the twenty rows that were at the top when it started; once they have moved away, the rows in view do not change. The rest of the call is not broken down; it includes copies of million-row lists (the displayed rows, the leaves, the row numbers) and the comparison of the old and new row order.

## Theming

Built-in variants: `gn-theme-dark`, `gn-theme-striped` and `gn-theme-borderless`; three complete themes are separate stylesheets (see [Theme presets](#theme-presets)). Combine them in `theme`, separated by spaces. Override the CSS variables on `.gn-root` (or your own class passed as `theme`):

```css
.my-theme {
  --gn-accent: #0f766e;
  --gn-header-bg: #f0fdfa;
  --gn-font-size: 14px;
}
```

The focused cell and a range of several cells each have one outline, drawn over the rows (merged cells included). Both are 1px by default; change them with `--gn-focus-border`, `--gn-range-border` (any CSS `border` value) and `--gn-focus-border-blur` (the focus outline color while the grid does not have the keyboard focus):

```css
.my-theme {
  --gn-focus-border: 2px solid var(--gn-accent);
  --gn-range-border: 1px dashed var(--gn-accent);
}
```

The range outline has the fill handle (a small square) on its last cell. The cell where the range started (the active cell) stays unfilled, as in Excel and AG Grid. To fill the whole range instead, set `--gn-range-active-bg: var(--gn-accent-soft)`.

### Theme presets

Three complete themes ship beside the default, each a class plus its own stylesheet, so a page loads only the one it uses. Load it after `gridnova/style.css` and put its class in `theme`; add `gn-theme-dark` for its dark variant:

```ts
import 'gridnova/style.css';
import 'gridnova/themes/ledger.css';

createGrid(host, { theme: 'gn-theme-ledger', columns, rowData }); // light
createGrid(host, { theme: 'gn-theme-ledger gn-theme-dark', columns, rowData }); // dark
```

| Class             | Stylesheet                   | Look                                                                                                                                                      |
| ----------------- | ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `gn-theme-ledger` | `gridnova/themes/ledger.css` | Neutral business: warm greys, ink-blue accent, square corners, a firmer line under the header, tabular figures in every cell.                             |
| `gn-theme-paper`  | `gridnova/themes/paper.css`  | A surface lifted by its shadow instead of a border, no vertical lines (except in spreadsheet mode), 14px type, rounded corners, teal accent.              |
| `gn-theme-ticker` | `gridnova/themes/ticker.css` | Data-dense: 12px type, uppercase 11px headers, slimmer toolbar, status bar and pager, tabular figures, amber accent (bright amber on near-black in dark). |

Each sets every colour variable (surfaces, text, lines, accent, row states, shadows, tooltips) and the chart slots `--gn-chart-1` … `--gn-chart-8`, light and dark, so no default colour shows through in the header, cells, selection, menus, filter popup, editors, calendar, toolbar, side panel, charts, status bar or dialogs. Beyond variables a preset has only the few rules variables cannot express (paper's shadow in place of the border, ticker's uppercase headers, square dialog corners in ledger and ticker…), each scoped to its class: loading a preset changes no other grid. The striped and borderless variants combine with them (`'gn-theme-paper gn-theme-striped'`).

Row and header heights are options, not CSS: give ticker `density: 'compact'` (or `rowHeight: 24, headerHeight: 28`), and paper looks best with `rowHeight: 40, headerHeight: 44`.

Every preset, light and dark, passes axe (WCAG 2.2 AA, colour contrast included) in every Storybook story (in dark, all but the two that paint light colours of their own) and in each pop-up, and keeps the system colours of a [forced-colors mode](#forced-colors-windows-high-contrast). Text colours keep 4.5:1 on every surface and tint they sit on, and the chart colours 3:1 against the background. The Storybook toolbar's **Grid theme** lists them.

**Starting your own theme from a preset.** Copy the preset's file (from `node_modules/gridnova/dist/themes/`) into your project, rename the class (`gn-theme-ledger` → `my-theme`) and change the values; load it instead of the preset. The variables are on `:is(.gn-root, .gn-chart-inline).my-theme`, which outranks the defaults whatever order the stylesheets load in, and a chart placed outside the grid takes them too. Two things to keep:

- the dark variant is the same class plus `gn-theme-dark` (`.my-theme.gn-theme-dark`), so the toggle stays one class;
- a theme that sets `--gn-focus-border` or `--gn-range-border` should set them inside `@media (forced-colors: none)`, as paper does: the stylesheet replaces them with `Highlight` outlines in a forced-colors mode, and a theme's more specific selector would otherwise win over that.

To change a few values of a preset rather than copy it, override them after it: `.gn-theme-ledger { --gn-accent: #7c2d12; }` with a selector at least as specific as the preset's (`.gn-root.gn-theme-ledger`).

### Forced colors (Windows High Contrast)

In a forced-colors mode the browser replaces every colour with a few system colours and drops box shadows, which would hide what the theme draws with a tint, a shadow or a masked background. Under `@media (forced-colors: active)` the stylesheet draws them again in system colours: the focus ring round the grid, the focused cell and the range outline (2px `Highlight`), selected rows, range cells and the headers of selected columns (filled with `Highlight`, text in `HighlightText`), checked boxes (a `Highlight` box with a `HighlightText` mark), grid lines (`GrayText`), icons (sort, filter, chevrons, menu marks: `CanvasText`), the corner marks of changed and invalid cells, focused menu items, the calendar's selected day and progress bars. It applies on its own, in every theme; your own CSS for these parts can use the same media query. A browser test checks it with the forced-colors emulation of Chromium, Firefox and WebKit.

### Styling the parts

Every element the grid draws has a class starting with `gn-`, so any part can be restyled from the page's own CSS, after `gridnova.css`. Menus, drop-downs, calendars and dialogs open inside the grid's root, so they are styled the same way. A test checks that no part is left without a class.

To style one grid of several, give it an `id` (or your own class in `theme`) and start the selectors with it:

```ts
createGrid(host, { id: 'orders', theme: 'my-grid', columns, rowData });
```

```css
#orders .gn-header-cell {
  font-weight: 700;
  text-transform: uppercase;
}
#orders .gn-row-odd {
  background: #fafafa;
}
.my-grid .gn-menu {
  border-radius: 8px;
}
```

Rows and cells carry what they show, to style one column or one row:

| Attribute     | On                                                                | Example                                 |
| ------------- | ----------------------------------------------------------------- | --------------------------------------- |
| `data-col-id` | header cells, body cells, pinned and footer cells, column letters | `#orders .gn-cell[data-col-id="price"]` |
| `data-row-id` | body rows, pinned rows and sticky group rows                      | `#orders .gn-row[data-row-id="42"]`     |

For classes that depend on the data, use `rowClass`, `cellClass` and `headerClass`.

**Selection cursors.** The parts whose click selects a whole column, row or every cell show Excel's solid arrow cursors: the column letters of [spreadsheet mode](#spreadsheet-mode) (`.gn-select-column`, an arrow down), the row numbers (`.gn-select-row`, an arrow right) and the "#" corner over them (`.gn-select-all`, an arrow down-right). The arrows are filled with the theme's `--gn-accent` and edged in white; a cursor image cannot read a CSS variable, so the grid draws them again with the accent it has each time the pointer comes over it (a theme switched later is picked up). Row numbers and the corner have them only with `enableRangeSelection`, when the click selects. The cursors are CSS variables, so a theme or one grid can change them, with a keyword after the image for browsers that cannot show it:

```css
#orders {
  --gn-cursor-select-column: url('/cursors/down.svg') 8 14, s-resize;
  --gn-cursor-select-row: pointer;
}
#orders .gn-select-column[data-col-id='total'] {
  cursor: not-allowed;
}
```

The main parts:

| Part                        | Class                                                                                                                      |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Grid                        | `.gn-root`, `.gn-scroller`, `.gn-content`                                                                                  |
| Header                      | `.gn-header`, `.gn-header-cell`, `.gn-header-leaf`, `.gn-header-group`, `.gn-header-label`                                 |
| Body, rows and cells        | `.gn-body`, `.gn-row` (`.gn-row-odd`, `.gn-row-even`, `.gn-row-selected`, `.gn-row-group`), `.gn-cell`, `.gn-cell-content` |
| Pinned panes and rows       | `.gn-pane-left`, `.gn-pane-center`, `.gn-pane-right`, `.gn-pinned-top`, `.gn-pinned-bottom`                                |
| Footer (totals)             | `.gn-footer`, `.gn-footer-cell`                                                                                            |
| "No rows" and loading       | `.gn-overlay`, `.gn-loading`, `.gn-loading-spinner`                                                                        |
| Toolbar                     | `.gn-toolbar`                                                                                                              |
| Status bar and pager        | `.gn-statusbar`, `.gn-pager`                                                                                               |
| Side panel                  | `.gn-side`, `.gn-side-tabs`, `.gn-side-body`, `.gn-side-item`, `.gn-side-chip`                                             |
| Group panel                 | `.gn-group-panel`, `.gn-group-chip`                                                                                        |
| Find bar                    | `.gn-find`, `.gn-find-input`, `.gn-find-check`                                                                             |
| Menus                       | `.gn-menu`, `.gn-menu-item`, `.gn-menu-separator`                                                                          |
| Filter menu                 | `.gn-filter-menu`, `.gn-fm-search`, `.gn-fm-item`, `.gn-fm-check`, `.gn-fm-label`                                          |
| Dialogs (row form, filters) | `.gn-dialog`, `.gn-form`, `.gn-filter-builder`                                                                             |
| Notes and tooltips          | `.gn-note-editor`, `.gn-tooltip`                                                                                           |
| Editors                     | `.gn-editor` (`.gn-editor-input`, `.gn-editor-checkbox`, `.gn-editor-combo`, `.gn-editor-textarea`)                        |
| Drop-downs and calendars    | `.gn-select`, `.gn-list`, `.gn-list-option`, `.gn-calendar`                                                                |
| Spreadsheet bar             | `.gn-sheet-bar`, `.gn-sheet-letter`, `.gn-select-column`, `.gn-select-row`, `.gn-select-all`                               |
| Charts                      | `.gn-chart`                                                                                                                |

The browser's developer tools show the class of any other part.
