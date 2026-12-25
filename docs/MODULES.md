# Splitting gridnova into a display core and feature modules

Status: **phases 0, 1, 2a and the editors and renderers done** (see "Progress"); the rest is a plan. Decisions still open are at the end.

## Goal

- `gridnova/core` is a data display table: it shows rows and columns and nothing more.
- Every feature is a module. A module does one thing, and an app pays for it only when it
  imports it.
- Modules do not depend on each other's code. The core does not depend on any module.
- An API that several modules take part in (export, state, menus, "can this cell be edited?")
  works with whatever modules are present, without `if (module is on)` checks.

## Why `gridnova/lite` is heavy today

Bundlers keep any code that is referenced, whether or not it runs. Three things keep almost
everything referenced:

1. `GridCore`'s constructor creates about 45 services and views with `new X(this)`, whatever
   the options say. `RowForm`, `SheetService`, `FilterBuilder` and the rest are referenced by
   every grid.
2. The `Grid` facade has 201 methods, and each calls a service directly. Methods of a class
   are never tree-shaken.
3. Services call each other directly:

   | Called service     | Where from                                                          |
   | ------------------ | ------------------------------------------------------------------- |
   | `protection`       | 42 calls in 16 files (`allows`, `refuse`, `firstBlocked`)           |
   | `sheetSvc`         | 58 calls in 12 files (merges, frozen rows, named ranges)            |
   | `server`           | 56 calls in 19 files, mostly `server.active`                        |
   | `pivot`            | 56 calls in 21 files, mostly `pivot.active`                         |
   | `notes`, `formats` | read by `CellView`, `ExportService`, `ClipboardService`, `cellMenu` |

The eight modules shipped so far (excel, pdf, word, charts, pivot, formulas, clipboard-html,
ai) work because the core only asks the registry for their code. They weigh about 76 KB gzip
together. The other about 186 KB is everything above.

## Rules

1. **The core imports no module.** It imports only `core/`, `model/` (client rows),
   `ui/` (the views that draw the grid) and `shared/`.
2. **A module imports only the core and `shared/`, never another module's files.** Code two
   modules need (for example the sheet snapshot that CSV, Excel and PDF all read) moves to
   `shared/` as stateless functions. It costs nothing until a module that uses it is imported.
3. **A module that builds on another says so** (`requires: ['formulas']`). Registering it
   without that module throws an error naming the import to add. It may call the required
   module's public service through `core.get('formulas')`, never by importing its files.
4. **No `if (module is on)` in the core or in modules.** The core asks an extension point. An
   extension point nobody contributes to is what "off" looks like.
5. A lint rule (`no-restricted-imports` per folder) and a test enforce rules 1 and 2. A size
   budget for the display-only grid enforces the outcome.

## The module contract

```ts
interface GridModule<N extends string = string> {
  name: N;
  /** Modules this one builds on. */
  requires?: GridModuleName[];
  /** Creates the module's service for one grid. Absent → the module adds no state. */
  create?(core: GridCore): ModuleService;
  /** API methods this module adds to `Grid` (see "The API" below). */
  api?: Record<string, (core: GridCore, ...args: never[]) => unknown>;
  /** What the module adds to the core's extension points. */
  contributes?: Contributions;
  /** Default English texts the module's UI uses (merged into the locale). */
  texts?: Partial<LocaleText>;
  /** Runs once, the first time the module is registered. */
  setup?(): void;
}
```

The current `GridModule` (name, parts, setup) is a subset: existing modules move over without
changing their imports.

## Shared behaviour: extension points instead of switches

Three kinds of extension point cover every place where the code today calls another feature
directly.

### 1. Keyed registry: one owner per key

Used where a call names what it wants. The owner of the key answers. A missing key throws an
error naming the module to import.

| Registry                                  | Keys and their owners                                                                               |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------- |
| export formats                            | `csv` → csv, `xlsx` → excel, `pdf` → pdf, `docx` → word                                             |
| import formats                            | `csv` → csv, `xlsx` → excel                                                                         |
| editors                                   | `text`, `number`, `select` → editing; `date` → editors-date; `tree`, `multi`, `file` → editors-rich |
| renderers                                 | `tags`, `rating`, `image`, `sparkline` → renderers                                                  |
| aggregates                                | `sum`, `avg`… → grouping                                                                            |
| side panels, status panels, toolbar items | the module that draws each one                                                                      |
| row source                                | client rows (core), `server` → serverRows, `viewport` → liveViewport                                |

`exportData({ format: 'xlsx' })` becomes a registry lookup. No module knows the others exist.

### 2. Chains: every module answers, the core combines

Used where several features have a say in one question.

| Chain            | Question                                                                             | Combined by           | Contributors                                                                          |
| ---------------- | ------------------------------------------------------------------------------------ | --------------------- | ------------------------------------------------------------------------------------- |
| guards           | may this cell be edited, pasted, cleared? may this column be sorted, resized, moved? | all must allow        | core (`editable: false`), protection, validation, serverRows (loading rows)           |
| value transforms | what does this cell show?                                                            | in order              | formulas (`=A1*2` → 42)                                                               |
| cell spans       | does this cell cover others?                                                         | first answer wins     | spreadsheet (merged cells), core (`rowSpan`)                                          |
| cell decorations | what classes and markers does this cell get?                                         | all apply             | notes (marker), cellFormats, flash, presence, conditional rules                       |
| row pipeline     | which rows are shown, in what order?                                                 | stages in fixed order | filter (10), sort (20), grouping / treeData / pivot (30), pagination (40)             |
| layout slots     | what goes above, below, beside the body?                                             | ordered list          | toolbar, sheetBar, groupPanel (top); pager, statusBar (bottom); sidePanel (side)      |
| menu items       | what does the header or cell menu offer?                                             | merged, by `order`    | sort, filter, grouping, columnInteraction, spreadsheet, notes, cellFormats, clipboard |
| key bindings     | what does this key do?                                                               | first handler wins    | editing, clipboard, find, rangeSelection, spreadsheet                                 |
| state slices     | what does `getState()` hold?                                                         | merged object         | sort, filter, grouping, pagination, spreadsheet (merges), columnInteraction           |

Example: today `EditService` calls `core.protection.firstBlocked(cells)`, so editing pulls in
protection. After:

```ts
// core
canEdit(cell) { return this.guards.edit.every((g) => g(cell) !== false); }

// protection module
contributes: { guards: { edit: (cell) => !isLocked(cell) } }
```

Without the protection module the chain is empty and every cell can be edited. Neither file
mentions the other.

**An API that belongs to two modules.** Each method has exactly one owner. When a second module
needs to take part, the owner exposes a chain or a registry, and the second module contributes
to it. Example: `getState()` belongs to the state module; sort, filter and the others each
contribute a slice (`state: { key: 'sort', get, set }`), and `getState()` merges the slices it
finds. With only the sort module, the state is `{ sort }`.

### 3. Events

Modules that only react listen to the core's events: flash (`cellValueChanged`), presence,
persistState (view changes), alignedGrids (column changes). No one calls them.

### `server.active` and `pivot.active`

These two flags are checked in about 40 files because they change what the rows are. They
become properties of the row source and of the pipeline: the core asks
`rowSource.capabilities` (can it sort on the client? does it know the row count?) and
`pipeline.mode` instead of asking a module.

## The API

Each module adds its own methods to `Grid`, and TypeScript sees them only when the module is
imported (module augmentation, as Chart.js and dayjs plugins do):

```ts
// modules/excel.ts
declare module '../api/Grid' {
  interface Grid<T> {
    exportExcel(options?: ExportOptions): Promise<void>;
  }
}
export const excelModule: GridModule<'excel'> = {
  name: 'excel',
  api: { exportExcel: (core, options) => /* ... */ },
};
```

The core keeps a small table of method name → module name (strings only, about 1.5 KB gzip).
Calling a method whose module is missing throws the same `missingModule` error as today.
`Grid` itself keeps only the core's methods: data, columns, scrolling, events, `destroy`.

## The modules

The reference counts are the calls from outside the service today, which is roughly how much
work it takes to cut each one out.

### Core (display only)

Frame, BodyView, HeaderView, FooterView, CellView, Renderer, RowHeights, ColumnModel, RowModel
(client rows, empty pipeline), Registry, events, plugins, modules, value formatting and type
inference, themes, density, RTL, column pinning, header groups, focus and keyboard navigation,
Announcer (accessibility stays in the core), core locale texts.

### Data view

| Module        | Contains                                                             | Requires | Refs today                    |
| ------------- | -------------------------------------------------------------------- | -------- | ----------------------------- |
| sort          | model/sort, header click, sort API                                   |          | part of `view` (23 API calls) |
| filter        | model/filter, quick filter, filter row                               |          | part of `view`                |
| filterMenu    | FilterMenu, FilterDateTree, Select                                   | filter   | 2                             |
| filterBuilder | FilterBuilder, advanced filter                                       | filter   | 5                             |
| grouping      | groupBy, aggregates, totals, StickyGroupRows, date intervals         |          | part of `view`                |
| groupPanel    | GroupPanel                                                           | grouping | 6                             |
| treeData      | tree rows, TreeLoader                                                |          | 9                             |
| pivot         | PivotService, model/pivot, PivotDrill (module today, still wired in) | grouping | 56                            |
| pagination    | Pager                                                                |          | small                         |
| masterDetail  | DetailService                                                        |          | small                         |
| pinnedRows    | PinnedRows                                                           |          | small                         |

### Data sources

| Module       | Contains                           | Refs today |
| ------------ | ---------------------------------- | ---------- |
| serverRows   | ServerRows                         | 56         |
| liveViewport | LiveViewport                       | 2          |
| transactions | TransactionService, remote changes | small      |

### Selection and interaction

| Module            | Contains                                                                      | Requires  | Refs today       |
| ----------------- | ----------------------------------------------------------------------------- | --------- | ---------------- |
| rowSelection      | checkbox column, selection API                                                |           | part of `select` |
| rangeSelection    | ranges, fill handle (model/fill)                                              |           | part of `select` |
| clipboard         | ClipboardService, ClipboardHandler (copy; paste goes through the edit guards) |           | 15               |
| clipboardHtml     | (module today)                                                                | clipboard |                  |
| columnInteraction | resize, move, autosize, ColumnWidthDialog                                     |           | 1                |
| rowDrag           | RowDragHandler                                                                |           | small            |
| menus             | Menu, headerMenu, cellMenu (items come from the menu items chain)             |           | small            |
| find              | FindBar                                                                       |           | 8                |
| tooltip           | Tooltip                                                                       |           | small            |

### Editing

| Module      | Contains                                                                                                   | Requires | Refs today         |
| ----------- | ---------------------------------------------------------------------------------------------------------- | -------- | ------------------ |
| editing     | CellEditing, EditService, EditorRing, text/number/select/checkbox editors, History (undo), change tracking |          | about 60 (`edits`) |
| editorsDate | Calendar, date editors                                                                                     | editing  | registry           |
| editorsRich | tree select, multi select, file, rating, slider editors                                                    | editing  | registry           |
| validation  | rules, AsyncValidation, row validator                                                                      | editing  | small              |
| save        | SaveService (the adapters are already a separate entry)                                                    | editing  | small              |
| rowForm     | RowForm and its parts                                                                                      | editing  | 3                  |

### Around the grid

toolbar (2 refs), sidePanel (4), statusBar (4), adaptive (responsive, list view), flash,
presence (5), notes (12), renderers (tags, rating, media, sparkline: registry only),
alignedGrids, state (initialState, persistState; reads the state slices).

### Spreadsheet

| Module      | Contains                                                                                                | Requires      | Refs today  |
| ----------- | ------------------------------------------------------------------------------------------------------- | ------------- | ----------- |
| formulas    | the functions (formulaModule); the parser and evaluator are formulaEngineModule                         | formulaEngine | done        |
| spreadsheet | SheetService (named ranges, merges, freeze, insert and delete rows and columns), SheetBar, date serials | formulas      | 58          |
| cellFormats | FormatService, user formatting                                                                          |               | 17          |
| protection  | ProtectionService, sha512                                                                               |               | 42          |
| workbook    | createWorkbook, linkSheets                                                                              | spreadsheet   | entry today |

### Files

csv (export and import of delimited text), print, excel, pdf, word, charts, import (the file
picker and dispatch to the import formats registry). The sheet snapshot all writers share
moves from ExportService (27.7 KB today) to `shared/`.

### Already modules

ai.

### Presets

Nobody should have to list 40 modules. Presets are arrays of modules:

| Entry or preset      | Holds                                                                                                     |
| -------------------- | --------------------------------------------------------------------------------------------------------- |
| `gridnova/core`      | the display table                                                                                         |
| `standardModules`    | sort, filter, filterMenu, rowSelection, columnInteraction, pagination, menus, editing, clipboard, tooltip |
| `spreadsheetModules` | standard + rangeSelection, formulas, spreadsheet, cellFormats, protection, notes, excel                   |
| `gridnova`           | everything, as today                                                                                      |

## Expected size

The display core is estimated at about 50 to 70 KB gzip: the views, the two models, the
facade without feature methods, and the core texts. Each module then costs about what it
brings, as the current eight do.

## Progress

The display grid is `src/display.ts`: what `gridnova/lite` exports, with no module
registered. It is not published until it holds only the display table (phase 6, as
`gridnova/core`); `size-budget.json` measures it so that every feature moved out shows.

| After                           | Display grid (min / gzip) | Moved out                                                      | `gridnova/lite` |
| ------------------------------- | ------------------------- | -------------------------------------------------------------- | --------------- |
| Phase 0                         | 559.0 KB / 181.2 KB       | row form (5.2 KB)                                              | 186.4 KB gzip   |
| Phase 1                         | 501.4 KB / 163.4 KB       | 10 modules (17.8 KB)                                           | 186.8 KB gzip   |
| Phase 2a                        | 485.2 KB / 158.2 KB       | filter popup (5.2 KB)                                          | 187.1 KB gzip   |
| Editors, renderers              | 438.1 KB / 143.7 KB       | editors, renderers (14.5 KB)                                   | 188.1 KB gzip   |
| Export                          | 410.1 KB / 132.8 KB       | export (CSV, print, the sheet of Excel/PDF/Word)               | 188.3 KB gzip   |
| Sheet                           | 400.5 KB / 129.6 KB       | sheet (insert and delete columns and rows, formulas following) | 188.9 KB gzip   |
| Formula bar, server rows, pivot | 376.4 KB / 122.2 KB       | formula bar into sheet; serverRows; PivotService into pivot    | 186.5 KB gzip   |
| Small option modules            | 370.1 KB / 120.4 KB       | flash, alignedGrids, responsive, lazyTree                      | 187.0 KB gzip   |
| Formula engine                  | 361.6 KB / 117.2 KB       | the formula parser and evaluator (formulaEngine)               | 191.5 KB gzip   |
| Sheet menus                     | 359.1 KB / 116.5 KB       | the spreadsheet items of the cell and row number menus         | 191.7 KB gzip   |

Phase 0 built:

- The contract (`core/modules.ts`): a module may have `create` (a service of its own),
  `requires` (modules it builds on) and `contract` (1). `GridCore.feature(name)` gives the
  service or throws the error naming the import; services get `destroy()` with the grid.
- `src/features/<name>/` for a feature's files. The core knows a service's type only
  through `FeatureServices`, which the feature fills in with `declare module`.
- `test/boundaries.test.ts`: the core imports no feature and no module entry; a feature
  imports no other feature. A test, not a lint rule: it reads `import type` and
  `declare module` too.
- The row form as `rowFormModule` (`gridnova/modules/row-form`). `gridnova/lite` registers
  it itself, so apps on lite see no change.

Phase 1 moved out import, find, the filter builder, the column width dialog, the note
editor, the side panel, the toolbar, the group panel, the status bar and live viewport
values, each a module of its own (`gridnova/modules/<name>`), and built:

- **Lifecycle hooks** on a feature's service (`FeatureService`): `attach`, `ready`,
  `beforeLayout`, `laidOut`, `redrawn`, `painted`, `optionsChanging`, `optionsChanged`,
  `destroy`. The core runs them (`GridCore.notify`) for every service that has them, so the
  renderer and `setOptions` no longer name the bars and panels.
- **Layout slots** (`Frame.mount(el, slot, order)`): top (toolbar 10, sheet bar 20, group
  panel 30) and bottom (pager 10, status bar 20, announcer 30, side panel 40), in place
  whatever order the modules come in.
- **Offering another feature's action**: a menu item, a key or a button that opens another
  feature asks the registry for it (`GridCore.maybe(name)`) and is left out, or does
  nothing, without it (the header menu's filter builder and column width items, Ctrl+F,
  Shift+F2, dropping a header on the group panel). Calling the feature's API without it
  throws the error naming the import (`GridCore.feature(name)`); closing it and asking
  what is open do not.
- Shared code moved out of the features into the core: `summarize` (`ui/rangeSummary.ts`,
  for `getRangeSummary`), the header and option helpers of importing
  (`import/importSheet.ts`, for `importWorkbook`), `FindMatch` / `FindOptions` (types).
- `queryAssistant`'s input lives in the status bar: a grid with it and without the
  status bar module throws at creation.

Phase 2a moved out the filter popup (`filterMenuModule`; its operator lists stay in the core,
`ui/filterOps.ts`, for the filter row and the filter builder).

**The row pipeline as stages (the rest of phase 2) is on hold.** Measured on the display
grid, sorting (`model/sort.ts`, 3.6 KB minified), filtering (`model/filter.ts`, 3.4 KB),
grouping and its incremental updates in `RowModel` (about 9 KB), the pager (2.6 KB) and the
sticky group rows (3.1 KB) come to about 22 KB minified, 7 KB gzipped. Taking them out means
rewriting `RowModel.compute` and its incremental paths (`moveChanged`, `moveGrouped`), the
code every edit, sort and scroll runs through. The larger and looser parts come first:
ExportService (27.7 KB), SheetService (17.3 KB), the editors and renderers with the date
picker (about 49 KB), ServerRows (11.9 KB) and the texts of each module (12.8 KB in
`core/locale.ts`).

The editors and renderers came next: the first **keyed registries** filled by modules
(`GridModule.contributes`: `editors`, `renderers`). `editorsModule` adds the calendar
and the rich editors; without it a `date` column edits with the browser's date input and
a rich editor throws the error naming the import. `renderersModule` adds the renderers
by name; without it a cell named one shows its plain value, with one console warning.
The core keeps the plain editors (text, number, select, checkbox, combo, textarea) and
the `sparkline` and `bar` renderers.

Then export: `ExportService` moved whole to `features/export` as `exportModule`
(`gridnova/modules/export`), with the column number format the clipboard shares in
`export/numFmt.ts`. The Excel, PDF and Word modules keep their writers and need it for the
sheet they write. Display grid: 132.8 KB gzip (from 143.7 KB).

Then the sheet: `SheetService` keeps merged cells, freeze panes and formula names (they are
drawn and the formulas module reads them); inserting and deleting columns and rows, with
the formulas that follow, here and in linked workbook sheets, is `sheetModule`
(`gridnova/modules/sheet`). `spreadsheet` mode needs it: without it the grid throws on
creation, as for the query bar. Display grid: 129.6 KB gzip.

Then the services that only an option turns on, each behind a stand-in in the core
(`absentService`: the core reads "off", anything else throws `missingModule`): the server
row model (`serverRowsModule`, `dataSource`), the pivot service with its drill-down dialog
(into `pivotModule`, which `gridnova/lite` does not register, so lite got smaller too), cell
flashing, aligned grids, responsive columns and lazy tree children. `modulesFor(options)`
lists the modules the options need; creating a grid or `setOptions` throws for a missing
one before changing anything. The formula bar moved into `sheetModule`. Display grid:
120.4 KB gzip.

Then the formula engine: the parser and the evaluator (`formula/formula.ts`, `lambda.ts`) are
`formulaEngineModule` (`gridnova/modules/formula-engine`). The core keeps `FormulaHost`
(`formula/host.ts`): a grid's functions, names and the flags the views read on every render
(`usesCells`, `serialDates`); working a formula out asks the runtime the module installed, as
the functions module fills the library. Formula columns, typed formulas, spreadsheet mode,
`names` and conditional rules with a formula need it: without it creating the grid,
`setColumns` and `setOptions` throw the error naming the import. `formulaModule` (the
functions) requires it. `gridnova/lite` registers it, so lite apps see no change (lite grew
0.5 KB gzip: the host and the module). The spill and cell-reading logic of `ColumnModel` stays
in the core for now. Display grid: 117.2 KB gzip.

The spreadsheet's items in the cell menu and the row number menu (insert and delete columns
and rows, merge, freeze panes, hide rows) moved to `features/sheet/sheetMenu.ts`; the cell
menu asks the sheet module's service for them. Spreadsheet mode already needs that module. The
rest of the cell menu (notes, formatting, row moves, fill series) stays in the core. Display
grid: 116.5 KB gzip.

**The texts of each module are not split.** Measured key by key, only about 3 KB minified
(about 1 KB gzip) of `core/locale.ts` is used by one module alone; the rest is read by the
core (menus, editing, announcements) or built from a name (`agg${…}`, `interval${…}`). Not
worth a second place to look up a text.

Left for later, being woven into the core: tooltip (editing shows its errors with it),
adaptive (master–detail reads it), presence and flash (cell decorations), aligned grids
(peers reach each other's service). Each needs an extension point of its own first.

Not built yet: the keyed registries, the chains (guards, value transforms, cell spans and
decorations, menu items, key bindings) and the state slices. Each comes with the first
module that needs it.

## Order of work

Each phase ships on its own: tests pass, sizes are recorded in `size-budget.json`, and the
`gridnova` entry behaves exactly as before.

| Phase | Work                                                                                                                                                                                                                                                                                                                   | Size of change |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| 0     | Contract v2, extension points, `src/features/` folders, lint rule, display-only size budget. Proof with one module (rowForm).                                                                                                                                                                                          | medium         |
| 1     | Leaf modules, 1 to 8 references each: rowForm, filterBuilder, find, noteEditor, columnWidthDialog, sidePanel, toolbar, import, presence, groupPanel, statusBar, liveViewport, flash, tooltip, adaptive, alignedGrids, editors and renderers (registry no longer filled by the core). About −25 to −30 KB gzip on lite. | small each     |
| 2     | Row pipeline as stages: sort, filter, grouping, treeData, pagination, pivot.                                                                                                                                                                                                                                           | large          |
| 3     | Spreadsheet: protection (guards), cellFormats and notes (decorations), spreadsheet (spans, frozen rows), formulas (value transform).                                                                                                                                                                                   | large          |
| 4     | Data sources: serverRows (row source capabilities), transactions.                                                                                                                                                                                                                                                      | large          |
| 5     | Editing, clipboard and selection; split ExportService into `shared/` and csv/print.                                                                                                                                                                                                                                    | large          |
| 6     | API by module with type augmentation, presets, `gridnova/core` entry, docs, major release.                                                                                                                                                                                                                             | medium         |

Phases 2 to 5 are the expensive ones. Phase 1 alone needs no change to the public API.

## Versions

gridnova has one maintainer, so anything built on it (modules, plugins, later products)
must keep working across releases without being touched.

- **A small public API.** Only what an entry point exports is public. `GridCore`, the
  services and the models stay out of the declarations (`stripInternal`, `@internal` on
  the members of public types that would expose them), so the split into modules changes
  no public type.
- **Additive only within a major.** Minor releases add options, methods and optional
  parameters. Renaming or removing goes through `@deprecated` first and happens in the next
  major, with the breaking changes of a year batched into one.
- **The module contract has its own number** (`contract: 1`). The core accepts any module
  of the contract it knows, whatever the grid's version; a contract change that breaks
  modules raises the number and the error names it.
- **The machine checks it.** `packages/core/api/*.api.md` records the public API of each
  entry point and CI fails when it changes without the reports being updated
  (CONTRIBUTING.md, "Public API"). A removed or changed line in a report needs a major
  changeset.

## Other products (charts, Gantt, scheduler, event calendar, kanban)

The charts live in `packages/charts` (`gridnova-charts`), the others in `packages/planner`
(`gridnova-planner`), released with the grid at the same version. They began as modules of the
core and moved out so that the core holds the grid only. Paths below are from
`packages/planner/src`.

- **`gridnova/internal`** (`packages/core/src/internal.ts`) is what they import beyond the
  public API: DOM helpers, value reading, the types of the module contract. It is an entry point so
  that the packages share one copy of the core, and it is not public: it has no API report and
  changes without notice. Add to it only what they use.
- **The core never imports them.** It knows the names `charts`, `timeline` and `scheduler` only, so
  that a grid without the module throws an error naming the package. A module gives the exports
  what its cells hold through `contributes.exportCells` (`export/drawnCells.ts` in the core reads
  it): text for CSV and Word, a bar for Excel, PDF and print.
- **What stayed in the core:** the option types (`TimelineOptions`, `SchedulerOptions`), since
  `ColumnDef` names them; `Grid.getSchedulerEvents`, `setSchedulerEvents` and
  `updateSchedulerEvent`; and the texts in `LocaleText`, since a translation is one object.
- **What stayed for the charts:** `Grid.openChart`, `openPivotChart` and `getChartData` with their
  types (`types/chart.ts`), the colour slots `--gn-chart-1` … `--gn-chart-8` (the themes set them),
  and the Excel charts, which are the Excel export's: it finds the cells behind an open chart in
  `chartSources` (`export/chartSource.ts`), which the charts fill.
- **The chart components of the framework packages** are an entry of their own
  (`gridnova-react/chart`, …), so that `gridnova-charts` is an optional peer dependency.
- **Neither `gridnova` nor `gridnova/lite` registers their modules**: the app passes them in
  `modules` or calls `registerModules` once. Each has its CSS in `style.css`.

### Gantt timeline

The first step is built: `timelineModule` (`timeline/`) is a column,
`renderer: 'timeline'`, that draws each row as a bar on a date axis filling the column, with
milestones, tree parents as summary bars, and bars dragged to change their dates (written
through the start and end columns, so undo, change tracking and the edit guards apply). It
brought the **header registry** (`contributes.headers`): a module draws the header of the
columns of its renderer, unless the column has a `headerRenderer`. Dependency arrows (finish to
start, start to start, finish to finish, start to finish, with a lag; from each row's
`dependsOn`) are drawn in one layer over the column's rows in view, by the module's service after
each paint. Links are drawn from a dot past a bar's end (by dragging, or two
clicks) and removed from an arrow's menu, written through the `dependsOn` column; loops are
refused. `autoSchedule` moves the tasks that wait later, in order (Kahn's algorithm over the
tasks after the change), by adding their moves to the same `beforeCellValueChange` write, so
they are one undo step. `criticalPath` is a backward pass over the same links. `'asap'` moves them earlier too. `workingDays` and `holidays` map dates onto working time (working days before each date), so the same link rules count working days. Alt+arrows move a focused bar (the `cellKeyDown`
event, through the same write as a drag). Exports draw the bars from
the module's `exportCells`.

Engines
that do not need the grid (`@gridnova/xlsx`, `@gridnova/formula`) can become packages
earlier, since they cost no upkeep against the grid's versions.

### Event calendar (`gridnova-planner/calendar`)

A product of its own on the core, not a grid module: `createCalendar(element, options)` draws
month, week, day and agenda views of events, with no grid, as `createChart` does for charts.
Its files live in `calendar/` (dates, layout, the calendar), which no other part
imports; it uses the core's `toDate`, `firstDayOfWeek` (the date picker's) and the locale texts.
It is not in
`GridModuleName` and has no service: there is no grid to register with. Its root is a
`.gn-root`, so it takes the grid's tokens, the dark theme and the presets; its classes are
`gn-ec-*` (`gn-cal-*` is the date picker's). Each change draws the view again, with focus,
scroll and an open popover put back by key: a month has at most 42 cells. Recurring events
(RRULE), time zones other than the browser's and resources (a column per person or room, which
is the scheduler) are not built.

### Resource scheduler

`schedulerModule` (`scheduler/`) is the many-events-per-row counterpart of the
timeline: a column, `renderer: 'scheduler'`, where each grid row is a resource and the events
whose `resourceField` is the row's id sit on its row, on a time axis filling the column, with a
two-tier scale in the header (hours under days when zoomed in).

- **Events model.** Events are the app's plain objects, in `scheduler.events` (an array, or a
  function returning one). The grid writes a change into the event object, in the form its
  fields were read, and adds or removes events in the array. It keeps no store of its own:
  exports read the same list. The service indexes each column's
  events by row, in lanes, again when the list's identity or the service's version changes
  (`setSchedulerEvents` bumps it after in-place changes).
- **Row heights.** It brought the **row height registry** (`contributes.rowHeights`): a module
  asks for a row height for the columns of its renderer, and `RowHeights` takes the largest of
  it and `getRowHeight`. Overlapping events stack in lanes and the row grows to fit.
- **Changes.** Drags, keys, the event menu and `updateSchedulerEvent` all go through one write
  (`scheduler/edit.ts`): `onEventChange` (or `onEventCreate`, `onEventRemove`) may
  refuse, then one `'sheet'` history entry with undo and redo closures.
- **Shared helpers.** `days.ts` and `schedule.ts` hold what the timeline and the scheduler both
  use (the dates of a row, the events of a row, their spans and text); `scheduler/exportCells.ts`
  writes each row's events as text for CSV, Excel, Word, PDF and print.

Not built: recurring events, links between events, the boxes in PDF and Excel, a right-to-left
axis, and virtual rendering along the time axis.

### Kanban

`createKanban(element, options)` (`kanban/`, entry `gridnova-planner/kanban`) is a product without a grid, as `createChart`
is: it registers no `GridModule`, since there is no grid for a module to extend, and it uses only
the core's locale texts, DOM helpers and theme tokens. Its model (`board.ts`: lanes and
swimlanes from the options or the rows, where a moved row goes) has no DOM; `Kanban.ts` draws
the board, moves cards by pointer (a long press on touch) and from the keyboard (Space picks a
card up, the arrows move it, Space drops it), reads every move out, and writes the lane,
swimlane and order back into the rows, so a grid can show the same rows. Not built: moving
several cards at once, reordering lanes by dragging, virtual scrolling of long lanes.

## Open decisions

1. **What `gridnova/lite` means.** It holds most features today; under this plan the display
   table is `gridnova/core`. Proposed: keep `gridnova/lite` as core + `standardModules`
   through 1.x, mark it deprecated, and remove it in 2.0.
2. **API typing.** Proposed: module augmentation, so that `grid.exportExcel` does not type-check
   without the excel module. The alternative keeps every method on `Grid` as a one-line stub
   (about 10 KB minified) and shows them all in the editor whether or not they work.
3. **Size of the pieces.** Proposed: one module per editor family and one for all renderers,
   not one per editor. They are registry entries, so splitting them further later is cheap.
4. **Keyboard navigation and accessibility in the core.** Proposed: yes. A table that cannot
   be read with a screen reader is not a complete display table.
