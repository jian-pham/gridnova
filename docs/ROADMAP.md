# gridnova roadmap: closing the gaps with other grids

Status of the work that brings gridnova level with the commercial grids (AG Grid, DevExtreme,
Syncfusion, MUI X, Handsontable), after the validation work, all shipped in 1.0.0. Each item lists what it
adds, the decisions taken, and where it is documented once done.

How to use a feature: see the Storybook guide (`apps/storybook/src`); [API.md](API.md) says where the docs are. This file says what is planned and why.

## Status

| #   | Item                                         | Status | Docs (API.md)                          |
| --- | -------------------------------------------- | ------ | -------------------------------------- |
| 1   | Dependent options and server lookups         | done   | Column definition, Dependent options   |
| 2   | Transactions: server updates without dirt    | done   | Transactions                           |
| 3   | Full-row editing                             | done   | Full-row editing                       |
| 4   | Loading overlay                              | done   | Loading overlay                        |
| 5   | Filter builder (cross-column AND/OR)         | done   | Filter builder                         |
| 6   | PDF export                                   | done   | PDF export                             |
| 7   | Custom keyboard shortcuts                    | done   | Keyboard                               |
| 8   | Timeout for `asyncValidator`                 | done   | Asynchronous checks                    |
| 9   | Angular, Svelte and Web Component adapters   | done   | Frameworks; each package's README      |
| 10  | Spreadsheet features: notes, formats, sheets | done   | Cell notes, Cell formats, Excel export |
| 11  | Real-time collaboration hooks                | done   | Collaboration                          |
| 12  | Storybook                                    | done   | apps/storybook; CONTRIBUTING.md        |

## What changed against the plan

Decisions taken while building, beyond what the items above say. Details are in each
feature's section of API.md and in the commit bodies.

- **Keyboard (7): one default changed.** Modifiers now match exactly, so Ctrl+Alt+Z (AltGr+Z
  on some layouts), Ctrl+Shift+F/H/A/Y and Delete/F2 with modifiers no longer run grid
  actions. Redo keeps both Ctrl+Y and Ctrl+Shift+Z. Accepted because the loose matching fired
  actions on AltGr characters.
- **Adapters (9): Node and TypeScript.** Angular 22 and ng-packagr need Node 22.22 or later,
  so `engines` is `>=22.22` and CI runs Node 24 (Node 20 is past end of life). The Angular
  package has its own TypeScript 6.0; the rest stays on 5.9. ng-packagr is marked deprecated
  in favour of the Angular CLI library builder; switching needs an `angular.json` and is
  left for later. Every new core event needs an output added in `gridnova-angular` (its build
  fails until then), the other adapters pick events up by themselves.
- **Transactions (2):** `update` rows are partial; an `add` whose id exists is an update;
  with a `dataSource` only `update` applies, to loaded rows.
- **Notes and formats (10)** are data kept by row id, not view state: not in `getState`, not
  sent by `save()`. Copy, paste and fill move values only. The cell right-click menu exists
  only when `notes` or `userFormatting` is on.
- **PDF (6):** fonts are embedded whole (no subsetting) and content streams are not
  compressed, so a PDF with Arial regular and bold is about 2 MB. Text is cut with an
  ellipsis, not wrapped.
- **Filter builder (5):** opt-in menu entries (`filterBuilder: true`); the advanced filter is
  part of the saved state by default, like the column filters.
- **Collaboration (11):** `applyRemoteChanges` leaves an open editor open; an untouched editor
  over a remotely changed cell is marked stale and never writes its old value back.

## Known gaps after this round

Most were closed by item 29 in round 2.

- Row form: no server search for `lookup` columns.
- No font subsetting or stream compression in PDF; no `.otf` / `.ttc` fonts.
- No `cellMenu(params) => items` option to combine the built-in cell menu with an app's own.
- Shortcuts do not fire inside editors or the find bar.
- Adapters: server rendering untested; no CDN build of the element; icons cannot be framework
  components in Svelte and Angular.

## Rules for every item

- **Defaults do not change.** An existing grid behaves the same until it opts in.
- One item, one or more commits of its own (Conventional Commits, body says why, with the test
  count). A changeset per item: `minor` for a feature.
- Tests in `packages/core/test` (vitest + jsdom). On Node 26 run them with
  `NODE_OPTIONS=--no-experimental-webstorage` (Node's own `localStorage` hides jsdom's).
- `pnpm lint`, `pnpm typecheck`, `pnpm build` and the tests pass before a commit.
- Every user-visible text goes through `localeText` (`core/locale.ts`).
- No runtime dependencies in `gridnova` (core). Adapters depend only on their framework.

## 1. Dependent options and server lookups

Select and combo columns could only take a fixed `options` list.

- `options` also takes a function `(row) => options`, for lists that depend on the row
  (country → port). Use `dependsOn` so a change upstream rechecks the cell.
- New rule `{ type: 'inOptions' }` fails a value that is not among the row's options. It is a
  rule, not automatic, so existing select columns keep accepting any value.
- `lookup: { search(text, row, { signal }) → Promise<SelectOption[]>, minLength = 1,
delay = 250, label?(value, row) → string }` turns the combo editor into a server search:
  debounced, the older request aborted. The cell shows `formatter`, else `lookup.label`, else
  the label of an option seen before, else the raw value.

## 2. Transactions

`setRowData` replaces everything and `addRows` / `updateRow` / `deleteRows` count as the
user's changes (I/U/D). Data pushed by the server needs neither.

- `grid.applyTransaction({ add, update, remove }, { flash })` → `{ added, updated, removed }`.
  Not tracked as changes, not in the undo history.
- `update` on a row the user changed: the fields the user did not touch take the server value;
  the fields the user changed keep the local value, and the server value becomes their new
  baseline. When both changed the same field to different values the cell is marked as a
  conflict (`node.conflicts[colId]`, class `gn-cell-conflict`, event `cellConflict`).
- `remove` removes the row even if changed locally (event `rowsRemoved`). Unknown ids in
  `update` / `remove` are ignored and reported in the result.

## 3. Full-row editing

- `editType: 'cell' | 'row'` (default `'cell'`). In row mode starting an edit opens editors
  in every editable cell of the row; Tab moves between them; Enter saves the row as one undo
  step after checking every cell and `rowValidator` (invalid: stays open, cells marked);
  Escape cancels the whole row.
- `grid.startRowEdit(id, colId?)`, `grid.stopRowEdit(cancel?)`, `isRowEditing`. Events
  `rowEditStart`, `rowEditStop { cancelled }`.
- `rowEditActions: true` adds a column with Edit / Save / Cancel buttons.

## 4. Loading overlay

- Option `loading` and `grid.setLoading(on | text)`: an overlay over the body with a spinner,
  `aria-busy` on the grid. `localeText.loading`. Does not block the header.

## 5. Filter builder

Column filters are AND-ed, one condition tree per column. The builder adds a tree across
columns.

- Model: `AdvancedFilter = { op: 'and' | 'or', conditions: Array<AdvancedFilter |
{ colId } & FilterCondition> }`. Applied with the column filters (AND).
- `setAdvancedFilter(model | null)`, `getAdvancedFilter()`, `openFilterBuilder()`: a dialog to
  add conditions and groups, pick column, operator and value, switch AND/OR, apply or clear.
- Part of the saved state, and passed to a `dataSource` in its request.

## 6. PDF export

- `getPdfBytes(opts)` and `exportPdf(opts)`, the print options plus `pageSize`
  (`'a4' | 'letter'`) and `fonts`. Own PDF writer, no dependency.
- Header repeated on each page, columns scaled to the page width, group rows, page numbers.
- Unicode (Vietnamese) needs a TrueType font: `fonts: { regular, bold? }` embeds it
  (CIDFontType2, Identity-H, ToUnicode so text can be copied). Without one the built-in
  Helvetica is used and characters outside Latin-1 print as `?`.

## 7. Custom keyboard shortcuts

- `keyBindings: { [action]: 'Mod+Shift+F' | string[] | null }`: rebind or turn off the grid's
  own actions (`Mod` = Ctrl, or Cmd on a Mac).
- `grid.registerShortcut(keys, handler)` → remover, for actions of your own.

## 8. Timeout for `asyncValidator`

- `asyncValidationTimeout` (ms, default 15000). On timeout the request is aborted and the cell
  marked `localeText.asyncValidationTimedOut`, so `save()` can no longer wait forever.

## 9. Adapters

- `gridnova-angular`: standalone `<gn-grid>` component (inputs for the options, outputs for the
  events, the API through a template ref), built with ng-packagr.
- `gridnova-svelte`: Svelte 5 component, built with `@sveltejs/package`.
- `gridnova-element`: `<gridnova-grid>` custom element for any page or framework.
- All three join the `fixed` version group of the changesets config.

## 10. Spreadsheet features

- **Cell notes**: `setNote(rowId, colId, text | null)`, `getNote`, `getNotes`, initial
  `cellNotes`, a corner mark, shown in the tooltip, `notes: true` adds "Add / edit / delete
  note" to the cell menu. Undoable, event `noteChanged`.
- **Cell formats**: bold, italic, underline, text color, fill, alignment, set by the user on
  a range (`userFormatting: true`: Ctrl+B / I / U and a cell menu) or by
  `setCellFormat(cells, format)`. Undoable, initial `cellFormats`, event `cellFormatChanged`.
- **Excel**: notes and formats go into the exported file; `exportWorkbook([{ grid, sheetName
}])` writes several grids as the sheets of one file.

## 11. Collaboration hooks

The grid does not ship a server; it gives an app what it needs to wire one (WebSocket, CRDT,
BroadcastChannel).

- Local changes to send: the `cellValuesChanged` event (with `source`), unchanged.
- Remote changes to apply: `applyRemoteChanges([{ rowId, colId, value }])`, built on the
  transaction update path, conflicts marked as in item 2.
- Presence: `setPresence([{ id, name, color, rowId?, colId?, editing? }])` outlines the cells
  others are on, with their name.
- A playground page syncs two grids through `BroadcastChannel`.

## 12. Storybook

- `apps/storybook` with `@storybook/html-vite` (the core is framework-free), stories for every
  documented feature, with controls for the main options. `pnpm storybook` to run,
  `pnpm build-storybook` for a static site.
- Done: Storybook 11 with 53 stories in 11 groups, a toolbar theme switch, and a jsdom
  smoke test that renders every story (`pnpm --filter gridnova-storybook test`). CI builds
  the static site. The stories have not been checked in a browser yet; wrapper packages
  get a note story only.

## Order

Items 1–2, 4 and 8 share the data and validation layer; 3 and 7 share the editing and keyboard
layer; 5, 6, 9 and 10 are separate areas. They are built in parallel in those groups and merged
into `feat/grid-roadmap`. Item 11 builds on item 2, and item 12 comes last so its stories
cover everything.

---

# Round 2: the remaining gaps

Compared again with AG Grid, DevExtreme, Syncfusion, Handsontable and MUI X after 1.0.0. Built
on the branch `feat/grid-roadmap-2`, in parallel groups by subagents, each group merged into that
branch. The rules above still apply; **defaults still do not change** (every new behaviour is
opt-in) except where an item says otherwise.

## Status (round 2)

| #   | Item                                                   | Group | Status | Docs (API.md)               |
| --- | ------------------------------------------------------ | ----- | ------ | --------------------------- |
| 13  | Browser tests with Playwright                          | A     | done   | CONTRIBUTING.md             |
| 14  | Header text wrap and auto header height                | B     | done   | Column definition, Header   |
| 15  | Sticky group rows                                      | B     | done   | Grouping                    |
| 16  | Row animation                                          | B     | done   | Grid options                |
| 17  | Responsive columns (hiding priority, row details)      | C     | done   | Responsive columns          |
| 18  | Built-in translations (vi, ja, zh, ko, fr, de, es)     | C     | done   | Translations                |
| 19  | Row spans (`rowSpan`, editable)                        | D     | done   | Row spans                   |
| 20  | Aligned grids                                          | D     | done   | Aligned grids               |
| 21  | Combined column filters (multi-filter)                 | E     | done   | Filter popup                |
| 22  | Lazy tree children from the server                     | E     | done   | Tree data, Server-side data |
| 23  | More formula functions and A1 references               | F     | done   | Formulas                    |
| 24  | Richer charts (combo, second axis, pivot charts)       | F     | done   | Range charts                |
| 25  | Natural-language query hook                            | G     | done   | Natural-language queries    |
| 26  | Performance pass on 1,000,000 rows                     | G     | done   | Performance                 |
| 27  | PDF font subsetting and compression                    | G     | done   | PDF export                  |
| 28  | Word (.docx) export                                    | G     | done   | Word export                 |
| 29  | Leftover gaps of round 1                               | H     | done   | (each feature's section)    |
| 30  | Release readiness: docs site, packaging checks         | H     | done   | CONTRIBUTING.md, README.md  |
| 31  | Collapsible column groups                              | B     | done   | Column definition           |
| 32  | Live viewport data (push updates for rows in view)     | E     | done   | Live viewport data          |
| 33  | Group footers and a pinned grand total                 | E     | done   | Grouping                    |
| 34  | List view for narrow screens                           | C     | done   | List view                   |
| 35  | Built-in toolbar (search, density, export, columns)    | C     | done   | Toolbar                     |
| 36  | Server block cache, purge and refresh strategies       | E     | done   | Server-side data            |
| 37  | Spreadsheet mode: A/B/C headers, name box, formula bar | F     | done   | Spreadsheet mode            |
| 38  | Cell data type inference and hidden rows               | H     | done   | Column definition, Methods  |

## What changed against the plan (round 2)

- **13:** the browser tests found three real bugs, fixed first: an RTL page flipped the scroller
  (pinned columns on the wrong side and scrolling away), the RTL resize handle sat on the wrong
  edge, and `fitColumns` hid the overflow tooltip of the Tooltips story. 100 Playwright tests
  (every story plus 18 interaction tests).
- **16:** Web Animations instead of CSS transitions: rows are rebuilt on refresh, so a transition
  has no old position to start from.
- **19:** `rowSpan` reuses the merge runs of `merge`; on the same column `rowSpan` wins. A span
  stops at group rows, loading rows, `colSpan` cells and the page end.
- **20:** a grid that joins takes the layout of the first grid listed; vertical scroll, sort and
  filter are not shared.
- **21:** the model is `{ op: 'multi', filters }`, so every filter stays keyed by `op`.
- **23:** 190 functions plus aliases. Dates stay `Date` objects (not serial numbers); ranges in a
  cell show their first value (no spilling). Later closed (spreadsheet gaps, below): opt-in
  `dateSerials`, array arithmetic and spilling, named ranges, `Sheet2!A1` through workbooks.
- **26:** the bench runs in jsdom. At 1,000,000 rows: sort 1,633 → 253 ms, grouping
  2,726 → 551 ms, CSV 18,773 → 7,750 ms, an edit under tree totals 3,076 → 3 ms. Browser frame
  times were not measured.
- **27:** subsetting and compression are on by default; a Vietnamese page is 40 kB (was 2 MB).
- **36:** no new `cacheBlockCount`: `serverMaxBlocks` already is that limit. Fixed on the way: a
  limit smaller than the view made the grid reload on-screen blocks forever.
- **38:** `inferTypes` never converts data; hidden rows are not saved in the state and not
  supported with a `dataSource`.
- Merge fixes: the toolbar, sheet bar and group panel now stack (they overlapped); header levels of
  `autoHeaderHeight` sit under the spreadsheet letter row; incremental tree totals fall back to a
  full pass with hidden rows or a grand total row; the copy-only filter path respected hidden rows.

## Known gaps after round 2

- Translations other than Vietnamese have no native-speaker review.
- Group total rows are not drawn with a `dataSource` (the grand total row is). Done in round 3.
- Sticky group rows and the column-group chevron have no keyboard path. Done in round 3.
- Excel export writes formula results, not formulas.
- Excel export (`includeCellStyles`) writes what rules and `cellStyle` gave each cell, not Excel
  conditional formatting, so a value changed in Excel keeps its old color; of `cellClass` only
  the built-in `gn-cf-*` classes go in. Row-dependent option lists get no dropdown.
- Excel import does not read theme colors, number formats, borders or fonts.
- `expandAll()` does not trigger lazy tree loads. Done in round 3.
- Only Chromium is in the browser tests; touch is not tested. Done in round 3.
- The CI, Pages and release workflows have not run on GitHub yet.
- Spreadsheet mode, after the Handsontable / Excel comparison (insert and delete columns, merge
  cells, freeze panes, named ranges, arrays and spilling, serial dates and workbooks are built,
  see API.md): inserting or deleting a column and merging cannot be undone, and the formulas it
  rewrites are not tracked as edits; rows cannot be inserted from the menu; merged areas follow
  display order and are not saved in the state; frozen rows are the first rows in view and cannot
  be row-dragged; `A1#` spill references, spill outlines and Excel structured references are
  missing; fill and paste still do not shift relative references; Excel export writes no
  formulas; the browser tests do not cover freeze panes or merging yet.

## 13. Browser tests with Playwright

jsdom does no layout, so a grid of height 0 or an undrawn merged cell passed every test. Add
`apps/e2e` (Playwright, Chromium only by default) driving the Storybook stories (static build
served locally): every story renders a grid of non-zero size with cells, no console errors; plus
real interaction tests for the core flows (scroll virtualization, resize and fit, sort, filter
popup, cell editing with validation tooltip, range select + copy, fill handle drag, row drag,
pinned columns, merged cells, keyboard navigation) and screenshot-free assertions (geometry and
DOM, not pixels, so they do not flake across machines). Root script `pnpm e2e`; a CI job.

## 14. Header text wrap and auto header height

Column options `wrapHeaderText` and `autoHeaderHeight`: long header text wraps, and the header
row grows to the tallest header (group rows too). Default off: headers keep one line with an
ellipsis.

## 15. Sticky group rows

Option `stickyGroupRows: true`: while scrolling inside a group (grouping or tree data), its group
row (and its parents' rows, stacked) stays pinned under the header, clickable to collapse. Default
off.

## 16. Row animation

Option `animateRows: true`: rows slide to their new place after sort, filter, group open/close,
row drag, insert and remove (CSS transform transitions on the virtual rows; no animation for rows
entering from outside the viewport, and none when `prefers-reduced-motion`). Default off.

## 17. Responsive columns

Column `hidingPriority: number` and grid `responsive: true`: when the columns do not fit, the
lowest-priority columns hide first (never below one data column); hidden values are shown in an
expandable row detail ("+" button in a new special column, keyboard accessible). Off by default.

## 18. Built-in translations

**Removed on 2026-12-25:** the package ships English only. An app passes its own `localeText`.

`gridnova/locales/{vi,ja,zh,ko,fr,de,es}` export a complete `LocaleText` each (every key of the
English text, checked by a test that compares key sets), plus number/date locale hints. Usage:
`localeText: vi`. Core stays English by default; locales are separate entry points so they are
tree-shaken.

## 19. Row spans

Column `rowSpan: (params) => number`: a real cell over several rows (one value, editable, one
focus stop), unlike `merge` which is visual. Works with virtualization (the spanning cell is kept
while any of its rows is in view), with pinned columns, selection, copy and export (Excel merged
cells, PDF and print draw it once).

## 20. Aligned grids

Option `alignedGrids: Grid[]` (both ways): horizontal scroll, column widths, order, visibility and
pinning follow each other, so a totals grid or a second header grid stays lined up.

## 21. Combined column filters

Filter type `multi`: a column's popup shows several filters (for example text condition and the
value list) combined with AND; model `{ type: 'multi', filters: [...] }`, saved in the state, sent
to a `dataSource`.

## 22. Lazy tree children

Tree data with `getChildren(parent) => Promise<rows>` (or `dataSource` with `params.parentId`):
children load when a parent opens, with a loading row, error retry, and `refreshChildren(id)`.
`isParent(row)` says which rows can open.

## 23. Formulas

Add the common spreadsheet functions (text, math, statistics, date, lookup: `VLOOKUP`, `XLOOKUP`,
`INDEX`, `MATCH`, `SUMIF(S)`, `COUNTIF(S)`, `AVERAGEIF(S)`, `IFERROR`, `ROUND*`, `TEXT`, `DATE`,
`EOMONTH`, …, aiming at well over 100) and A1-style references (`=B3*C3`, ranges `SUM(C1:C10)`,
`$` absolute parts) next to the field-name form, with recalculation on change and cycle errors.

## 24. Richer charts

Combo charts (bar + line), a second value axis, stacked and 100% stacked bars, area and scatter,
and charts of the pivot result (`openPivotChart`). Still SVG, still no dependency.

## 25. Natural-language query hook

Option `queryAssistant: (question, context) => Promise<GridQuery>` and `grid.ask(question)`:
the app sends the question and a description of the columns to its own LLM and returns sort,
filter (including the advanced filter), grouping and pivot; the grid validates and applies it
(unknown columns rejected), with undo. A small input in the status bar or side panel when
enabled. No provider, no key, no network in core.

## 26. Performance

Benchmarks at 1,000,000 rows (sort, filter, group, scroll frame time with Playwright tracing);
remove hot spots found. Canvas rendering is out of scope (see "Rejected" below).

## 27. PDF subsetting and compression

Embed only the glyphs used (TrueType subsetting) and Flate-compress content and font streams,
with a small own deflate (no dependency). Target: a Vietnamese one-page export under 100 kB.

## 28. Word export

`exportWord(opts)` / `getWordBytes(opts)`: a `.docx` with the table (header groups, formats,
totals, group rows), page orientation and margins; own writer, no dependency.

## 29. Leftover gaps of round 1

Row form search for `lookup` columns; `cellMenu(params) => items` to combine the built-in cell
menu with the app's own; shortcuts registered with `registerShortcut({ inEditors: true })` fire
inside editors and the find bar; an IIFE/CDN build of `gridnova-element`; icons as framework
components in Svelte and Angular.

## 30. Release readiness

A GitHub Pages workflow that publishes the Storybook and the API docs (not triggered here),
`pnpm pack` checks that each package's tarball has its types, CSS and README, and an npm publish
dry run in CI. Publishing itself is left to the owner.

## 31. Collapsible column groups

A header group with `openByDefault` and child columns marked `columnGroupShow: 'open' | 'closed'`
gets an expand/collapse chevron; `setColumnGroupOpened(groupId, open)`, event
`columnGroupOpened`, saved in the state. (AG Grid, Handsontable.)

## 32. Live viewport data

`viewportSource: { subscribe(range, push) => unsubscribe }`: the grid tells the server which rows
are in view and the server pushes values for only those rows (stock tickers, monitoring). Works
with flash. (AG Grid viewport row model.)

## 33. Group footers and grand total

`groupTotalRow: 'top' | 'bottom'` puts each group's totals in a footer row under the group, and
`grandTotalRow: 'top' | 'bottom' | 'pinnedBottom'` adds an overall total. (AG Grid, MUI X,
DevExtreme.) Existing footer totals keep working.

## 34. List view

`listView: { renderer, breakpoint }`: below a width (or always) rows render as cards from a
renderer instead of a table, keeping sort, filter, selection and virtualization. (MUI X.)

## 35. Toolbar

`toolbar: true | ToolbarItem[]`: a bar above the grid with quick search, density (compact /
standard / comfortable via a new `density` option), column chooser, filter builder, export
(CSV, Excel, PDF, Word), print, undo/redo and custom items. (MUI X, DevExtreme, Syncfusion.)

## 36. Server cache

Server blocks kept in an LRU cache (`cacheBlockCount`), `refreshServerRows({ purge })` and
`applyServerTransaction` to update loaded blocks without a reload, and keeping the scroll
position and open groups after a refresh. (AG Grid SSRM.)

## 37. Spreadsheet mode

`spreadsheet: true`: column letters (A, B, C…) over the headers, row numbers, a name box showing
the active cell (and accepting `B12` to jump) and a formula bar that edits the raw value or
formula of the active cell. Pairs with item 23. (Handsontable.)

## 38. Data type inference and hidden rows

Without `type`, a column infers number, date, boolean or text from the first rows (opt-in
`inferTypes: true`) and gets the matching editor, filter and format. `hideRows(ids)` /
`showRows(ids)` hide rows without filtering them (kept in exports only when asked).
(AG Grid cell data types, Handsontable hidden rows.)

## Rejected in round 2

- **Canvas rendering** (as Glide or RevoGrid): a second renderer would double every feature
  (editors, renderers, ARIA, selection). DOM virtualization handles a million rows if the row
  model is fast; item 26 checks that.
- **Bundling an AI provider**: keys and network belong to the app; core only defines the hook.
- **Actually publishing to npm / deploying Pages**: outward-facing, needs the owner.

---

# Pivot analysis

The pivot could only show plain aggregates of plain fields, compared with the pivots of AG
Grid, DevExtreme PivotGrid and Syncfusion. Done on `feat/pivot-analysis`; documented in API.md
under Pivot.

| Gap                                             | Done as                                                         |
| ----------------------------------------------- | --------------------------------------------------------------- |
| No "% of total / row / column", "running total" | `showAs` on a pivot value                                       |
| No calculated fields (margin = revenue − cost)  | `calculate` on a pivot value, `id` to name inputs, `hidden`     |
| No drill-down to the rows behind a number       | `pivotDrillDown`, `getPivotCellRows`, `openPivotDrillDown`      |
| No date grouping (year, quarter, month, week)   | `'field:interval'` names in `groupBy`, pivot `rows` / `columns` |

Decisions:

- **Intervals are part of the name** (`'orderDate:month'`), not a column option. One date column
  can then be grouped by year and by month at once, the names work in `groupBy`, the pivot, the
  saved state, the query assistant and a data source request without new shapes. Rejected: a
  `groupInterval` column option (one interval per column, so year → month needed two columns,
  the very workaround this removes).
- **`year`, `quarter`, `month`, `week` and `day` cut the timeline**; `quarterOfYear`,
  `monthOfYear` and `dayOfWeek` repeat. Rejected: DevExtreme's "month = 1–12" only, which
  silently merges March of every year when no year field is above it.
- **Calculated values use the aggregated values**, not the source rows (Excel's calculated
  fields), so totals recalculate from totals. A value sees the plain values and the calculated
  ones listed before it (no cycles possible).
- **Running totals add the cells' values** down the pivot's own row order, restarting per row
  group; they do not follow a sort the user applies to the pivot.
- **Shares divide by totals over every pivoted row**, not by what a filter on the pivot rows
  leaves on screen.

Known gaps:

- With a `dataSource`, `showAs`, `calculate` and `hidden` values are dropped (with a warning)
  and drill-down is off: the server would need to work them out.
- No "% of parent row", "difference from" or "rank" for `showAs`.
- Calculated values are functions, so they are not kept by `getState`, and a later value's
  column id moves down one when the state is put back.
- The drill-down dialog has no keyboard trap outside `showModal` (older browsers) and was
  checked in jsdom only, not in a browser.
- Bench not re-run: grouping only changed its column lookup.

---

# Round 3: proof, browsers, charts and AI hooks

What a buyer checks after the features: does it run under a strict Content Security Policy,
on the server, in every browser, with a screen reader; plus the open behaviour gaps of round 2,
the charts against AG Grid's Integrated Charts, and two AI hooks the other grids have. Built
on `feat/round-3-gaps`, one item at a time, merged into `master` at the end. The rules above
still apply: every new behaviour is opt-in.

## Status (round 3)

| #   | Item                                                      | Status |
| --- | --------------------------------------------------------- | ------ |
| 39  | `expandAll()` loads lazy tree children                    | done   |
| 40  | Group total rows with a `dataSource`                      | done   |
| 41  | Keyboard path to sticky group rows and group chevrons     | done   |
| 42  | Strict CSP: no inline styles the policy blocks, and tests | done   |
| 43  | Server rendering of the adapters, tested                  | done   |
| 44  | Firefox, WebKit and touch in the browser tests            | done   |
| 45  | Frame time measured in a real browser                     | done   |
| 46  | Accessibility: axe in the browser tests, conformance docs | done   |
| 47  | More chart kinds                                          | done   |
| 48  | Chart export (SVG, PNG) and charts in Excel and PDF       | done   |
| 49  | Chart cross-filter                                        | done   |
| 50  | Chart format panel                                        | done   |
| 51  | AI column hook                                            | done   |
| 52  | Smart paste hook                                          | done   |
| 53  | Agent tools: the grid's actions as tool definitions       | done   |

Not doable here, and left for people: a native-speaker review of the translations other than
Vietnamese; testing with NVDA, JAWS and VoiceOver; a VPAT signed by an auditor.

## 39. `expandAll()` and lazy tree children

`expandAll()` opened only rows whose children were already there. It now opens every row that
`isParent` says can open and loads it; rows that arrive while "all open" is in force open too,
until `collapseAll()` or new data. In memory every level loads (as `defaultExpanded`
does); with a `dataSource` only the blocks in view load, as for any open row.

## 40. Group total rows with a `dataSource`

`groupTotalRow: 'bottom'` with server groups: a total row under each open group's rows, with
the totals the server sent on the group row, as in memory.

## 41. Keyboard for sticky group rows and the column-group chevron

The pinned copies of group rows and the chevron of a collapsible column group could only be
clicked; the header as a whole had no keyboard path (sort, filter, menu were mouse only).

- **Header keyboard:** Up on the first row moves into the header (WAI-ARIA grid pattern: the
  header row is a row of the grid). Enter sorts or opens a collapsible group, Alt+Down the
  filter, Shift+F10 the menu. Rejected: making the chevron a Tab stop, which would put one Tab
  stop per group in the page and still leave sort and filter without a key.
- **Sticky group rows:** Alt+Up goes to the focused row's group row; Left then closes it, as a
  click on its sticky copy does. Rejected: a key that closes the group from inside it, since it
  would move the focus to a row the user did not pick.

## 42. Strict CSP

The grid sets many styles. Styles set through the CSSOM (`el.style.x = …`) are allowed by
`style-src 'self'`; `style="…"` in markup, `setAttribute('style')` and injected `<style>`
elements are not. Remove the blocked ones (or take a `nonce`), and add a browser test that
serves the stories with `style-src 'self'` (no `'unsafe-inline'`) and fails on any violation.

Done: Storybook's own page has inline scripts and styles, so the test serves a page of its own
(`apps/e2e/csp`) that loads the core build and drives 45 steps. It found one real refusal, the
chart colors (a `style` attribute on each SVG mark), now set through the CSSOM. The adapters
lost their `style` attributes (Angular also its injected `<style>`), and the CDN element build
takes the script's nonce. **Not done:** `print()` writes a `<style>` into its frame and stays
unstyled under the policy; `ExportService.ts` had uncommitted work in the main checkout, so it
was left alone.

## 43. Server rendering of the adapters

React, Vue, Svelte, Angular and the custom element are imported and rendered on Node without a
DOM; the grid starts on the client. A test per adapter.

Done: every adapter already deferred the grid to the browser; nothing broke. The tests pin the
markup (`<div class="gn-host">`, no `style`), and React and Vue also hydrate server markup in
jsdom without a mismatch warning. Svelte's tests run as two Vitest projects (client with the
`browser` condition, server without). `@angular/platform-server` is a new dev dependency of
`gridnova-angular`. Not tested: meta-frameworks (Next.js, Nuxt, SvelteKit, Angular SSR builds).

## 44. Firefox, WebKit and touch

Playwright projects for Firefox and WebKit, and a touch project (tap to select, long press,
swipe to scroll).

Done: every test runs in Chromium, Firefox and WebKit, plus six touch tests on a phone
(Chromium, touch from the DevTools protocol). The first run failed 23 tests in Firefox and
WebKit. Fixed in the grid: Safari's "ResizeObserver loop" page error (16 of them), and a paste
with no text (an image) that cleared the range. Fixed in the tests: the clipboard (Firefox and
WebKit grant no clipboard permission; the copy and paste events are read and sent instead), and
clicks on cells that live updates keep replacing. Still open, marked in the tests:

- **Firefox, right to left:** the column resize handle does not get the mouse (the events go to
  the header pane, although `elementFromPoint` finds the handle), so columns cannot be resized
  by dragging. `test.fail` marks it.
- **Firefox:** the cell menu opens 3 px lower than the pointer inside a transformed page.
- **`applyTransaction`** draws the header and every row in view again on each call (only an
  open editor's row is spared), so under fast pushes a cell element is replaced between the
  two clicks of a double click. `viewportSource` updates only the changed rows.

## 45. Frame time in a real browser

The 1,000,000-row bench ran in jsdom, which has no layout or paint. A Playwright script scrolls
the grid in Chromium and records frame times (median, p95, longest).

Done: `pnpm --filter gridnova-e2e bench` (`apps/e2e/bench`). At 1,000,000 rows every case holds
60 fps (median 16.7 ms, 0–1 dropped frames of 300); a frame that redraws every row in view costs
about 8 ms of script, style and layout. Numbers and limits in API.md, Performance. Not done:
Firefox and WebKit, a GPU, a 120 Hz display.

## 46. Accessibility

axe-core over every story in the browser tests; fix what it finds. A conformance report against
WCAG 2.2 AA (self-assessed, marked as such) in the VPAT layout, so a buyer has a starting
document; it says plainly that screen readers were not tested.

Done: `apps/e2e/tests/a11y.spec.ts` runs axe (WCAG 2.0–2.2, A and AA) over the grid in all 16
stories and in its pop-ups; the first run failed 16 of 18. What it found, and the fixes:

- **The grid role held the whole widget:** toolbar, group panel, pager, status bar, pop-ups and
  dialogs were children of the `grid`, which may own only rows. The role, the Tab stop and
  `aria-activedescendant` moved from `.gn-root` to the scroller inside it (`.gn-scroller`, also
  `api.elements.scroller`), which holds only the header, rows and footer. `root.focus()` passes
  the focus on, so code that focused the root keeps working; keyboard events dispatched on the
  root itself (only tests do that) no longer reach the grid. Rejected: hiding the chrome from
  assistive technology (`aria-hidden`), which would hide working buttons; moving the chrome
  out of the root, which would change every application's layout.
- Toggles carried `aria-expanded` on a role-less span: the row or cell now says it is open and
  the arrow is hidden. Check boxes, progress bars and editors had no name: they take the column
  header, "Select row" or "Select all rows" (two new texts, in all eight languages). The filter
  row's cells became `gridcell`s; the filter popup's value list a `group`, not a `listbox`.
- Contrast: `--gn-fg-muted` and `--gn-fg-subtle` darkened to 4.5:1 or more on every light
  background, tag and conditional-format text mixed with the text colour.
- Not found by axe but fixed for the report: Escape now hides a tooltip (WCAG 1.4.13).

The report is [ACCESSIBILITY.md](ACCESSIBILITY.md): self-assessed, not audited, screen readers
not tested. Its gap list (announcing sort and filter, column-group headers for assistive
technology, keyboard column resize, forced colours) is the next work here.

## 47–50. Charts against AG Grid's Integrated Charts

- **47:** doughnut, histogram, waterfall, treemap, heatmap, radar, box plot. Still SVG, no
  dependency.
- **48:** `chart.toSvg()`, `chart.toPng()` and a download button; charts open in the grid can be
  put into the Excel and PDF exports.
- **49:** opt-in cross-filter: clicking a bar or slice filters the grid to that category.
- **50:** a format panel in the chart: series shown, colors, axis titles and range, legend
  position, data labels.

Done. The drawing moved into `chartKinds.ts` (one drawer per kind, each told its area) and
`chartParts.ts` (axes, legend, labels); `drawChart` lays out the legend and gives the kind the
rest, which is what made legend positions and the format possible.

- **47:** all seven kinds, still SVG without a dependency. Decisions: the histogram bins the
  first series only (Sturges' rule, round edges); the waterfall ends with a total bar; the
  heatmap is categories down and series across, as the grid shows them; the box plot draws
  one box per series (whiskers at 1.5 IQR, Tukey). Rejected: a charting library (ECharts,
  Chart.js): 200–900 kB for kinds that take a few hundred lines here, and a second theming
  system next to the CSS variables.
- **48:** `toSvg()` writes the theme's computed colors and fonts on each element, so the file
  looks the same outside the page; `toPng()` / `toCanvas()` draw that SVG on a canvas. In
  Excel the charts are pictures under the rows; in the PDF, pictures on pages after the table
  (RGB image XObjects, the canvas's pixels composited on white). Only the async exports can
  draw them. Rejected: native Excel charts (DrawingML chart parts): they would follow edits in
  Excel, but need a chart part per kind and several kinds (treemap, box plot, waterfall) only
  exist in the newer `cx:` format that older Excel and LibreOffice cannot open. A picture
  looks the same everywhere. Worth doing later for bar, line and pie.
- **49:** `crossFilter: true` on a range chart: a click on a category's mark sets an `in`
  filter on the range's text column, a second click clears it, others are dimmed. The chart
  keeps the rows it was opened on, so it still shows every category while the grid is
  filtered. Not done: pivot charts (a category there is several row fields), keyboard access
  to the marks.
- **50:** the Format button opens a side panel (series shown, colors as `<input type="color">`,
  legend place, data labels, axis titles, value range); `setFormat` / `getFormat` /
  `format` do the same from code, so an app can store a user's chart. 31 new texts in all
  eight languages.

## 51–53. AI hooks

As with item 25, no provider in core: the app passes a function.

- **51:** an AI column: a column whose values a hook fills row by row (the app calls its LLM),
  with loading and error states, a cache by row, and a way to fill again.
- **52:** smart paste: free text on the clipboard goes to a hook that returns field values for
  one or more rows; the grid checks them as it does any paste.
- **53:** agent tools: the grid's actions (sort, filter, group, read rows, edit) as tool
  definitions with JSON schemas, in the shape MCP and the LLM APIs take, and one function that
  runs a tool call against the grid. The app wires them to its own agent or MCP server.

Done, as three hooks with no provider; the request's "MCP" was read as agent / MCP tool
definitions (53), not as shipping an MCP server.

- **51:** `ColumnDef.ai = { fill, prompt, batchSize, concurrency, dependsOn }`. Rows are asked
  when drawn blank, so a million-row grid does not call the model a million times;
  `fillAiColumn` fills the rest on purpose. Values are written to the row as data, not as
  edits (no undo step, row not marked changed): they are derived, like a computed column, and
  an undo of the user's edit should not undo the model's answer. `dependsOn` defaults to every
  other column, so a changed row is asked again. Rejected: a `valueGetter` returning a promise
  (one call per cell, no batching, values gone on every redraw); a cache in localStorage
  (stale across sessions and a place row data would leak to; the row itself is the cache).
  Not done: a server-side data source's rows are filled only while they are loaded; the
  workbook's formulas do not see an AI value until the next recalculation.
- **52:** `smartPaste(text, context)` → rows keyed by column id or field. Ctrl+Shift+V uses the
  browser's paste event, so no clipboard permission prompt; the menu item and the API read the
  clipboard API. `into: 'rows'` goes through `edits.apply(…, 'paste')`, so it is checked and
  undone like any paste. Rejected: the grid parsing free text itself (that is the model's
  job, and every provider's structured output differs); a form-filling UI (the row form
  already exists and can be opened on the added row).
- **53:** eight tools (`describe_grid`, `read_rows`, `summarize_column`, `set_view`,
  `reset_view`; with `edits: true` also `update_cells`, `add_rows`, `delete_rows`) in MCP's
  `tools/list` shape, and `runAgentTool` returning MCP `tools/call` results;
  `agentToolsAs` maps them to the Anthropic and OpenAI shapes. `set_view` reuses the
  query assistant's checks, so a model gets the same error texts back. Rejected: an MCP server
  in core (it needs a transport, a process and a dependency on the SDK; the app already has
  one, and a browser grid cannot be a stdio server); one tool per grid method (60+ tools
  overwhelm a model's choice; these cover reading and shaping the view); edits on by
  default (an agent changing data should be the app's explicit choice).

---

# Round 4: polish of what is built

After round 3 the feature list matches the commercial grids; what is left are the known gaps
those rounds wrote down. Built on `feat/round-4-gaps`, in parallel groups (each in its own
worktree and branch), merged into it and then into `master`. The rules above still apply:
every new behaviour is opt-in unless an item says it fixes a bug.

## Status (round 4)

| #   | Item                                                           | Group | Status |
| --- | -------------------------------------------------------------- | ----- | ------ |
| 54  | Fill and paste shift relative A1 references                    | A     | done   |
| 55  | Undo for inserting / deleting columns and merging              | A     | done   |
| 56  | Insert rows from the cell menu; merged areas in the state      | A     | done   |
| 57  | `applyTransaction` redraws only the rows it changed            | B     | done   |
| 58  | Firefox: RTL resize handle, cell menu offset                   | B     | done   |
| 59  | `print()` under a strict CSP                                   | B     | done   |
| 60  | Live-region announcements for sort, filter and grouping        | C     | done   |
| 61  | Column group headers for assistive technology                  | C     | done   |
| 62  | Keyboard column resize                                         | C     | done   |
| 63  | `forced-colors` styles                                         | C     | done   |
| 64  | Excel export writes formulas                                   | D     | done   |
| 65  | Excel export writes conditional formats as Excel rules         | D     | done   |
| 66  | Excel import reads number formats, fonts, fills and borders    | D     | done   |
| 67  | Pivot `showAs`: % of parent, difference from, rank             | E     | done   |
| 68  | Charts: keyboard access to marks; cross-filter on pivot charts | E     | done   |

Left for people, as in round 3: screen-reader testing and an audited VPAT; a native-speaker
review of the translations; pushing, CI on GitHub and publishing to npm.

## 54. Fill and paste shift relative references

Dragging the fill handle down from `=B1*C1` gives `=B1*C1` again; Excel gives `=B2*C2`.
Fill, copy-paste inside the grid and the fill-down shortcut move the relative parts of A1
references by the offset between source and target cell; `$` parts stay. A reference moved off
the sheet becomes `#REF!`. Field-name formulas (`=qty*price`) are relative to the row already
and do not change. Paste from outside the grid (text from Excel) is taken as it is.

Done: `shiftReferences` (exported) moves references through the tokens, so names, functions,
quoted text and fields that look like addresses stay. The offset is counted in sheet rows and
columns (data order, definition order), the coordinates formulas read, so a fill after sorting
still points each formula at its own row. `#REF!` in a formula now reads as that error (it gave
`#ERROR!`, also after deleting a column). Copy keeps the range's formulas beside the text and a
paste of the same text uses them; other text is parsed as before. A cut moves its formulas
unchanged and pastes once, as in Excel. There was no fill-down shortcut: `fillDown()` /
`fillRight()` were added, bound to Ctrl+D / Ctrl+R in spreadsheet mode only (other grids leave
the keys to the browser). Rejected: formulas on the system clipboard (other apps would get
addresses that mean nothing to them). Found on the way and fixed first: undo wrote a typed
formula's result back instead of the formula. Not done: pasting formulas from one grid of a
workbook into another (the other grid takes the text).

## 55. Undo for structure changes

Inserting or deleting a column and merging / unmerging cells become undo steps, together with
the formulas the insert or delete rewrote, so one Ctrl+Z puts the sheet back exactly. The
rewritten formulas count as edits (cells marked changed) only if they are cell values, not
column `formula`s.

Done: `History.batch` makes what a change pushes one entry, and a `sheet` entry replays a
snapshot of the column tree, pins and hidden columns, merged areas and the grid's and the
workbook's names. The rewritten cells of the grid go through `rows.setValue` (marked changed,
unmarked by undo); those of linked sheets are restored untracked, each sheet keeping its own
change tracking. Undo restores the shape before writing old formulas back; redo the other way
round. Merged areas had to move to ids for this (an undo after a sort would have put an area
back over other cells), so that part of 56 came here. Also fixed: the grid's `names` option was
not rewritten (only the engine's copy). Rejected: whole-row snapshots (undo would also revert
edits made to other cells of those rows in between). Not done: column widths and a moved column
order are not kept through an insert or its undo (as before).

## 56. Rows from the menu; merges in the state

"Insert row above / below" and "Delete row" in the cell menu of spreadsheet mode (undoable,
tracked as I/D). Merged areas are kept by row id and column id (not display position) and saved
in `getState` / `persistState` as a `merges` part.

Done: `grid.insertRow(rowId, side, data?)` and the menu add through `addRows` (I); Delete row
deletes the selected range's rows, or the cell's, through `deleteRows` (D). References follow
their rows, as in Excel, remapped by row identity before and after: rows after an inserted row
move on; a removed new row gives `#REF!`; rows marked deleted keep their number until saved. An
insert inside a merged area widens it. `spreadsheet.newRow` gives the new row's object. Merged
areas keep `rowIds` / `colIds`; one whose rows a sort parts or turns around is not drawn until
they are back; areas given by spans are read against the display when their anchor first
shows. The `merges` state part appears only when there are areas or in spreadsheet mode, so
other grids' saved state is unchanged. Browser tests now cover freeze panes, merged cells and a
filled formula. Not done: a menu on the row numbers, inserting several rows at once, and
reference rewriting for `addRows` / `deleteRows` called from code.

## 57. `applyTransaction` redraws only changed rows

Each call redrew the header and every row in view, so under fast pushes a cell element was
replaced between the two clicks of a double click. Rows that only changed values are updated
in place (as `viewportSource` does); adds, removes and moves still lay out again. Bench the
1M-row push case before and after.

Done: `viewportSource` did not update in place either: it rebuilt the changed rows' elements.
Now a changed row's cells are drawn afresh and written into the elements already there (classes,
attributes, CSSOM styles, children; a running flash keeps its start), so no element under the
pointer is replaced; the header is not touched. The row pipeline is skipped when no sort, column
filter or grouping reads a written field (plain fields only; no quick or advanced filter, tree,
pivot, sheet formulas): totals move by the difference. Otherwise the rows are worked out again and
drawn in place when none moved, laid out again when one did. `applyRemoteChanges` and the
viewport feed take the same path. Rows with merged cells, `autoHeight` or `rowStyle` are still
rebuilt, and mounted framework cells get a new element. A new e2e test double-clicks Price cells
with pushes every 50 ms: it timed out before (the element never stayed) and passes in the three
browsers. Bench (`pnpm --filter gridnova-e2e bench`, 20 prices a frame at 1M rows): a push took
54 ms unsorted and 156 ms sorted by another column, now 3.6 and 3.0 ms, and builds 0 rows instead
of 56; sorted by the pushed column it still sorts the million rows (360–460 ms, noise of a busy
machine). Rejected: diffing the new row's HTML against the old (a string per cell, and listeners
on cell content would be lost); skipping the pipeline only when nothing is sorted (a sort on a
column the push does not write is the common live-price case).

## 58. Firefox fixes

In right to left the column resize handle does not get the mouse (marked `test.fail`); the cell
menu opens 3 px low inside a transformed page. Fix both and remove the `test.fail`.

Done: neither was a Firefox bug alone. **Resize handle:** it sat 3 px outside the header cell,
which clips it, so its box was centred on the cell's edge; Firefox rounds the mouse to whole
pixels and gives the mirrored cell's edge pixel to the header pane, so a press on the handle's
centre missed. In right to left the handle now lies inside the cell (`left: 0`); the `test.fail`
is gone and the test also checks the handle is inside. **Menu offset:** `placeFixed` measured
where `left: 0; top: 0` lands on the pop-up itself, while its opening animation
(`translateY(-3px)`) was moving it, so every pop-up opened inside a transformed ancestor ended
3 px low once the animation finished — in all three browsers; the test measured mid-animation,
where Chromium and WebKit looked right. It now measures an empty probe in the same parent. The
test waits for the animation and allows under 2 px in every browser. Rejected: a geometry
fallback in the header's mousedown (a second hit test for one CSS cause); turning the animation
off while measuring (it restarts the animation and leaves other transforms in place). Verified
in Chromium, Firefox and WebKit.

## 59. `print()` under a strict CSP

`print()` writes a `<style>` into its frame, which `style-src 'self'` blocks. Use a stylesheet
the frame can load, or a nonce from the `cspNonce` option, and add the case to the CSP test.

Done: the frame's stylesheet is a constructed `CSSStyleSheet` (made in the frame's window and
adopted by its document), which `style-src 'self'` does not refuse; the page lost its `style`
attributes too (tree and group indents are `i-N` classes in the stylesheet). Where a browser has
no constructable stylesheets, a `<style>` gets the new grid option `cspNonce` (there was no such
option before; default none). `getPrintHtml()` still returns the page with its `<style>`. The
CSP page gained a `print` step that checks the frame's header cells are styled and nothing in it
has a `style` attribute: it failed with the old code (`th` transparent) and passes in Chromium,
Firefox and WebKit. Rejected: a stylesheet file the frame links (the core ships one CSS file for
the grid; a second file would have to be served next to it and found at run time); a nonce only
(every app would have to set one, though modern browsers need none). Not done: a nonce-only
fallback is not browser-tested (all three test browsers construct stylesheets).

## 60–63. Accessibility gaps 2–5 of ACCESSIBILITY.md

- **60:** a polite live region announces "Sorted by Amount, descending", "3 filters, 120 of
  4,000 rows", "Grouped by Region"; texts in `localeText` for all eight languages.
- **61:** multi-level column group headers are exposed with `aria-colspan` and a row of their
  own, so a screen reader names the group of a cell.
- **62:** Alt+Left / Alt+Right on a focused header resize the column (Shift for larger steps),
  announced; configurable through `keyBindings`.
- **63:** `@media (forced-colors: active)` keeps focus, selection, range, borders and icons
  visible with system colors.
  Update ACCESSIBILITY.md and re-run axe.

Done:

- **60:** `ui/Announcer.ts`, a polite, atomic live region beside the grid (in the root, outside
  `.gn-scroller`, whose `grid` role may own rows only), fed by the `sortChanged`,
  `filterChanged` and `groupByChanged` events, so API calls and the toolbar are read too.
  Messages wait 300 ms and only the last of a burst is read (typing in the filter row); the same
  text twice gets a no-break space so it is read again. The quick filter and the advanced filter
  count as one filter each; with a `dataSource` only the number of filters is read, the rows not
  being known yet. Twelve `announce*` texts in all eight languages; the rows reuse
  `statusRows` / `statusRowsFiltered`. On by default (bug-fix level accessibility, nothing
  visible), `announcements: false` turns it off. Rejected: `role="status"` (a second status
  region next to the saving chip, same politeness), announcing from the header and filter row
  views (would miss API calls).
- **61:** the header is a `rowgroup` with a `row` per group level, the column headers and the
  filter row; each pane has its own row elements with the same `aria-rowindex`, as body rows
  do, and only the rows it has cells for. Group cells are `columnheader`s with
  `aria-colindex` / `aria-colspan` over their columns in that pane. The rows are size-less
  static boxes, so the cells stay placed in the pane and nothing moves. Body, pinned and footer
  `aria-rowindex` count the header rows (the same numbers as before without groups or a filter
  row). This also closes the "filter row shares the header row" gap. Rejected: `aria-rowspan`
  for a column under fewer group levels (uneven support; it sits in the column header row
  only), `aria-owns` to make one DOM row per header row across panes (fragile when panes
  change).
- **62:** Alt+→ / Alt+← on a column header, 10 px a step, 50 px with Shift, within `minWidth` /
  `maxWidth`, through `setWidth` (so `columnResized` fires and the state keeps it), read out
  ("Amount, 140 pixels wide"). Right to left the arrows swap (the far edge is on the left).
  New key actions `widenColumn` / `narrowColumn`, header only (the cells keep Alt+arrows).
  Alt+← is prevented on every header cell, being the browser's Back. Not done: resizing a group
  (its cell takes the keys and does nothing). Rejected: four actions for the two step sizes.
- **63:** an `@media (forced-colors: active)` block at the end of `gridnova.css`: system
  colours for the focus ring (a box shadow, dropped in forced colours), the focused cell and
  range outline, selection and range fills, selected headers, checked boxes and their marks,
  icons (masks painted with `background-color`, which became Canvas: white on white in the
  emulation), corner marks, grid lines, focused menu items, the calendar's selected day and
  progress bars. A browser test checks it with Playwright's `forcedColors` emulation, which
  works in all three engines. Rejected: `forced-color-adjust: none` on the whole grid (would
  keep the colours the user asked to replace).
- axe (`a11y.spec.ts`) now runs in Chromium, Firefox and WebKit (72 tests, no violations); the
  story audits are marked slow in Firefox, where axe takes several times longer. New checks:
  column groups over pinned columns with the filter row, the keyboard resize with its
  announcement, forced colours. ACCESSIBILITY.md: 1.3.1, 1.4.11, 4.1.3 and 503.2 now supported;
  2.1.1 and 2.5.7 still partial (group panel, fill handle and row drag are pointer only). Left
  open, needing people: screen-reader testing and the audited VPAT.

## 64–66. Excel round trip

- **64:** cells holding a formula are written as `<f>` with the cached result, A1 references
  mapped to the exported columns and rows (field-name formulas translated to A1 when every
  field is exported, else the value only). Column `formula`s optional (`formulas: 'values' |
'cells'`).
  Done: `formulas: 'cells' | 'columns' | 'values'` (default `'cells'`). Typed formulas become
  `<f>` with the grid's result cached and `fullCalcOnLoad` set; the tree is re-emitted (not the
  text patched) so `==`, `!=`, `AND` / `OR` words, right-to-left `^` and field names come out
  as Excel reads them, and newer functions get their `_xlfn.` prefix. Ranges translate only
  when their rows stay side by side in the file; `exportWorkbook` resolves `Sheet2!` through
  the linked grids to the sheet's name in the file. Functions Excel lacks or reads differently
  (`COALESCE`, `ERROR.TYPE`, `ROW()` / `COLUMN()`, registered ones), named ranges and
  spilling results keep their value. Not done: named ranges as Excel defined names, spill
  (dynamic array) formulas, `SUBTOTAL` formulas on group rows.
  **A default that changed, by the owner's decision:** the default is `'cells'`, not the
  old output, so an export of typed formulas now holds formulas. Accepted because the cached
  result keeps the same numbers in any reader, and a sheet of values was the gap being closed;
  `formulas: 'values'` gives the old file byte for byte.
- **65:** rule-based conditional formats (comparisons, color scales, data bars) become Excel
  conditional formatting; function rules stay static styles as today.
  Done: opt-in `conditionalFormats: 'rules'` (default `'styles'`, the old output). Comparisons,
  between, blank, text tests, row formulas Excel can read, color scales and `renderer: 'bar'`
  data bars become `<conditionalFormatting>` with `dxf` styles over the data cells (group rows
  left out), rules reversed so the grid's last rule wins as in the grid. A column with a rule
  Excel cannot hold (`when`, `stop` before another rule, `in`, `and` / `or`) stays static as a
  whole: mixing static and Excel rules in one column would change which look wins. The grid
  has no top / bottom rules, so none are written. Not done: in Excel a rule's look wins over
  the user's own cell format (the grid does it the other way round).
- **66:** `readXlsx` reads number formats, fonts, fills, borders and theme colors into
  `cellFormats` and column formats.
  Done: opt-in `includeCellFormats: 'full'` / `readXlsxSheet(bytes, { formats: 'full' })` (`true`
  and the default read what they read before). Theme colors come from the workbook's theme part
  with Excel's tint rule, indexed colors from the legacy palette (or the file's own); fonts,
  solid fills, borders (as CSS borders) and number format codes go into `CellFormat`, which
  gained `numberFormat` and `borderTop` / `Right` / `Bottom` / `Left`: the grid draws them,
  and the Excel export writes them back, so a file round-trips. Column and row styles
  (`<col style>`, `customFormat` rows) apply to the cells without their own, and
  `columnFormats` lists them. Not done: font names and sizes, pattern and gradient fills, the
  new parts in print, PDF and Word.

## 67–68. Pivot and charts

- **67:** `showAs: 'percentOfParentRow' | 'percentOfParentColumn' | { differenceFrom } |
'rank'`.
- **68:** chart marks reachable by keyboard (arrows between marks, Enter cross-filters), and
  `crossFilter` on pivot charts (a category filters every row field it is made of).

Done:

- **67:** `percentOfParentRow`, `percentOfParentColumn`, `{ differenceFrom, item, percent }`
  and `'rank'` / `{ rank, field }`. Decisions, following Excel: a cell compares with the cell
  of the base item, the other fields the same; `previous` / `next` are the items under the
  same parent in the pivot's order; the base item's own cells, missing combinations and
  totals over the compared field are blank, while subtotals of outer fields compare as cells
  do. Ranks are `RANK`'s (ties share, the next is skipped), along the last row field by
  default. Like the existing shares they read every pivoted row, not what a filter leaves.
  To know which group a subtotal is, custom aggregate functions now get a third argument
  `{ groupColIds, groupKeys }` (built only for them, so the built-in fast path is the same).
  Rejected: guessing the level from the rows (a group with one child has the same rows as
  the child); precomputed subtotal rows in the pivot (the grid's grouping, sort and filter
  would no longer drive them). The side panel picker and the query assistant know the new
  modes. Not done: with a `dataSource` they are dropped like the other `showAs` (the
  server would have to work them out); the picker's difference is always from the previous
  item of the last row field (other fields and items from code only).
- **68:** the plot is one Tab stop (`role="group"`); arrows move along a series (Left /
  Right) or across the series of a category (Up / Down), the mark is outlined and its
  tooltip read out by a polite live region, Enter / Space cross-filters. Rejected:
  `aria-activedescendant` on SVG marks (they sit inside the chart's `role="img"`, so
  assistive technology does not expose them) and a Tab stop per mark. Pivot charts take
  `crossFilter`: an `in` filter on each row field of the category, other filters kept; with
  an explicit `pivot`, date-interval row fields are not grid columns and are skipped. e2e in
  Chromium, Firefox and WebKit, axe on the focused chart. Not done: screen-reader testing of
  the announcements (left for people, as the rest of ACCESSIBILITY.md); the heatmap's Up /
  Down move across series (its columns), not down its rows.

---

# Round 5: the Excel round trip, themes and what round 4 left

What round 4 wrote down as not done, plus one gap found after it: the Excel export writes
formulas, merges, frozen panes and dropdowns, but the import reads none of them back. Built on
`feat/round-5-gaps` in seven parallel groups, each in its own worktree and branch. The rules
above still apply: every new behaviour is opt-in unless an item says it fixes a bug. Groups add
a "Done:" paragraph under their own items and leave the status table to the merge.

## Status (round 5)

| #   | Item                                                                                           | Group | Status |
| --- | ---------------------------------------------------------------------------------------------- | ----- | ------ |
| 69  | Excel import reads formulas, merges and frozen panes                                           | A     | done   |
| 70  | Excel import of a whole workbook into linked grids                                             | A     | done   |
| 71  | Excel import reads font names and sizes and pattern fills; cell formats in print, PDF and Word | A     | done   |
| 72  | Excel export: defined names, spill formulas, `SUBTOTAL` on group rows                          | B     | done   |
| 73  | Native Excel charts for bar, line and pie                                                      | B     | done   |
| 74  | Formulas pasted between grids of a workbook                                                    | C     | done   |
| 75  | Row-number menu, inserting several rows                                                        | C     | done   |
| 76  | `addRows` / `deleteRows` from code rewrite references                                          | C     | done   |
| 77  | Column widths and order kept through insert / delete and undo                                  | C     | done   |
| 78  | In-place updates for merged, `autoHeight`, `rowStyle` and mounted cells                        | D     | done   |
| 79  | A push into a sorted column moves only the rows it changed                                     | D     | done   |
| 80  | Frame-time bench in Firefox and WebKit                                                         | D     | done   |
| 81  | Pivot `showAs`, calculated values and drill-down with a `dataSource`                           | E     | done   |
| 82  | AI column over server rows; calculated pivot values in the state                               | E     | done   |
| 83  | Keyboard for the group panel, the fill handle and row drag                                     | F     | done   |
| 84  | Keyboard resize of column groups; heatmap arrows down its rows                                 | F     | done   |
| 85  | Built-in theme presets                                                                         | G     | done   |

Left for people: publishing to npm, a native-speaker review of the translations, screen-reader
testing and an audited VPAT, SSR in Next.js / Nuxt / SvelteKit apps.

## 69–71. Excel import (group A)

- **69:** `readXlsx` / `importFile` read `<f>` as formulas (A1 references mapped back to the
  grid's columns and rows, Excel-only functions kept as values), merged ranges into merged
  areas, and frozen rows and columns into freeze panes. Opt-in (`formulas: true`,
  `merges: true`, `freeze: true` or one `'full'`), so existing imports do not change.
  Done: `importFile` options `formulas`, `merges`, `freeze` and `xlsx: 'full'` (all of
  them plus notes and `includeCellFormats: 'full'`; options beside it win); `readXlsxSheet`
  takes the same three and returns the formulas as the file has them, the merged ranges and
  the panes. The reverse of the export's translation lives in `import/fromExcelFormula.ts`:
  the text is rewritten reference by reference (file column to the column it was matched to,
  file row to the sheet row of the node it landed on, ranges only while their places stay side
  by side, rows past the file running on under the last), then parsed by the grid's own parser
  and checked: functions must be ones the export trusts (`NATIVE` / `PREFIXED`, now exported)
  and not replaced by the app; names, tables, array constants, other sheets and `^` where
  Excel's left-to-right and minus-first grouping differs from the grid's keep the value.
  Shared formulas are moved to each cell when read; a multi-cell array formula goes into its
  first cell and blanks the rest, so it spills. Formulas go only into `formulas` columns and
  are written after the rows land (`edits.apply`), batched with the rows, merges and panes as
  one undo step. Rejected: predicting the sheet row of rows still to be added (update and
  replace modes move rows), and checking `^` by re-emitting the tree (redundant brackets
  would refuse good formulas). To prove the round trip the export's `freezePinnedColumns`
  also freezes the grid's frozen rows (`frozenRows` on `XlsxSheet`); without it the file
  only freezes the header row, as before. Not done: header rows over several lines (a file
  with header groups still needs `header: false`), defined names (group B writes them; the
  import keeps the values of formulas that use them).
- **70:** `importWorkbook(bytes, grids | factory)`: each sheet into a grid of a workbook, so
  `Sheet2!A1` references work after the import.
  Done: `importWorkbook(data, target, options?)` in `api/importWorkbook.ts`; `target` is a
  workbook (`createWorkbook` / `linkSheets`, sheets by name), `{ name: grid }`, `[grid]` or
  a factory given `{ name, index, headers, sheet }`. Every sheet is read first (the factory
  needs the headers), each is imported with its formulas deferred, then the formulas of every
  sheet are written with the other sheets' places, `Sheet!` mapped to the target grid's name
  in its workbook. Grids not linked yet join the workbook of the others, else a new
  `SheetLinker` returned as `links`. Defaults to `xlsx: 'full'` (a new function, so no
  default changes); `sheets: { name: options }` per sheet. Rejected: one undo step across
  grids (each grid has its own history), so in each grid the rows are a step and the formulas
  the next.
- **71:** font names and sizes, pattern fills (as their foreground color) into cell formats;
  cell formats drawn in print, PDF and Word exports.
  Done: `CellFormat` gains `fontFamily` and `fontSize` (points); the grid draws them, the
  Excel export writes `<name>` / `<sz>`, and `'full'` reads them only when they differ from
  the workbook's normal font, as for the text color, so a file does not set Calibri 11 on
  every cell. Non-solid patterns become `background` from their `fgColor`. Print and PDF take
  `includeCellFormats: true` (default false, so their output is unchanged); Word keeps its
  default true and adds number formats, borders (`tcBorders`), fonts and sizes. Print writes
  formats as classes of its stylesheet (the CSP rule of the print frame), values that are not
  plain CSS left out; the PDF fills, colors, slants (a text matrix, as no oblique font is
  embedded), underlines, sizes (capped by the row height) and strokes borders, but cannot draw
  font names. Not done: gradient fills, diagonal borders, font names in the PDF.

## 72–73. Excel export (group B)

- **72:** the grid's and the workbook's named ranges written as `<definedNames>`, formulas that
  use them kept as formulas; spilling formulas as dynamic-array formulas (`_xlfn` and the
  `cm` metadata Excel 365 needs, a plain value for older readers); group rows get `SUBTOTAL`
  formulas over their rows when the export writes formulas.
- **73:** bar, line, pie (and combo of bar + line) charts open on the grid exported as native
  DrawingML charts that follow edits in Excel; the other kinds stay pictures. Opt-in
  (`charts: 'native'`).

Done (72): with the export writing formulas (`formulas` not `'values'`), the grid's `names` and
a workbook's shared names become `<definedNames>`: each definition translated like a cell
formula, with absolute references and the sheet's name in the file; a grid's names are local
to its sheet, a workbook's are global unless the same text means other cells on each sheet
(`A1`), then one per sheet. Names whose definition the file cannot hold (a field of the row,
rows sorted apart, a cycle) or that Excel reads as R1C1 references are left out, and formulas
using them keep their value, as before. Spilling formulas are written as Excel 365 stores
them: `cm="1"` on the cell, `<f t="array" ref>` over the spilled range, `xl/metadata.xml` with
the XLDAPR `fDynamic` block (content type and workbook relationship), `_xlfn.` /
`_xlfn._xlws.` prefixes; the spilled cells hold the grid's values, which is also what Excel
2019 reads (an array formula). A spill whose cells are not side by side in the file keeps its
value. `SUBTOTAL` on group rows, total rows and the footer is opt-in (`subtotals: true`):
writing it under the default would turn the totals of every grouped export into formulas, a
default change the round's rules do not allow. Each total is checked against what Excel would
compute from the cells written (collapsed groups, deleted rows, `count` against `COUNTA`, text
read as numbers): where they differ the value stays. Inner groups go first so an outer range
can run over their `SUBTOTAL`s, which Excel skips. Decision: names and spills ride on the
existing default `formulas: 'cells'` (the shown values are the same; the formulas behind them
were the gap), as `'values'` still gives the old file.

Done (73): opt-in `chartFormat: 'native'` (`charts` already takes the list of charts, so the
switch got its own option rather than `charts: 'native'`). Each range chart registers how to
read its cells (rows, label and series columns, series options, format, theme colors); the
export maps those to the file's cells and writes `xl/charts/chartN.xml` (numbered across the
workbook), a `graphicFrame` in a `twoCellAnchor` of the sheet's drawing (shared with pictures,
relationship ids after theirs), the drawing relationship and the content type override. Bar,
line, pie and combo; per-series bar / line, a secondary axis as a second chart group with its
own axes, title, colors, hidden series, legend, data labels, axis titles and range. Values are
cached beside the references. Native charts need no canvas, so the sync exports write them;
other kinds, series as areas, pivot charts, charts of another grid, rows not one run of the
file in the chart's order, columns not exported and `formatted` stay pictures (async only).
Validation: tests check element order against the 2006 chart schema, that every part parses
as XML, every relationship target exists and every part has a content type. Not done: opening
the files in LibreOffice or Excel (no `soffice` on the build machine); area, scatter,
doughnut and the stacked kinds (they exist in the 2006 schema and are the obvious next step),
pie's "Other" folding (the file shows every category).

## 74–77. Spreadsheet (group C)

- **74:** copying in one grid of a workbook and pasting into another moves the formulas (sheet
  references adjusted), not their text.
- **75:** a context menu on row numbers (insert above / below, delete, hide), and inserting as
  many rows as are selected.
- **76:** `addRows` / `deleteRows` / `applyTransaction` shift the A1 references of formulas
  that point below the change, as the menu does.
- **77:** an inserted column takes a default width; delete and undo give back the old width,
  order, pin and visibility.

Done (74): the grid's last copy became the page's last copy (one slot, as the clipboard holds
one), so a paste of the same text into a grid linked as a sheet of the same workbook writes the
formulas: copied, the relative parts move by the distance between the cells and plain references
read the sheet pasted into; cut, plain references get the source sheet's name, as Excel does
(`=B1*2` → `=Rates!B1*2`). A copy in any other grid since then, a grid outside the workbook or a
`beforePaste` change mean the text. Rejected: a slot per workbook (a copy in an unlinked grid
would leave a stale workbook copy that the same text would still paste).

Done (75): right-clicking a row number in spreadsheet mode selects its row (when outside the
selected rows) and offers Insert above / below, Delete (with `editable`), Hide row and, while rows
are hidden, Show hidden rows. Insert in this menu and in the cell menu inserts as many rows as
are selected (`Insert 3 rows above`), above the first or below the last, one undo step; new
`grid.insertRows(rowId, side, count | rows)`. Merged areas take in every row added between two of
their rows (it was one row next to a sibling). Six new `localeText` keys in the eight languages.

Done (76): `addRows` / `deleteRows` in spreadsheet mode run through the same path as the menu
(`SheetService.followRows`): one undo step with the rewritten formulas and merged areas; the
added rows' own formulas are taken as written for where they are. `applyTransaction` adds and
removes rewrite too, untracked: cells not marked changed (the saved value moves along), no undo
step. Outside spreadsheet mode nothing changes. Not done: undo entries made before a
transaction keep the formula text of their time, so undoing an edit across a server insert can
write back an old reference.

Done (77): the undo snapshot keeps each column's width (and flex lock) and the user's column
order; rebuilding the columns (insert, delete, undo, redo) puts both back, and a new column goes
right after its left neighbour in the user's order with its definition's width, not that of a
column deleted before under the same id.

## 78–80. Performance (group D)

- **78:** value pushes update rows with merged cells, `autoHeight` (re-measured only when the
  text changed) and `rowStyle` in place; mounted framework cells get the new value through
  their mount's update path instead of a new element.
- **79:** a push into a sorted (or filtered) column moves only the changed rows (binary insert
  into the sorted order) instead of sorting all rows again. Bench before / after at 1M rows.
- **80:** the frame-time bench runs in Firefox and WebKit too; numbers in API.md, Performance.

Done (80): `bench.config.ts` has Firefox and WebKit projects (`BENCH_BROWSERS` picks some;
`BENCH_OUT` writes one file per browser). Script and layout time per frame come from the DevTools
protocol, Chromium only; the other two report frame and call times. At 1M rows Firefox holds its
headless 120 Hz in smooth, fling and jump scrolling and drops to about 60 fps sideways over 40
columns; Playwright's WebKit for Windows paints in software at 58–79 ms a frame whatever the grid
does (a 7 ms push still makes 33 ms frames), so its frame times measure that build; push calls
cost 5–8 ms in all three. Not done: Safari on a Mac, a GPU, a 120 Hz display in Chromium.

Done (78): `BodyView.updateNodes` no longer rebuilds these rows. Merged cells: the merge runs are
worked out again and compared with the ones drawn; while they are the same the cells are written
in place (a value that joins or splits a merge still builds every row again). `rowStyle`: the
new style is written into the kept row elements, properties the old one set taken off and the
grid's own position and height put back. `autoHeight`: a row is measured again only when one of
its `autoHeight` cells changed content. Mounted content: `MountedContent` takes an optional
`update(el)` (backward compatible); a cell drawn for an update collects its `{ mount }` content
instead of mounting it, offers it to the content already in the cell, and keeps that content's
element (and focus) when `update` returns true; otherwise the old content is cleaned up and the
new one mounted into the same cell element, which also stays. React re-renders the same portal,
Vue patches the vnode, Svelte sets the props of the same component (a `$state` props object),
Angular sets the inputs of the same component. Tests: 6 in core, one each for React and Vue
(the same element shows the new value).

Done (79): `applyTransaction` and `applyRemoteChanges` tell the row model which rows changed
(`noteChanged`); when the last pass saw the rows just before the push, a flat list (no grouping,
tree or pivot, no formulas over cells) takes each changed row out of the sorted list (found by
binary search on a copy of its old values), tests it against the filters again and puts it back
by binary search, ties broken by its place in the data as the stable full sort does. The lists
are rebuilt from slices once per push (a splice per row moved a million pointers each time). Up
to 64 rows; more, or a text column of numbers that turns into text, sorts in full. Totals are
still worked out over every row: moving them by the difference rounds sums and averages
differently. A property test compares 216 random pushes (every sort mode, with and without
filters, ties, blanks, mixed text and numbers) against a full pass. It found a bug of the full
sort, fixed first: the stepped ranks stopped checking keys once the step was 1, so a fraction
later on tied with the whole number below it. Bench (1M rows, 20 prices a frame, sorted by the
pushed column, Chromium): 303 → 97 ms a call; 43 ms of the rest is the totals.

## 81–82. Pivot and server (group E)

- **81:** the `dataSource` request carries `showAs`, `calculate` (as a description the server
  can evaluate: inputs and an expression string) and a drill-down request; a server that
  answers them gets the same display as in memory. Without an answer, the current warning.
- **82:** the AI column can fill server rows through a `fillServer` hook (the server fills,
  the grid shows); calculated pivot values given as expression strings are kept by `getState`.

Done:

- **81:** `dataSource.pivotSupport = { showAs, calculate, drillDown }` says what the server
  works out; "without an answer" was read as "without that flag", since the grid must build
  its columns (formats, hidden values) before the first answer comes. With a flag the
  request's values carry `showAs`, `hidden`, `id` and `calculate`; a value's `calculate` may
  now be an expression string over the other ids (`'revenue - cost'`), parsed and run by the
  grid's formula engine (no `eval`), in memory as on the server. Functions are never sent:
  they are still left out with the warning. Drill-down asks `getRows` with
  `params.pivotDrillDown = { colId, valueIndex, rowKeys, columnKeys }`; the built-in dialog
  is a server grid over a data source that adds it, and a `pivotDrillDown` function gets that
  `dataSource` with `rows: []`. `serverPivot` now builds the whole pivot with the in-memory
  code and gives a group level the subtotals the grid's grouping would (with the group
  context custom aggregates get), so a Node server shows the same numbers as the browser; a
  test compares both grids row by row, subtotals and footer included, with every `showAs`
  and two expressions. `serverPivotDrillDown` answers drill-downs. Fixed on the way: server
  pivot group rows took the totals of the Total columns only on the first answer (the
  columns came after the rows). Rejected: detecting support from the first answer (the
  columns and formats are built before it); sending a function's source text (not
  portable, and running it on a server is running the browser's code); a drill-down method
  apart from `getRows` (the server already has the filtering, sorting and paging there).
  Not done: `serverPivot` builds the whole pivot for every request (no cache, a model and
  not an engine for large tables); dates in keys arrive as text over JSON, so the labels of
  date-interval columns from a JSON server show ISO text, as before.
- **82:** `ai.fillServer`, used instead of `fill` while the grid has a `dataSource` (`fill`
  becomes optional). Rows drawn blank go as `rowIds` in batches, as with `fill`;
  `fillAiColumn` sends the grid's query instead (sort, filters, quick and advanced filter,
  grouping) for the server to fill every row it matches, and `refillAiColumn` /
  `setAiPrompt` / Fill again the same with `refill: true`. The server stores the values; the
  grid then reloads its rows with `purge: false`, or shows at once the values and errors it
  returns by row id. Loaded rows waiting show the loading state, a thrown error marks them
  failed. A row the server left blank is remembered and not asked again until a refill, or
  every reload would ask for it again. Rejected: the grid paging through every server row and
  calling `fill` (a million model calls from a browser tab, values lost on reload); a
  `fillServer` that streams values back (the data source already reads stored rows).
  `getState` keeps pivot values whose `calculate` is an expression string (item 81), and
  `setState` puts them back; functions are still left out, so a value after one still moves
  down one index when the state comes back. Not done: no progress for a whole-query fill
  beyond the loaded rows' loading state.

## 83–84. Accessibility (group F)

- **83:** the group panel can be driven by keys (a header's menu "Group by", chips reachable
  and removable by keys, reorder with Alt+arrows); Ctrl+D / Ctrl+R style fill and a "Fill
  series" menu item as the keyboard path for the fill handle; Alt+Shift+Up/Down moves the
  focused rows (row drag). Update WCAG 2.1.1 and 2.5.7 in ACCESSIBILITY.md.
- **84:** Alt+arrows on a column group header resize its columns in proportion; in the heatmap
  Up / Down move down its rows.

Done:

- **83:** Three keyboard paths, all with their keys in `keyBindings`. **Group panel:** the
  header menu's "Group by" already grouped by keys (Shift+F10 on a header); the bar is now a
  toolbar with one Tab stop (roving `tabindex` on the chips' × buttons, so Enter and Space
  ungroup natively), ← → / Home / End between chips, Delete / Backspace ungroup (`ungroup`),
  Alt+← / Alt+→ reorder (`groupEarlier` / `groupLater`, mirrored right to left); the
  focus stays on a chip through the redraw, goes to the next chip after an ungroup and to the
  rows after the last; `aria-keyshortcuts` on each ×; read out by the existing
  `groupByChanged` announcement. **Fill handle:** `grid.fillSeries(direction?)` takes the
  range's leading rows (columns) that hold values as the source and continues their series or
  formulas into the rest, through `fill()` (one undo step, `beforeFill` / `fill`); key
  action `fillSeries` with no keys by default (Ctrl+E is Excel's Flash Fill, and every free
  Ctrl+letter is a browser key); a `fillSeries` item at the end of the cell menu where the
  grid already shows one and the fill handle is on. The cell menu had no key at all: Shift+F10
  and the Menu key on a cell now open it under the cell (`cellContextMenu` fires with a
  synthetic `contextmenu` event at the cell), and leave the key to the browser when there is
  nothing to show, so grids without a cell menu are unchanged. **Row drag:** Alt+Shift+↑ / ↓
  (`moveRowsUp` / `moveRowsDown`) move the focused row past the next sibling in view, with
  the selected rows when it is selected, else with the range's rows; only its siblings move,
  so tree rows keep their level. Through `moveRows` (undo, `beforeRowMove`, `rowsMoved`);
  focus and range follow; "Row moved to position 3 of 8" (`announceRowMoved`,
  `announceRowsMoved`). Only with a `rowDrag` column on a grid whose rows can move;
  elsewhere the keys extend the range as before. `grid.moveFocusedRows(dir)` from code.
  Three new texts in all eight languages (`menuFillSeries` too). ACCESSIBILITY.md: 2.1.1
  now supports; 2.5.7 stays partial (row moves and column resize have keys but no
  single-pointer way). Rejected: the chip itself as the focus stop with a role of its own (a
  button whose action is not obvious; the × is a real button already), Alt+↑ / ↓ for rows
  (Alt+↑ goes to the group row since round 3), moving tree rows into a neighbour by keys (a
  level change is a drop `inside`, easy to do by mistake), a `fillSeries` default key.
  Not done: a single-pointer alternative to row drag and column resize (2.5.7).
- **84:** Alt+→ / Alt+← (the `widenColumn` / `narrowColumn` keys) on a group header cell move
  the group's far edge by the step: its resizable columns under that cell (a pinned part has a
  cell of its own) share it in proportion to their widths, in whole pixels that add up to the
  step, each within its `minWidth` / `maxWidth`, with one layout and `columnResized` per
  column; the group's width is read out with `announceColumnWidth` (no new text). The key did
  nothing there before (only kept from the browser's Back), so nothing that worked changes.
  The heatmap's `nextMark` swaps the axes: Up / Down along a series (down its categories,
  the rows), Left / Right across the series of a row. A bug fix: the arrows went the other way
  round from the cells. Rejected: giving the group step to each column (a four-column group
  would grow 40 px a press), resizing the group's columns in every pane at once.

## 85. Theme presets (group G)

A few complete themes beside the default, each a class on the root and its own entry point
(`gridnova/themes/<name>.css`, tree-shaken like the locales): e.g. a neutral business theme,
a Material-like one, a compact data-dense one, each with a dark variant. Every part (header,
menus, editors, charts, toolbar, side panel) checked; axe contrast passes in each. A theme
switcher in Storybook.

Done: `gn-theme-ledger` (neutral business: warm greys, ink-blue accent, square corners),
`gn-theme-paper` (a shadow in place of the border, no vertical lines outside spreadsheet mode,
14px type, teal accent) and `gn-theme-ticker` (data-dense: 12px type, uppercase headers, slimmer
bars, amber accent), each `gridnova/themes/<name>.css` (`src/styles/themes/`, copied to
`dist/themes/` by the build, an `exports` entry each, checked by `check-packs`). Dark variant:
the preset's class plus `gn-theme-dark`. Every colour variable and `--gn-chart-1..8` are set,
light and dark; the few extra rules are scoped to the class, and paper's shadow, line and focus
rules sit in `@media (forced-colors: none)` so the forced-colors outlines still win. Tests:
`themes.test.ts` (scoping, completeness, 4.5:1 text and 3:1 chart colours on every surface);
`a11y.spec` runs axe over every story per preset and variant in Chromium (two stories that paint
light colours of their own are skipped in dark, as they fail with `gn-theme-dark` too), three
parts tests per preset (bars and side panel; dialog, filter popup and menu; editor, drop-down,
calendar and chart) and a forced-colors check per preset in all three browsers. Storybook's
Grid theme toolbar lists the six. Found, not fixed (core, every theme): the drop-down's empty
first choice has no accessible name, and the calendar fades the other months' days below 4.5:1
(the presets restore their opacity).

---

# Round 6: proof in a real spreadsheet app, rich clipboard and the last leftovers

Round 5 wrote Excel files no spreadsheet app had opened, and the clipboard still carries plain
text only. This round opens every exported file in LibreOffice, adds what the other grids have
that gridnova lacks (formatted copy and paste, a date tree in the value filter, status bar
panels of the app's own), and closes round 5's "Not done" notes. Built on `feat/round-6-gaps`
in seven parallel groups. The rules above still apply; groups add "Done:" paragraphs under their
own items and leave the status table to the merge.

## Status (round 6)

| #   | Item                                                                   | Group | Status |
| --- | ---------------------------------------------------------------------- | ----- | ------ |
| 86  | Every exported `.xlsx` opened and checked in LibreOffice               | A     | done   |
| 87  | Excel import: header rows over several lines, defined names            | A     | done   |
| 88  | Native Excel charts: area, scatter, doughnut, stacked; pie "Other"     | B     | done   |
| 89  | Gradient fills, diagonal borders, font names in PDF                    | B     | done   |
| 90  | Copy and paste with formats (`text/html`) to and from Excel and Sheets | C     | done   |
| 91  | Date tree (year, month, day) in the value filter                       | D     | done   |
| 92  | Status bar panels of the app's own                                     | D     | done   |
| 93  | Footer totals moved by the difference on a push                        | E     | done   |
| 94  | Rows in view kept when a push moves rows                               | E     | done   |
| 95  | Angular cells: inputs left out of `ngCell` reset                       | E     | done   |
| 96  | `serverPivot` cache; date keys over JSON                               | F     | done   |
| 97  | Progress for a server-wide AI column fill                              | F     | done   |
| 98  | Single-pointer alternatives to row drag and column resize (2.5.7)      | G     | done   |
| 99  | Undo across server inserts keeps references right                      | G     | done   |
| 100 | A cut across sheets rewrites the formulas that pointed at it           | G     | done   |

Left for people: publishing to npm, a native-speaker review of the translations, screen-reader
testing and an audited VPAT, SSR in meta-framework apps, CI on GitHub, Safari on a Mac.

## 86–87. Excel proof and import (group A)

- **86:** LibreOffice (portable, in a temp folder, not installed system-wide) converts every
  file the export tests write (formulas, spills, defined names, merges, panes, dropdowns,
  conditional formats, native charts, pictures, workbooks) to `.xlsx` and `.csv` headless; a
  test script checks it opens without repair, that recalculated values match the grid's, and
  that charts and names survive. Fix what it finds. The script is optional in CI (skipped when
  `soffice` is missing).
- **87:** `importFile` / `importWorkbook` read header rows over several lines into header
  groups, and defined names into the grid's or workbook's names, so formulas using them stay
  formulas.

Done (86): LibreOffice 26.8.3 (the official Windows MSI, checksum checked, unpacked with
`msiexec /a` into a temp folder, nothing installed) runs `pnpm --filter gridnova check:libreoffice`
(`test/libreoffice/xlsx-libreoffice.check.ts`, its own vitest config, skipped without `SOFFICE`
or `soffice` on the PATH). It writes six files: one formula per function the export writes as
Excel's (all of `NATIVE` and `PREFIXED` but `RAND`, `RANDBETWEEN`, `TODAY` and `NOW`, with the
operators); names, constants and other sheets in a workbook; spills (`SEQUENCE`, `UNIQUE`,
`SORT`, `FILTER`, `TRANSPOSE`, a range times a number); nested group rows and the footer with
`SUBTOTAL`; header groups, a pinned column and a frozen row, a merged cell, short and long
dropdowns (the hidden `Lists` sheet), conditional formats as rules (between, greater, text,
blank, a row formula, a color scale, a data bar), a note and a cell format; native bar, line, pie
and combo charts with a chart picture and cell pictures. Each is converted to `.xlsx` (with a
profile of its own that always recalculates on loading) and, with the cached results taken out
of every formula cell, to `.csv` (every sheet), so the values are LibreOffice's own. Checked:
every file loads and saves without an error; the saved file keeps every formula cell as a
formula, every `cfRule`, the defined names (sheet-local ones local), the four chart kinds as
charts, the three pictures, the merges, the pane, both dropdowns and the note, and reads back
with `readXlsxSheet` (LibreOffice deflates; same formula count per sheet); every recalculated
value equals the grid's (numbers to 1e-9). Accepted as written: dynamic arrays (LibreOffice
keeps `cm` and `t="array"` and writes `xl/metadata.xml` again), the `_xlfn.` / `_xlws.`
prefixes, names over names, `SUBTOTAL` over inner `SUBTOTAL`s, one-cell array formulas, the
empty-cell guards of the rules. Found and fixed: a formula giving a day (`DATE`, `DATEVALUE`)
was written as the Date's text in the export's time zone (`Thu Feb 29 2024 00:00:00 GMT+0700`),
and in a number column as milliseconds; it is now the serial number with a date format. A
`FILTER` that keeps no row is `#N/A` in the grid (as in Google Sheets) but `#CALC!` in Excel and
LibreOffice; the export now writes the grid's answer as its third argument
(`FILTER(a,b,NA())`). Rejected: changing the engine's `FILTER` to `#CALC!` (a change of the
grid's own behaviour, and Sheets agrees with the grid). Not proven without Excel: that Excel
opens the files without its repair prompt (LibreOffice repairs silently and never asks), how
Excel 365 draws the dynamic arrays and styles the charts, Excel's own results for the functions
(LibreOffice computes them; corner cases such as `DATEDIF` and `YEARFRAC` bases are known to
differ between the two and are not covered), and Excel's rule priority against the cell's own
format. Not checked: `TODAY`, `NOW` and the random functions (their values differ by design),
and the chart kinds group B adds (a case in `CASES` each when they land).

Done (87): opt-in `headerRows` (a number, or `'auto'`: as many lines as the merged header cells at
the top take, the way the export writes header groups) and `names`, both in `xlsx: 'full'` (so
`importWorkbook`, `'full'` by default, does both). Over several header lines the last names the
columns and the lines above their groups (a merged cell's text covers its cells; a header merged
down is not its own group); of grid columns with the same header the one under the same group
path wins, else the first one not taken yet. `readXlsxSheet(bytes, { names: true })` returns the
names the sheet sees (its own over the workbook's; `_xlnm.` and hidden ones left out);
`fromExcelName` translates a definition like a cell formula, but only when every address is fixed
(`$` on both parts: the grid's names always read the same cells, Excel's relative ones move with
the cell), and `fromExcelFormula` keeps a formula that uses a name the import defined.
`importFile` defines the names before writing the formulas, in the same undo step;
`importWorkbook` puts the workbook's names into the workbook (they may read any sheet) and a
sheet's own into its grid. The factory gets `headerGroups` beside the column headers. By the
lead's note on group B's `Chart data` sheet: `importWorkbook` makes no grid for the hidden helper
sheets the export adds (`Lists`, `Chart data`, also with ` (n)`; hidden and so named, so an app's
own hidden sheets still import); they stay in `sheets` with `grid: null`. Rejected: building the
grid's header groups from the file in `importFile` (the grid's columns are the app's; a factory
can, from `headerGroups`), skipping every hidden sheet (an app may keep data there). Not done:
names whose definition reads another sheet in `importFile` (no other grid to read), the
workbook's names in an undo history, header groups in CSV (no merges, so a group names only the
column under its cell).

## 88–89. Excel and PDF output (group B)

- **88:** native charts for area, scatter, doughnut, stacked and 100% stacked bars and areas;
  pie folds slices past the eighth into "Other" as the grid draws it.
- **89:** gradient fills (first stop colour in cell formats, the gradient in Excel output),
  diagonal borders read and written, font names used in the PDF when the app gives the font.

Done (88): `chartFormat: 'native'` now also writes area (`c:areaChart`, see-through as the grid
draws it), scatter (`c:scatterChart`, the first shown series as `xVal` against the others, two
value axes; one series is numbered), doughnut (`c:doughnutChart`, hole 58% as the grid's),
stacked bar, 100% bar and stacked area (`grouping` `stacked` / `percentStacked`, `overlap` 100
for bars, one value axis, the 100% axis as percents and not fixed by `yMin` / `yMax`), and
series drawn as areas in bar charts (a combo with an area group). Pie and doughnut follow the
grid's slices: only values above zero, colored by their place among them, data labels as
shares. With more than eight slices the eighth and later fold into "Other" (`chartOther`).
Decision: the folded values go to a hidden helper sheet, `Chart data` (named apart from the
sheets and `Lists`), as formulas over the chart's cells (`='Sheet1'!$B$5` per kept slice,
`SUMIF(rest,">0")` for Other, results cached), not as literal caches (`c:numLit`):
literals would freeze the chart, which round 5 promised follows edits in Excel. Rejected also:
hidden rows or columns on the data sheet (an import would read them back as data, and charts
skip hidden cells unless `plotVisOnly` is off). What is lost: which categories are kept is
fixed when the file is written (Excel does not re-rank), and a number or date category is
written as text. `buildXlsx` callers opt in with `XlsxChart.other`. The 100% bar of the grid
scales by absolute values; Excel's `percentStacked` uses signed ones, so the two differ only
with negative values. Validation: a test helper checks every chart part of every kind against
the element order of the 2006 schema (`test/helpers/chartSchema.ts`), with every part parsed,
every relationship target present and a content type for each part. Not done: opening the
files in Excel (group A's LibreOffice script covers LibreOffice).

Done (89): `CellFormat` gains `gradient` and `borderDiagonalUp` / `borderDiagonalDown`.
Decision: the gradient is kept as CSS text (`linear-gradient(135deg, #ff0000 0%, #0000ff 100%)`,
`radial-gradient(circle at 50% 50%, …)` for Excel's path kind), not an object: formats are
compared, stored and normalized key by key as plain values, and the grid can draw the text as
it is. Only what `parseGradient` reads back (hex or `rgb()` stops, an angle, a side or a
centre) is drawn or written, rebuilt from its parts, so no other CSS (an image URL) gets in.
`'full'` reads `gradientFill` with `background` set to the first stop (what PDF and Word draw,
which have no gradients), the gradient only when every stop's color resolves; Excel's degrees
(clockwise from left-to-right) map to CSS's (from bottom-to-top) by 90°. Excel's path box
(`left` / `right` / `top` / `bottom`) becomes a circle at its middle, so an uneven box is not
kept. Diagonals: Excel holds one line style for both directions, so a format with two
different ones writes `Down`'s. The grid and print draw diagonals as corner-to-corner
gradients with `calc()` stops (no data: URL, which a strict CSP would block); the PDF strokes
lines, Word writes `tl2br` / `tr2bl`. PDF fonts: `fonts.families` maps font names to `.ttf`
files (alone or `{ regular, bold? }`); with `includeCellFormats` a cell whose `fontFamily`
(first name of a list, case ignored) is given is drawn in it as `/F3`, `/F4`, … (subset,
only when used), bold through its bold file or stroked; other cells as before, and
`fonts.regular` became optional so the rest can stay Helvetica. Rejected: matching font names
loosely (`Arial Bold` to `Arial`), as a wrong font is worse than the fallback. Not done:
gradients drawn in the PDF (it fills the first stop), and the grid's diagonals cannot be
checked in jsdom (its CSS parser refuses `calc()` stops), so that test checks the CSS built.

## 90. Rich clipboard (group C)

Copy puts `text/html` beside the TSV: a table with the cells' formats, number formats as Excel
reads them (`mso-number-format`), merges as `colspan` / `rowspan`. Paste reads `text/html` from
Excel, LibreOffice and Google Sheets when the plain text matches, taking formats into cell
formats when `userFormatting` (or a new `pasteFormats`) is on. Opt-in for paste; copy adds the
HTML always (it changes nothing for apps that read the text). Sanitised: no script, no styles
outside a list.

Done: `export/clipboardHtml.ts` writes and reads the table. Copy (the copy event, and
`copySelection` through a `ClipboardItem` where the browser has one) writes Excel's own form:
inline CSS, `mso-number-format` (the cell's code, else the column's `numberFormat` or ISO dates
when no `formatter` makes the text), `x:num` so Excel stores numbers and dates (serials), not
text, and `colspan` / `rowspan`. `pasteFormats` is off by default, also with `userFormatting`, by the
owner's decision: no grid's paste changes until it opts in. Paste reads
inline styles, `<style>` rules for `td` and classes (Excel's `.xl65`), `<b>` / `<i>` / `<u>` /
`<font>` round the whole text, `bgcolor`, Calc's `sdnum` and Sheets' `data-sheets-numberformat`;
the source's normal cell style (Calibri 11, Liberation Sans, Arial 10, Sheets' gray lines) and a
number's right alignment are app defaults, not formats. Formats replace the cell's (Excel's
Paste all) and go in with the values as one undo step; `beforePaste` gets `formats`. Fixtures
of the three apps' clipboard HTML, written from their documented and observed output, are in
`test/fixtures/clipboard`. Found on the way: WebKit checks a strict CSP against `style`
attributes even inside a `DOMParser` document, so `<style>` blocks are cut out and `style`
attributes renamed before parsing (the CSP page now pastes with formats). Rejected: reading the
values from the HTML (`x:num`) as well (the text is what every app agrees on, and a paste whose
HTML differs from its text must stay a text paste); formulas in the HTML (`x:fmla`), for the
reason of item 54. Not done: merged areas in a pasted table are not merged in the grid (the
covered cells take the area's format); rich text inside a cell (part bold) is not read; the
fixtures were not captured from live apps on this machine.

## 91–92. Filter and status bar (group D)

- **91:** a date column's value list groups years → months → days with tri-state checkboxes,
  search still filters, keyboard as the list's. Opt-in per column (`filterValues: { tree: true }`)
  or default for date columns: decide and explain.
- **92:** `statusBar: { panels: [{ id, align, render(api) }] }` and built-in panel ids, so an app
  can add, order and replace panels; updated on the same events as the built-in ones.

Done (91): opt-in, `filterTree: true` on a date column or on the grid (every date column; a
column's `false` wins). Not the default: the flat list is not broken, and a default change
would alter every existing date filter popup (its DOM, its keys, what tests and users expect),
which the rules forbid unless it is a fix. Named `filterTree` rather than `filterValues: { tree }`
because `filterValues` is already the value array for a `dataSource`; widening its type would
break code that reads it. The list becomes a WAI-ARIA tree (`role="tree"`, `treeitem`s with
`aria-level` / `-setsize` / `-posinset` / `-expanded` / `-checked` incl. `mixed`, one tab stop,
arrows / Home / End / Space, mirrored in RTL); months, years and days come from
`Intl.DateTimeFormat` in the grid's `locale`, so no new `localeText` keys. Search keeps
matches, everything under them and the branches to them (a year, a month name in every year, a
date as shown); (Select all), the tri-state marks and the counts follow what the search shows.
The model stays `{ op: 'in', values }`, so state, server requests and the filter builder are
unchanged; with a `dataSource` the tree is built from `filterValues`, and it serves the values
part of `filter: 'multi'`. Story "More / Date tree filter" and an e2e test (keyboard + axe) in
Chromium, Firefox and WebKit.

Done (92): `statusBar.panels` takes the built-in ids `rows`, `selected` and `aggregates` and
panels `{ id, align, render(api), update?(api) }`, laid out in list order on a left (start) and
a right (end) side. `render` content is text, an element, `{ html }` or `{ mount }` through the
same path as toolbar items, so the framework wrappers' content works and mounted content is
cleaned up on a rebuild and on `destroy`. `update` runs exactly when the built-in panels are
rewritten (same change key: data, filters, quick filter, selection, range) and may return new
content or nothing. A built-in id with `render` replaces that panel; without it, `align` moves
it. Without `panels` the bar keeps its old elements and text ("· 3 selected" in the row count),
so `statusBar: true` and `{ rows, aggregates }` are unchanged. No new texts. Story "More / Status
bar panels" (audited by the axe story pass).

## 93–95. Performance (group E)

- **93:** footer and group totals change by the difference on a value push where the aggregate
  allows it exactly (count, sum of integers, min/max with a fallback), else a full pass as now.
- **94:** when a push moves rows, rows that stay in view keep their elements (moved, not rebuilt).
- **95:** an Angular cell component's inputs left out of a new `ngCell` reset to their defaults.

Done (93): the flat pass after `moveChanged` takes its footer totals from `ColumnTotals`
(`model/aggregate.ts`): each built-in aggregate column keeps every top-level row's number in a
`Float64Array` (NaN when not counted), from the first such push until anything else changes
the rows. `count`, `min`/`max` (unless the old extreme, or a zero, is what changed: its sign
depends on which zero the pass met first) and sums of whole numbers whose sizes add up below 2^53
(every partial sum exact, in any order) move by the difference; any other sum or average is
added up again from the array, in data order with the same operations, so with the same
rounding. The output is the very numbers of a full pass (`Object.is`, so a -0 or a last bit
counts), which is why it is on by default. A property test runs 1,500 random changes over 25
columns (whole numbers, cents, mixes, values near 2^52, ±0, ±Infinity, NaN, numeric text,
counted rows toggled) against `computeAggregates`; mutating any exactness guard (the
whole-number test, the 2^53 bound, the old-extreme test, the zero test) fails it or its
companion tests. A grid test pushes 40 random batches into a sorted, filtered grid with float
averages and compares with a full pass. Custom aggregates keep the full pass. Group totals: a
grouped list does not take the moved path (round 5), so its pushes still run the full pipeline;
pushes into fields nothing reads keep moving totals by the difference as before (rounded to 15
digits, not identical; unchanged here). Bench (1M rows, 20 prices a frame, sorted by price,
Chromium): 133 → 42 / 45 ms a call (two runs), p95 160 → 57 / 65 ms. Rejected: Kahan or
Neumaier compensation (rounds differently from the plain sum of the full pass); a correctly
rounded sum in the full pass too (changes every float total a grid shows today).

Done (94): when the rows worked out again after a push are not the rows drawn,
`Renderer.recomputeInPlace` calls `BodyView.moveRows` instead of a full redraw: rendered rows
are matched to the new rows in view by node; a kept row gets its new position, `data-r`,
`aria-rowindex`, odd / even and hover classes, and every cell is drawn afresh into its element
(`updateCell`, so mounted framework content is offered the new value); rows leaving the view
are removed and `render` builds the ones coming in. The header, side panel and toolbar are left
alone; a layout that changed a column (responsive columns, a scrollbar under `fitColumns`)
still redraws everything. `animateRows` slides kept rows too (`slide` takes them beside the
built ones). Merged cells, `autoHeight`, frozen rows and full-row editing keep the full
redraw: their runs, measured heights, band and editors follow indexes. Tests: 5 in core (the
same elements, a DOM equal to a full rebuild after the move, one row built for one coming in,
the slide, mounted content updated in its cell, merges rebuilt); an e2e test moves the top row
of a 2,000-row sorted grid to the bottom and checks no row in view was rebuilt and each sits at
its index, in Chromium, Firefox and WebKit. Bench (1M rows, sorted by price, Chromium): rows
built per push 56 → 0.3, a call 42 / 45 → 34 / 28 ms. Rejected: keeping rows by index and
morphing every cell into whatever row now sits there (a row element would change identity,
which is what the double-click fix of 57 relies on not happening).

Done (95): the Angular wrapper reads each cell component's inputs right after `createComponent`
and before any `setInput` (`reflectComponentType` gives the inputs, by the name `setInput`
takes; a signal input is read through its signal, a required one has nothing to read and is not
reset). On an update, an input the previous `ngCell` set and the new one leaves out is set back
to that value before the new inputs go in. An adapter test flips an aliased input on and off on
the same component element. Not tested: signal inputs (the adapter tests run Angular in JIT
without the compiler transform that makes `input()` an input). Rejected: resetting to
`undefined` (a component's default would be lost, unlike React's defaults or Svelte's fallback
values).

## 96–97. Server (group F)

- **96:** `serverPivot` caches its model per query (keyed by the request, invalidated by a
  version the app passes); date keys travel as ISO text and come back as dates for labels.
- **97:** progress for a server-wide AI fill (`fillServer` may report `{ done, total }`; a
  bar in the column header).

Done:

- **96:** `serverPivot(rows, params, registry, { cache, version })` with a `new PivotCache({ size })`:
  one pivot per query, keyed by a stable text of the request's `pivot`, `filter`, `quickFilter`
  and `advancedFilter` (object keys in order), least recently used dropped past `size`
  (default 20). Blocks, sorts and group levels are cut from it, and the last 64 of those are
  kept too. A new `version` drops everything, as does `clear()`; the rows are not watched. Sort
  is not in the key: the model does not depend on it, so a new sort reuses the pivot. Date
  keys: the real fault was the time zone, not the label (labels already read ISO text): a
  `Date` key goes over JSON as the instant of the server's midnight, which a browser west of
  the server reads as the day before (`Dec 2024` for January). `serverPivot` now writes keys of
  timeline intervals (year, quarter, month, week, day) as their day (`'2026-01-01'`) in rows,
  `pivotKeys` and column ids; the grid turns row keys of those fields back into dates as they
  come (sorting, export and labels see dates), and sends group and drill-down keys back as the
  exact text that came (kept per date), so a server of one's own that sends instants still
  matches. A test runs the server in Asia/Ho_Chi_Minh and the grid in America/Los_Angeles.
  Rejected: caching by default (the rows are not watched, so a default cache would serve stale
  pivots); keying by the `rows` array's identity (a filtered array is new on every request);
  reviving `pivotKeys` into dates (column ids must stay the server's text; labels already
  parse it). Not done: plain date fields without an interval still travel as instants (the
  server cannot tell them from other values); the cache holds the source rows through its
  pivots, so its size is the app's memory call.
- **97:** `fillServer` without `rowIds` gets `request.report({ done, total? })`. Chosen over an async
  iterator: the hook's return value already carries values by row id, and a callback fits any
  transport (a polled job, an event stream) without making the hook a generator. The AI
  column's header shows a 3px bar along its bottom edge and the count ("120 of 250", "1,200
  filled" without a total, a moving bar before the first report, a still one under reduced
  motion;
  Highlight in forced colours); the bar is `aria-hidden`, the header gets `aria-busy` and the
  count as `aria-description`, and the start, end or failure are announced in the polite live
  region (not every report: a screen reader would talk over itself). `grid.cancelAiFill(colId)`
  and a **Stop filling** item in the header menu (shown while it fills, so no code and no
  pointer is needed) abort the hook's signal, the bar goes, and rows that were waiting go back
  to blank and are held (not asked again on the next draw) until `fillAiColumn` or a refill;
  it works for `fill` batches too. Seven texts in eight languages. Rejected: a cancel button
  inside the header cell (a second focus stop inside a `columnheader` and a click target that
  fights sorting); announcing every report. Not done: no `aiColumnFilled` event on a cancel
  (the `fillAiColumn` promise resolves); stopping the work on the server is the app's, through
  the signal.

## 98–100. Pointer, undo and sheets (group G)

- **98:** WCAG 2.5.7: a row's "Move up / Move down" in the row menu and a column's "Width…"
  in the header menu, so neither needs a drag. Update ACCESSIBILITY.md.
- **99:** undo entries made before a server insert or remove have their formulas rewritten as
  the cells are, so an undo writes the reference as it stands now.
- **100:** cutting cells in one sheet and pasting in another rewrites the formulas of every
  linked sheet that pointed at the cut cells, as Excel does.

Done (98): every drag has a single-pointer way, so ACCESSIBILITY.md 2.5.7 now supports.
**Rows:** a right click on a row's handle opens Move up, Move down, Move to top and Move to
bottom (`moveRowUp` …), the same items join the cell menu where the grid shows one and the
row-number menu of spreadsheet mode; they move the row with the selected rows or the range's
rows, as Alt+Shift+↑ / ↓ do (one path: `DataService.moveRowsAt`, which the keys use too), are
disabled where nothing can move and read the move out. `moveFocusedRows` takes `'top'` /
`'bottom'` too. Only where a column has `rowDrag` and rows can move; a right click elsewhere
in a row is the browser's as before. **Columns:** the header menu has Move left / Move right
(as seen, swapped right to left; within the column's pane, hidden columns stepped over, not
for `movable: false`) and Column width…, a small dialog under the header: a number field with
the column's `minWidth` / `maxWidth` as `min` / `max` and the range as its description, Enter
or OK sets the width within the limits through `setColumnWidth` and reads it out, Escape /
Cancel / a click outside leave it, Tab stays inside, a wrong entry stays open with
`aria-invalid`. **Fill handle:** a right click on it opens Fill series for the range (before,
only a cell menu the grid showed anyway had it). Thirteen new texts in the eight languages.
Unit tests 15 new (one header-menu list updated for the three new items); browser tests: the
dialog by keys alone with axe, and the handle's menu with axe, in Chromium, Firefox and WebKit.
Rejected: a cell menu on every cell of a row-drag grid (it would take the browser's menu away
from cells that never had one), a click without movement on the handle opening the menu (a
press that slips a few pixels would start a drag instead), a slider in the header menu (no
exact value, and a drag again). Not done: a single-pointer way to drop rows on another grid
(`addRowDropTarget`): the app's part, through `moveRows` / `addRows`; the floating chart panel
moves only by a drag of its header (it closes with ×, and `container` places it).

Done (99): a transaction's untracked rewrite (`SheetService.afterServerRows`) now also runs the
same reference change over what an undo or a revert would write back: `History.rewriteFormulas`
walks the undo and redo stacks of this grid and of every linked sheet (`SheetLinks.historyOf`),
rewriting the old and new texts of cell entries (only in `formulas` columns, so text that
looks like a formula stays) and the texts that `sheet` entries keep through a new `rewrite`
hook (other sheets' cells of a column insert, the grid's names of its snapshot). A text
counts as this sheet's own where it lives here (references without a sheet name) and by name
elsewhere, as for the cells. The saved values of changed rows (`node.original`) move too, so
`revertChanges()` reads right; before, they moved only where the cell had not been edited.
Checked over random sequences of edits, server inserts and removes (seeded, 40 + 30 + 30
runs): a cell edited and undone reads as a control cell with the same formula that was never
edited, also after redo and undo again, after a revert, and across sheets. Rejected: undo
entries that keep row ids instead of texts (every entry kind and the redo path would change
for one case), dropping the history on a transaction (loses the user's work). Not done: the
workbook's names kept by a column insert's undo snapshot (a closure of `saveNames`) are not
rewritten.

Done (100): a cut pasted into another linked sheet now moves the cells for the formulas that
read them. The cut keeps each cell's row and column (also a cut without formulas, which was
not kept before); the paste works out where each went in sheet places, and
`SheetService.pasteCut` points every reference to a cut cell, in each linked sheet's formulas,
in the target grid's names and in the workbook's names, at its new place: without a sheet name
in the target sheet, with the target's name elsewhere, `$` kept. A range moves when all its
cells were cut and moved by the same distance; one only partly cut stays, as in Excel. A
formula pasted with the cut that reads another cut cell reads it where it went. Undo, decided:
one undo step of the target grid holds the paste, its own rewritten cells (edits, marked
changed) and the other sheets' rewritten cells (written in place, not marked, put back by the
same step), the same split as an inserted column since round 4. The cut itself, the cleared
cells, stays an undo step of the source grid, as before. Rejected: an undo entry per grid
(Ctrl+Z in the target would leave the other sheets pointing at cells that are back where they
were, or blank, until the user undid in each sheet in the right order, which nothing tells
them); marking the other sheets' rewritten cells changed (their undo is not theirs, and an
undo in the target would have to unmark rows in grids it does not own). Six tests: three
sheets, ranges whole and partial, `$` parts, names, undo and redo, single cell over a range,
copy and grids outside the workbook unchanged. Not done: the source grid's own `names` (only
its column model's copy is reachable from the target), and a cut and paste inside one sheet,
which still moves only the pasted formulas (the item was about sheets; the same call would
cover it).

---

# Round 7: a lighter bundle, spreadsheet gaps, forms and data adapters

A grid that only calls `createGrid` loads 738 KB minified (245 KB gzip): the PDF, Word and xlsx
writers, charts, pivot, formulas and AI hooks come along whether the app uses them or not. The
other grids split those out (AG Grid's modules; MUI X and Tabulator load about 100 KB). This
round adds a light entry point with features registered as modules, then closes the spreadsheet
gaps against Handsontable, Syncfusion Spreadsheet and Excel (protection, hyperlinks, rich text,
more functions), adds the popup edit form and the data adapters DevExtreme, Syncfusion and Kendo
ship, and the leftovers of round 6. Built on `feat/round-7-gaps` in seven parallel groups. The
rules above still apply (defaults do not change; every UI text in all locales; one changeset
per item); groups add "Done:" paragraphs under their own items and leave the status table to
the merge.

## Status (round 7)

| #   | Item                                                                 | Group | Status |
| --- | -------------------------------------------------------------------- | ----- | ------ |
| 101 | Light entry point; heavy features registered as modules              | A     | done   |
| 102 | Bundle size budget checked in CI                                     | A     | done   |
| 103 | Sheet protection and locked cells                                    | B     | done   |
| 104 | Hyperlinks: `HYPERLINK`, link cells, export and import               | B     | done   |
| 105 | Rich text inside a cell (runs), shown, exported, imported and pasted | C     | done   |
| 106 | A pasted table's merged areas become merges                          | C     | done   |
| 107 | Formula functions: `INDIRECT`, `OFFSET`, `LET`, `LAMBDA` and arrays  | D     | done   |
| 108 | Supported functions listed and checked against the Excel writer      | D     | done   |
| 109 | Popup edit form for a row (edit and add)                             | E     | done   |
| 110 | Form layout: field order, groups and columns                         | E     | done   |
| 111 | Data adapters: OData v4, REST and GraphQL                            | F     | done   |
| 112 | Saving changes through an adapter                                    | F     | done   |
| 113 | Round 6 leftovers: grouped pushes, totals cache cap, names on cut    | G     | done   |
| 114 | Angular signal inputs in cells, tested                               | G     | done   |
| 115 | Eight more translations                                              | G     | done   |

Left for people, as before: publishing to npm, a native-speaker review of the translations,
screen-reader testing and an audited VPAT, opening the files in Excel itself, CI on GitHub,
Safari on a Mac.

## 101–102. Bundle (group A)

- **101:** a new entry point (`gridnova/lite`) whose `createGrid` carries the grid alone:
  rows, columns, sort, filter, selection, editing, keyboard, ARIA, themes. The heavy features
  are modules the app passes in (`modules: [excelModule, pdfModule, …]`) or imports from their
  own entry points: Excel export and import (xlsx, zip, deflate), PDF, Word, print, charts,
  pivot, formulas and spreadsheet mode, AI hooks, clipboard HTML. A method whose module is not
  registered throws an error that names the import to add. The `gridnova` entry registers every
  module, so no existing app changes. No file moves unless needed: the split is in what imports
  what.
- **102:** a script builds a minimal app per entry point with esbuild, measures minified and
  gzip size, and fails above a budget written in the repo; it runs in `pnpm test` (or its own
  CI step). API.md's Performance section gives the numbers.

Done (101): `gridnova/lite` exports the grid without eight feature modules, each with an entry
point of its own (`gridnova/modules/excel`, `pdf`, `word`, `charts`, `pivot`, `formulas`,
`clipboard-html`, `ai`; all at once from `gridnova/modules`), passed in the new `modules`
option or to `registerModules`. No file moved: the services stay in the core and reach a
module's code through `GridCore.need(name)` (`core/modules.ts`), which throws an error naming
the import; only `src/modules/*.ts` imports the heavy files. The AI services are stand-ins
without their module (reads used on every render answer "off", the rest throws), and the
options that need it (`smartPaste`, `queryAssistant`, a column with `ai`) throw at creation.
The formula functions moved behind a shared library (`formula/library.ts`) the formula module
fills, so formulas in a lite grid still work out operators, references and registered
functions, a built-in name gives `#NAME?` and the grid warns once. Copy and paste fall back to
plain text without the rich clipboard module, and the toolbar's Export menu lists only the
formats the grid can write. `gridnova` registers every module on import (its entry file is in
`sideEffects`, or Rollup drops the call: the stories caught it) and is otherwise unchanged; a
test checks every export of `gridnova` is in `gridnova/lite` or `gridnova/modules`. The lite
entry and the modules are ES modules only: they share chunks with `gridnova`, which a CommonJS
build cannot (each file would carry its own grid and module registry). Minimal app: 725.4 →
533.0 KB minified, 241.6 → 171.4 KB gzipped (−27 % / −29 %). Not split, so still in the lite
grid: CSV export and printing (`ExportService`, 27 KB, shared with the file writers; splitting
it needs that file restructured, which groups B and C edit this round), spreadsheet mode's
merges, freeze panes and names (`SheetService`, 17 KB, read on every render), the pivot's state
(`PivotService`, 7 KB, read across the core) and CSV import. Adapters keep importing `gridnova`.
Rejected: modules by grid option only, without a registry (`gridnova` would need a `Grid`
subclass of its own, and the grids `createWorkbook` and `importWorkbook` make would lack them); dynamic
`import()` of the writers (every export method would turn async: an API change); one
`gridnova/modules` file only (bundlers without tree shaking, and Vite's dev pre-bundling, would
load every module).

Done (102): `packages/core/scripts/check-size.mjs` bundles a minimal app per entry point with
esbuild from the source (`gridnova`, `gridnova/lite`, the lite grid with each module and with
all of them, a translation), measures minified and gzip (level 9) and fails over the budget in
`packages/core/size-budget.json` (the size when set plus 5 %); it ends `pnpm test`, so CI runs
it, and `pnpm size` runs it alone. Numbers in API.md, Performance → Bundle size. From the
source, not `dist/`, so the check needs no build: the built files measure within 0.1 %.

## 103–104. Protection and hyperlinks (group B)

- **103:** `protection` (option and `protectSheet` / `unprotectSheet`): under protection,
  cells whose format has `locked` (the default, as in Excel) cannot be edited, pasted into,
  filled, cut or cleared; what else is allowed (formatting, inserting rows and columns,
  sorting, filtering) follows flags like Excel's. Export writes `<sheetProtection>` and the
  styles' `locked`; import reads them. A password is a hash in the file, not security, and
  the docs say so.

Done (103): `protection: true | SheetProtection` and `protectSheet` / `unprotectSheet` /
`isSheetProtected` / `getSheetProtection`, in `services/ProtectionService.ts`. `locked` is a part
of `CellFormat` where only `false` is kept, so a cell is locked by default and unlocking is an
undoable format like the others; `GridCore.isEditable` refuses locked cells, which covers typing,
F2, the formula bar, the row form, paste, fill, Delete, replace, smart paste and the agent tools
at once. Paste, fill, Delete and replace skip locked cells as they skip read-only ones (Excel
refuses the whole operation; skipping matches the grid's own rule and keeps a paste over a mixed
range useful); a cut is refused whole, since its cells could not be cleared. Each refusal is read
out and fires `protectionBlocked` once. The allow flags are Excel's dialog (format cells, columns,
rows; insert and delete columns and rows; sort; filter; notes as "Edit objects"); merge and
unmerge are refused while protected. Code is never stopped, as with Excel's `UserInterfaceOnly`.
Protecting starts a new undo list (otherwise undo would write locked cells). The password is a
salted SHA-512 with 100 000 rounds, as Excel writes it, kept only as its hash; `utils/sha512.ts`
is a small synchronous SHA-512 (`crypto.subtle` is async only), about 0.5 s per set or check.
Import also checks Excel's legacy 16-bit hash. `protection: false` adds a **Locked** check item to
the format menu; without the option no menu changes. Export writes `<sheetProtection>` and
`<protection locked="0"/>`; import (`protection: true`, part of `xlsx: 'full'`) protects the grid
after the rows are in, without clearing their undo. LibreOffice keeps the protection, the flags,
the hash and the unlocked cells (a case in the LibreOffice check). Rejected: a `readOnly` mode
(no per-cell locks, nothing to export); per-column `locked` (one source of truth, the cell format,
as Excel's styles); refusing the whole paste (Excel's way, see above); a weak legacy hash for new
passwords (Excel would accept it, but SHA-512 is what it writes and import needs it anyway). Not
done: Excel's "select locked / unlocked cells" flags (selection stays free), protected ranges
with their own passwords, workbook structure protection; the toolbar's column chooser is not
gated by `allowFormatColumns`.

- **104:** a `HYPERLINK(url, label)` function and a `link` column type: shown as a link,
  opened with Ctrl+click or Ctrl+Enter, only `http`, `https` and `mailto` (others shown as
  text). Excel export writes them as hyperlinks (or the function), import reads them, PDF adds
  a link annotation and Word a hyperlink.

Done (104): `HYPERLINK(url, [label])` (gives the label, as in Excel) and `renderer: 'link'` with
`link: { label }`, in `export/links.ts` and `utils/url.ts`. A cell is a link when its column is a link
column, or when its formula is a single HYPERLINK call (found by parsing; the address is worked out
on a scratch column, so the cell's cached result is untouched); HYPERLINK inside a larger formula
is only a value. Only absolute `http`, `https` and `mailto` addresses become links, checked by
`URL`; anything else is plain text everywhere (cells, Excel, PDF, Word, print, import). A plain
click selects (so a link cell can be edited and dragged over, as in Google Sheets); Ctrl/Cmd+click,
a middle click and Ctrl+Enter (key action `openLink`, which falls through to Enter on other cells)
open in a new tab with `noopener,noreferrer`, after the cancelable `beforeLinkOpen`. The `<a>`
has `tabindex=-1` (the grid moves focus by cell) and is read as a link; axe passes over link
cells in every theme preset. Excel export writes link columns as hyperlinks with the label as text,
HYPERLINK as a formula (a native Excel function), or with `formulas: 'values'` as a
hyperlink on its value; link cells without a format get Excel's hyperlink look. Import
(`hyperlinks`, in `xlsx: 'full'`) puts the address into a link column and `=HYPERLINK(…)` into a
`formulas` column. PDF gets `/Link` annotations with URI actions, Word `<w:hyperlink>`, print
`<a href>`. LibreOffice keeps the hyperlinks and works HYPERLINK out to the grid's values (a case in
the LibreOffice check). Rejected: a `type: 'link'` column type (about 60 places switch on the
type, and a link is how a text value is shown, so it is a renderer); opening on a plain click
(Excel's way, but the cell could then not be selected by mouse without leaving the page); allowing
any scheme with a blocklist (an allowlist cannot miss `javascript:` spelled another way). Not done:
links to places inside the workbook (`#Sheet2!A1`), HYPERLINK nested in IF and the like, and
copying a link cell as an HTML link.

## 105–106. Rich text and merges on paste (group C)

- **105:** a cell value may be rich text (runs of text, each with bold, italic, underline,
  strike, color, font and size). Shown in cells, print, PDF and Word; Excel export writes
  inline runs and import reads them (`'full'`); copy writes the runs as HTML and paste reads
  a cell's partial formatting. Editing a rich cell edits its text; how runs survive an edit is
  the group's decision, documented.
- **106:** with merges allowed, a pasted HTML table's `colspan` / `rowspan` become merged
  cells (round 6 gave the covered cells the area's format only).

Done (105): a value `{ richText: [{ text, bold?, italic?, underline?, strike?, color?, fontFamily?,
fontSize? }] }` (the shape ExcelJS uses), helpers in `utils/richText.ts`. Cells draw plain runs as
text nodes and the others as spans styled through `element.style`, as cell formats are, so the
strict CSP page draws them; looks are checked (`runLook`: hex, `rgb()` / `hsl()` or a color
name, font names of letters, digits, spaces, dots and dashes, sizes 0 to 410 pt) before any
writer sees them, and text is never parsed. The text of a rich value (runs joined) is what sort,
filters, find, rules, formulas, CSV and the clipboard's text read. Editing: the editor shows the
text; on save the text shared at the start and the end keeps its runs and what was typed between
takes the look of the character before it (of the first one at the start), a value with no look
left is a string again, an unchanged text is no change, a typed formula replaces the runs; the row
editor does the same. Rejected: a `contenteditable` rich editor (markup from a paste would reach
the page, it needs a toolbar and its own undo), dropping the runs on any edit (fixing a typo would
lose the formatting), keeping the runs only when the length is unchanged (any insertion would
lose them). Excel export writes inline string runs, every run with a whole font (its look over the
cell's format): LibreOffice reads a run without one as its default style's font, not the
cell's; print writes spans with classes of its
constructed stylesheet; the PDF draws runs on one line in their own fonts, sizes, colors, slant,
underline and strike, cut with an ellipsis; Word writes a run per run with `<w:strike/>`. Import:
`readXlsxSheet({ richText: true })` reads runs of shared and inline strings, leaving out a font
name, size or color equal to the font of the cell that shows them (Excel and LibreOffice write a
whole font on every run, so a run keeps only what differs from its cell); the import option `richText` (on with `xlsx: 'full'`). Copy writes a `<span
style>` per run; paste (`pasteFormats`) reads tags and classes inside a cell (`<b>`, `<s>`,
Excel's `<font class=font5>`, styled spans), drops what the cell's own format and the source's
normal style already say, and lays the pieces over the pasted text with white space matched
loosely (`alignRuns`); one look over the whole text stays a cell format, as in round 6. Pasted
and imported runs are kept only in columns with a new `richText: true`, so no app that pastes or
imports with `'full'` today finds objects in its rows (rejected: runs everywhere under
`pasteFormats` / `'full'`, which would change the values those apps save). LibreOffice: the
check has a rich text case: after LibreOffice saves the file the runs look the same (each run's
font over its cell's, compared, since LibreOffice gives a cell its first run's font and splits
fonts between cell and run otherwise than the grid), and `LEN` of a rich cell is worked out to
the grid's value. Not done: Ctrl+B / I / U and the cell menu still format
whole cells, not a part of the text; runs in a formula's result; runs wrapped onto several lines
in the PDF; the row form (`editType: 'form'`, group E) is not checked for rich values.

Done (106): a new option `pasteMerges` (default false, independent of `pasteFormats`): when the
pasted HTML matches the text, the cells pasted over lose their merged areas (an area reaching out
of the range is unmerged whole) and the table's `colspan` / `rowspan` are merged over the cells
they land on, cut at the last row and the pasted columns, as Excel's Paste all does; values,
formats and areas are one undo step. An area is left out when its first cell is read-only, when it
crosses a pinned edge or a column that is not data, and when one value fills a range.
`beforePaste` gets `merges`. Rejected: merging whenever spreadsheet mode is on ("merges
allowed" read as the cell menu's rule), which would change what a paste does in grids that exist
today; refusing the paste over part of a merged area, as Excel does (the grid has no message for
it; unmerging is what the user asked for by pasting).

## 107–108. Functions (group D)

- **107:** `INDIRECT` and `OFFSET` (volatile, with their dependencies tracked so a change
  recalculates them), `LET`, `LAMBDA` (and a `LAMBDA` in a name callable as a function),
  `MAP`, `REDUCE`, `SCAN`, `BYROW`, `BYCOL`, `MAKEARRAY`, `TAKE`, `DROP`, `CHOOSEROWS`,
  `CHOOSECOLS`, `VSTACK`, `HSTACK`, `TOCOL`, `TOROW`, `WRAPROWS`, `WRAPCOLS`, `TEXTSPLIT`,
  `TEXTBEFORE`, `TEXTAFTER`. Excel export writes each with its `_xlfn.` prefix; the LibreOffice
  check gets a case for those LibreOffice knows.
- **108:** API.md lists every supported function by category; a test checks that the list,
  the engine and the Excel writer agree.

Done (107): every function listed, in new files next to the engine: `formula/arrays.ts` (the
array shaping functions, `TEXTSPLIT`, and `TEXTBEFORE` / `TEXTAFTER` with all six of Excel's
arguments, replacing the three-argument versions) and `formula/lambda.ts` (`LET`, `LAMBDA`,
the functions calling one, `INDIRECT`, `OFFSET`), merged into `FUNCTIONS` / `LAZY_FUNCTIONS`
in one line each. The engine binds names in a chain of frames, so a `LAMBDA` keeps the `LET`
names around it; it is called where it is written (`LAMBDA(x, x + 1)(5)`, a new `apply`
node), through a `LET` name, or from a grid or workbook name (`=Tax(B2)`, recursion
included). Errors reach a `LAMBDA` and a `LET` name as values, as in Excel. `INDIRECT` and
`OFFSET` mark the engine as reading cells, so every change works them out again as it does
for addresses (the grid has no finer dependency graph to track; this is the same recalculation
Excel gives a volatile function). They also give references: `OFFSET(INDIRECT("B2"), 1, 0)`,
`ROW(OFFSET(…))`. Also needed and added: array constants `{1,2;3,4}`, left-out arguments
(`TAKE(A1:C9,,2)`), a `#CALC!` error for an empty array or an uncalled `LAMBDA` (ERROR.TYPE
14), and `IFERROR` / `IFNA` cell by cell on arrays. Excel export: `_xlfn.` for the new
functions, `_xlpm.` for `LET` names and `LAMBDA` parameters, spelled as where they are bound;
a `LAMBDA` name is a defined name called by its name. `LET`, `LAMBDA`, `REDUCE` and a call of a
`LAMBDA` name are written as dynamic-array formulas (only Excel 2021 / 365 has them, so an
older Excel keeps the value). `INDIRECT` is written only with a constant A1 text, moved to
where the cell went (`INDIRECT("A1")` → `INDIRECT("A2")` under a header row); `OFFSET` only
where the rows and columns it can reach lie in the file as in the grid. Import reads the new
functions back (dropping `_xlpm.`), but not `INDIRECT` / `OFFSET`, whose text and moves count
in the file's cells. The LibreOffice check gets a `functions-round7` case: 22 formulas, all
equal to the grid's in LibreOffice 26.8 (`LET`, the array functions, `TEXTSPLIT`, the new
`TEXTBEFORE` arguments, `INDIRECT` with its moved text, `OFFSET`, array constants); LibreOffice
has no `LAMBDA` (`Err:509`), so those are checked against Excel's documented examples only.
Rejected: a dependency graph for `INDIRECT` (the grid recalculates whole sheets per data
version; a graph would serve two functions), treating every `LET` as spilling (it would make
every grid with a `LET` column cache per version; only a `LET` over an array does), writing
`INDIRECT` text unchanged (it would read the wrong cells under the header row). Known
differences from Excel: `INDIRECT` / `OFFSET` results are values, not references, beyond
`OFFSET`, `ROW` and `COLUMN` (`CELL("address", OFFSET(…))` has no counterpart); whole-row
text (`INDIRECT("2:2")`) is `#REF!`; optional `LAMBDA` parameters (`[x]`) and `ISOMITTED` are
not supported; `TEXTBEFORE` with a negative instance counts delimiters found from the left.
A function an app registered under a new name (`MAP`, `OFFSET`) keeps winning.

Done (108): the Function reference table of API.md gains the groups Arrays and LET and LAMBDA
and names `INDIRECT`, `OFFSET`, `TEXTSPLIT`; a line under it names the functions the Excel
export does not write (`COALESCE`, `ROW`, `COLUMN`, `ERROR.TYPE`, `CEILING.PRECISE`,
`FLOOR.PRECISE`). `test/function-list.test.ts` reads the table and checks that it holds every
name of `functionNames()` and no other, each in one group; that the functions the writer does
not write (`excelFunctionName`, new) are exactly the ones API.md names; and that the writer's
`NATIVE` / `PREFIXED` lists hold no function the engine lacks. 220 names before this round, 241
after (aliases included).

## 109–110. Edit form (group E)

- **109:** `editType: 'form'` (and `openRowForm(rowId)` / `openRowForm()` for a new row): a
  dialog with a field per editable column, using the columns' editors, validation and
  dependent options, saving as one change and one undo step. Keyboard and screen reader as
  the other dialogs; texts in all locales.
- **110:** `form` options: field order, groups with titles, columns per row, fields shown
  only in the form; a narrow screen stacks them.

Done (109): `editType: 'form'` opens the row form where a cell editor would open (Enter, F2,
typing, a double click, `startEditing`; Enter on a check box cell too), on the cell's row with
the keyboard in that cell's field and the typed key in it; a read-only cell opens nothing, and
paste, fill and Delete still write cells. The form (still `ui/RowForm.ts`, with the new parts in
`ui/rowFormEditor.ts`, `ui/rowFormChecks.ts` and `ui/rowFormLayout.ts`, so it can become a
module) puts a column's own editor in its field when the column names one the form has no field
of its own for (`textarea`, `multiselect`, `treeselect`, `datetime`, `daterange`, `rating`,
`slider`, `file`, registered names, factories): built with the draft as its row, its pop-ups in
the dialog (the grid's api with `elements.root` swapped for it), built again when its list
follows another field. Save checks the draft as one row, then asks every `asyncValidator` whose
value is not known to be valid, all at once, the form `aria-busy` with a "Checking…" status
line, and stays open on a refusal, a failure or a timeout; answers are kept for the form's life
and handed to the grid (`AsyncValidation.remember`) so the write does not ask again. One undo
step either way; `beforeRowsAdd` refusing a new row resolves with null (the save threw and the
form stayed open). Messages are tied to their fields by `aria-describedby`; Tab stays in the
form (a modal dialog alone let it out to the browser). New: `beforeRowForm` (cancelable),
`rowFormSaved`, Angular outputs for both, `openRowForm`'s `focus` and `layout`, the
`formChecking` text in the eight languages; a form opened over another resolves the first with
null (it never resolved). Unit tests 21 new; browser tests (`rowform.spec.ts`, Chromium, Firefox
and WebKit): axe over the open form, typing, Tab, Enter, undo, Escape and the server check; the
CSP page opens a form with a layout. **Changed for existing apps:** the form now waits for
`asyncValidator` answers before it closes (it closed after the synchronous checks and marked the
row later), and columns that name a special editor get it in the form (they got a text box,
which wrote an array or a date-time as text); columns without an `editor`, including `select`,
`combo`, `date` and lookups, keep the form's own fields. Rejected: every column through its cell
editor (the date column would change from the date box to the calendar, and select columns from
the form's drop-down to the cell's: a change of default); a non-modal dialog with a hand-made
trap (the modal one makes the page inert for screen readers); asking the async checks field by
field as the user types (one burst on save matches `save()` and does not query the server for
half-typed values). Not done: Escape with an editor's list open (combo, multi-select) cancels
the form, as it cancels the edit in a cell.

Done (110): the `form` option (`RowFormLayout`: `fields`, `groups` of `{ title, fields, columns?
}`, `columns` 1 to 4) and `openRowForm`'s `layout`. `fields` orders (the rest follow in column
order); groups are `<fieldset>`s with a `<legend>`, the fields in no group after them in a plain
block; a column with `hidden: true` listed in the layout is a form-only field. The columns go in
as `--gn-form-columns` (and a field's span as `--gn-field-span`) through the CSSOM, so the
strict CSP page passes; the dialog is 280 px per column, at most the window less 32 px;
`form.span` takes any number, kept to the form's columns. Below 520 px every field stacks (the
browser test checks it at 420 px). Without a layout the form's markup is as before. Storybook:
Editing › Editing has `editType: 'form'` and a Row form section (fields per line, groups, a
form-only field). Rejected: a `formOnly` column flag (`hidden` plus a listing says the same, and
a hidden column already showed in the form with its own `form` settings); container queries for
the stacking (the dialog is sized by the window, so a media query is enough, and the form's
existing 520 px rule already used one).

## 111–112. Data adapters (group F)

- **111:** its own entry point (`gridnova/adapters`, nothing added to the main bundle):
  `odataSource`, `restSource` and `graphqlSource` make a `dataSource` from a URL. Sort,
  filters (the filter model and the filter builder), paging, counts, group rows and set-filter
  values are translated to each protocol (OData `$filter`, `$orderby`, `$skip`, `$top`,
  `$count`, `$apply`; REST through a mapping the app gives; GraphQL variables). Tested
  against a mock `fetch`.
- **112:** `save()` through the same adapter: inserts, updates and deletes as OData requests
  (or `$batch`), REST calls or GraphQL mutations, with the server's errors on the rows.

**Done (111).** `gridnova/adapters` is a tsup entry of its own (`src/adapters`, `exports` and
check-packs list it; check-packs also fails if `odataSource` shows up in `dist/index.*` or the
script-tag build). All three sources share one translation: the grid's request becomes a
`FilterNode` tree with the grid's own meaning (text ignoring case, a date's equals as its local
day, `in` with blanks, combined filters by part kind, the filter builder's groups, open group
keys, `parentField` for tree levels), which OData writes as `$filter` / `$apply` and REST and
GraphQL send as JSON. OData literals are typed by `columns` / `fields` and checked (a value or
property name that is not of its type throws); `in` is written as `eq … or` unless `useIn`
(4.01). Group levels use `$apply=filter/groupby/aggregate` with the count in `__count`;
`totals: true` asks `$apply=aggregate` per top-level block. Set-filter values are `in` lists,
and `getFilterValues(colId)` fetches distinct values for `filterValues` (the grid has no
function form; adding one was out of scope). Reads pass the grid's signal and retry only when
`retry` is set (the grid has no retries of its own). Pivot requests are refused by OData. The
story `Data › Data adapters` runs the three against a pretend server in the page that parses
the OData it gets, and a Storybook test checks each translation round trip against the same
filter in memory. Standalone the entry is 18 KB minified (7 KB gzip). Docs: API.md, Data
adapters.

**Done (112).** `source.save` is a `SaveHandler`. OData sends `POST` / `PATCH` (or `PUT`) /
`DELETE` with `If-Match` and `Prefer: return=representation`, or one `$batch` (JSON 4.01 or
multipart 4.0, atomic by default); REST sends one call per row (`saveRequests` to change them);
GraphQL one mutation per row. Answers go back as `updates` (only fields the row or columns
have); errors are mapped to cells from OData `details[].target`, problem details `errors`,
error lists and GraphQL `extensions.field`. Because the grid commits nothing when a save has
errors, a non-atomic save that half succeeds would send the successful rows again; the
handler remembers them and skips or converts them (an insert becomes an update under the
server's key) on the next save. Three new `localeText` keys in all eight locales; their
English defaults come from the core's `DEFAULT_LOCALE_TEXT`, which takes the standalone entry
to 40 KB minified (14 KB gzip), a chunk an app shares with the main bundle. Not done:
retries for saves, a save abort signal (the grid's `SaveHandler` has none), OData deep
inserts; a multipart answer without `Content-ID`s is matched to the requests by order.
Docs: API.md, Saving through an adapter.

## 113–115. Leftovers and translations (group G)

- **113:** a push into a grouped, sorted grid moves only the changed rows and its group totals
  by the difference where exact (round 6 left it to the full pipeline); the footer totals
  cache gets a cap (an option, with a sensible default) and is dropped when the rows change
  otherwise; a cut across sheets rewrites the source grid's own `names` too.
- **114:** Angular cells with signal inputs (`input()`) tested in an AOT-compiled test, and
  inputs left out of a new `ngCell` reset for them too.
- **115:** eight more locales (Portuguese (Brazil), Italian, Dutch, Polish, Russian, Turkish,
  Indonesian, Thai), each its own entry point, key sets checked like the others; a note that
  they await a native-speaker review.

Done (113): **Grouped pushes.** The first value push into a grouped list (`groupBy`, no
`groupAggFiltering` filters on totals, no `groupFilter`) runs the full pass and keeps, for every
group it draws, its rows in data order with their places in `roots`, a `ColumnTotals` over
them and, for an open group of the last level, its drawn order and sort modes
(`RowModel.grouped`). The next pushes (`moveGrouped`) find each changed row in its groups by
its old values (`TransactionService` now keeps the old copies for grouped grids too), test the
filters again and put it into the groups of its new values; only the groups it left, joined or
stayed in change: rows by `rebuild`, drawn rows by binary search (`findSorted` /
`placeSorted`, now shared with `moveChanged`), totals through `ColumnTotals.update` and a new
`resize` that moves only uncounted slots, so a total moves by the difference where exact and is
added up again from the kept numbers in data order otherwise. A group whose first row changed
takes that row's value as its key and is placed again among its siblings as the stable full
sort places it. The footer reuses the flat `ColumnTotals`; the pass numbers the rows itself
(the generic loop was most of what was left). It falls back to the full pass when a group would
appear or empty, when a row moves between subgroups of a closed group that `groupCache` still
remembers (one might empty), when a sort mode might change, for a deleted changed row, and on
the first push after anything else. A seeded test pushes 300 times (30 seeds: one or two levels,
open, closed and partly open groups, total rows, filters, deleted rows, sorts by the pushed and
other columns) into a grid and a twin that works every row out after each push, and compares
rows, levels, row numbers, every group's key, label, count, rows, totals and `avgCounts`, the
footer and the group cache, numbers by `Object.is` (pushes into fields nothing reads keep the
light path of round 5, rounded, and are compared to 9 digits); mutations of five steps fail it
and two targeted tests hold the remaining guards (one caught a wrong subgroup id). Bench
(Chromium, 1M rows, grouped by region, every group open, sorted by price, 20 prices a frame,
new case in `apps/e2e/bench`): median call 1,344 → 43.8 / 43.1 ms in two runs, p95 1,519 →
58 / 56 ms; the flat cases unchanged. **Cap.** `totalsCacheSize` (default 2^24 numbers, 128
MB, far above a million rows with a few aggregate columns) caps the kept numbers of both caches;
above it the push adds up the rows as before. Both caches are dropped on any pass that does not
use them (tree data, a grouped full pass, new data), not only when the flat path next runs.
**Names on cut.** A cut pasted into another linked sheet rewrites the source grid's own `names`
too: `SheetLinks.namesOf(model)` (new) reaches a linked grid's names through the workbook, and
an entry in the target grid's undo step puts them back (its texts follow later server inserts
like the other kept formulas). Rejected: rewriting the source names from the source grid on its
next refresh (the cut and the paste would be two undo steps in two grids); Kahan sums for
groups (rounds differently from the full pass, as in 93); keeping groups across opening and
closing (the full pass owns that state). Not done: a push that empties or creates a group still
runs the full pass; a cut and paste inside one sheet still moves only the pasted formulas.

Done (114): the Angular adapter's tests compile the components of `packages/angular/test/aot`
with `ngc` (full AOT, the `@angular/compiler-cli` of the package) in a Vitest global setup,
into `test/aot/dist`, and `test/signals.test.ts` imports the compiled file: a cell component
whose five inputs are all `input()` (one aliased, two with `numberAttribute` /
`booleanAttribute`, one `input.required`). Three tests: the class carries `ɵcmp` and
`reflectComponentType` reports every input as a signal input; the inputs are set, aliases and
transforms included; on the same component element, inputs a new `ngCell` leaves out return to
their initial values and come back when set again, while the required one keeps its last value.
The reset code of 95 already handled signal inputs (read through the signal), so no change was
needed there; disabling that read fails the third test. An input with a `transform` is reset
through `setInput`, so it gets the transform of its initial value, as documented. Rejected: the
Analog Vite plugin (a new dependency, and an AOT compile in Vite's dev mode, not the `ngc` an
app's build runs); compiling every adapter test AOT (the JIT tests define their components
inline beside the tests, which keeps them readable); the compiler's JIT transform
(`angularJitApplicationTransform`), which the item ruled out by asking for AOT. Costs about ten
seconds per run of the Angular tests (11 tests, 5 files).

Done (115): Portuguese (Brazil), Italian, Dutch, Polish, Russian, Turkish, Indonesian and Thai,
each its own entry point (`gridnova/locales/pt-BR`, exported as `ptBR` because an identifier
cannot hold the hyphen; `it`, `nl`, `pl`, `ru`, `tr`, `id`, `th`) in the build, the package
exports and the Storybook language menu. The key-set test covers all fifteen (62 tests; a code
with a region is the locale itself). Counted texts in Polish and Russian put the number after a
colon or in brackets, since `{count}` cannot choose between their plural forms; Turkish
sentences never hang a suffix on a placeholder. API.md marks the eight as awaiting a
native-speaker review. Keys other round 7 groups add are not in these files yet: they are
filled in at the merge.
