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
