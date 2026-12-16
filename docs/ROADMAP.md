# gridnova roadmap: closing the gaps with other grids

Status of the work that brings gridnova level with the commercial grids (AG Grid, DevExtreme,
Syncfusion, MUI X, Handsontable), after the validation work, all shipped in 1.0.0. Each item lists what it
adds, the decisions taken, and where it is documented once done.

How to use a feature: see [API.md](API.md). This file says what is planned and why.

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

| #   | Item                                                   | Group | Status  | Docs (API.md)               |
| --- | ------------------------------------------------------ | ----- | ------- | --------------------------- |
| 13  | Browser tests with Playwright                          | A     | planned | CONTRIBUTING.md             |
| 14  | Header text wrap and auto header height                | B     | planned | Column definition, Header   |
| 15  | Sticky group rows                                      | B     | planned | Grouping                    |
| 16  | Row animation                                          | B     | planned | Grid options                |
| 17  | Responsive columns (hiding priority, row details)      | C     | planned | Responsive columns          |
| 18  | Built-in translations (vi, ja, zh, ko, fr, de, es)     | C     | planned | Translations                |
| 19  | Row spans (`rowSpan`, editable)                        | D     | planned | Row spans                   |
| 20  | Aligned grids                                          | D     | planned | Aligned grids               |
| 21  | Combined column filters (multi-filter)                 | E     | planned | Filter popup                |
| 22  | Lazy tree children from the server                     | E     | planned | Tree data, Server-side data |
| 23  | More formula functions and A1 references               | F     | planned | Formulas                    |
| 24  | Richer charts (combo, second axis, pivot charts)       | F     | planned | Range charts                |
| 25  | Natural-language query hook                            | G     | planned | Natural-language queries    |
| 26  | Performance pass on 1,000,000 rows                     | G     | planned | Performance                 |
| 27  | PDF font subsetting and compression                    | G     | planned | PDF export                  |
| 28  | Word (.docx) export                                    | G     | planned | Word export                 |
| 29  | Leftover gaps of round 1                               | H     | planned | (each feature's section)    |
| 30  | Release readiness: docs site, packaging checks         | H     | planned | CONTRIBUTING.md, README.md  |
| 31  | Collapsible column groups                              | B     | planned | Column definition           |
| 32  | Live viewport data (push updates for rows in view)     | E     | planned | Live viewport data          |
| 33  | Group footers and a pinned grand total                 | E     | planned | Grouping                    |
| 34  | List view for narrow screens                           | C     | planned | List view                   |
| 35  | Built-in toolbar (search, density, export, columns)    | C     | planned | Toolbar                     |
| 36  | Server block cache, purge and refresh strategies       | E     | planned | Server-side data            |
| 37  | Spreadsheet mode: A/B/C headers, name box, formula bar | F     | planned | Spreadsheet mode            |
| 38  | Cell data type inference and hidden rows               | H     | planned | Column definition, Methods  |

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
