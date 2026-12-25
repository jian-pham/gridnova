# Contributing

Thanks for helping. This is a pnpm monorepo:

```
packages/core     gridnova (vanilla TS core, CSS theme)
packages/react    gridnova-react
packages/vue      gridnova-vue
packages/angular  gridnova-angular (built with ng-packagr)
packages/svelte   gridnova-svelte (built with svelte-package)
packages/element  gridnova-element (custom element)
packages/charts   gridnova-charts (range charts, pivot charts, createChart)
packages/planner  gridnova-planner (Gantt timeline, scheduler, event calendar, Kanban)
apps/playground   Vite demo that runs the core from source
apps/storybook    Storybook: the user guide, a page with demos for every feature, by module
apps/e2e          Playwright browser tests run against the Storybook build
docs/             API reference
```

## Setup

Node 22.22+ (24 recommended) and pnpm. The Angular package's build (ng-packagr) needs it.

```bash
pnpm install
pnpm dev        # playground
pnpm storybook  # Storybook on http://localhost:6006 (see below)
pnpm test
pnpm lint
pnpm typecheck
pnpm build
pnpm e2e       # browser tests (see below; not part of pnpm test)
pnpm --filter gridnova bench   # timings on 100k rows (ROWS=500000 to change)
pnpm --filter gridnova check:libreoffice   # exported .xlsx files opened in LibreOffice (see below)
```

Run the bench before and after changes to sorting, filtering, grouping or editing, and mention the numbers in the pull request.

### Bundle size

`pnpm test` ends with `pnpm --filter gridnova size` (`packages/core/scripts/check-size.mjs`): it bundles a minimal app per entry point (`gridnova`, `gridnova/lite`, `gridnova/lite` with each module, a translation) with esbuild and fails when one is over its budget in `packages/core/size-budget.json`. A change that makes the grid larger on purpose raises the budget in the same commit and says why; `node scripts/check-size.mjs --write` sets every budget to the size now plus 5 %.

### Public API

What users can import is recorded in `packages/core/api/*.api.md` (also in `packages/charts` and `packages/planner`), one report per entry point, written by [API Extractor](https://api-extractor.com/) from the built declarations. CI runs `pnpm api:check` after `pnpm build` and fails when a report no longer matches. After a deliberate change, run `pnpm build && pnpm api:update` and commit the reports with the change, so the diff shows what changed for users.

- Adding is a minor change. Removing, renaming or changing the type of anything in a report breaks apps: deprecate it (`@deprecated`, pointing at what replaces it) and remove it in the next major version.
- Code that only the grid uses is kept out of the reports: classes and functions that no entry point exports stay out by themselves; a member of a public type that exposes the grid's insides (`GridCore`, the services, the models) gets `/** @internal */`, and `stripInternal` drops it from the declarations. Mark members, not whole internal classes: the build fails when one file's declarations refer to a type another file stripped.

### Feature modules

Heavy features (file writers and readers, charts, pivot, formula functions, AI hooks, rich clipboard) stay out of `gridnova/lite`: the core reaches them only through `GridCore.need(name)` (`core/modules.ts`), and only `src/modules/*.ts` imports their code. Features with a service of their own (the row form, the bars and panels around the grid, find, import, …) live in `src/features/<name>/`: their module's `create` makes the service, the core reaches it with `GridCore.feature(name)` and knows its type through `FeatureServices`, which the feature fills in with `declare module`. `test/boundaries.test.ts` fails when the core imports a feature or a module entry, or a feature imports another feature. The plan for the rest of the grid is in [docs/MODULES.md](docs/MODULES.md).

A new export goes in `src/index.ts` and, unless it is heavy, in `src/display.ts` too (the exports of `gridnova/lite`; heavy ones in their module's entry point); `test/lite.test.ts` fails until it is in one of them.

### Excel files in LibreOffice

`check:libreoffice` (`packages/core/test/libreoffice/xlsx-libreoffice.check.ts`) writes a file for every
part of the Excel export (one formula per exported function, names and other sheets, spills,
`SUBTOTAL`, header groups and merges, panes, dropdowns, conditional formats as rules, native
charts, pictures, notes) and converts each with LibreOffice, headless: to `.xlsx`, which must
keep the charts, names, merges, panes, dropdowns, rules, formulas, pictures and notes and read
back with `readXlsxSheet`; and, with the cached results taken out of the file, to `.csv`, whose
values LibreOffice had to work out itself and must be the grid's. It needs no install: unpack
LibreOffice anywhere (on Windows `msiexec /a LibreOffice.msi /qn TARGETDIR=C:\lo` extracts it) and
point `SOFFICE` at `program/soffice.com` (`soffice` elsewhere); without `soffice` the check is
skipped. The files stay in `SOFFICE_OUT` (default: `gridnova-libreoffice-check` in the temp
folder). Run it after changing `export/xlsx.ts`, `excelFormula.ts` or `xlsxChart.ts`.
LibreOffice is not Excel: it proves the files are well-formed and computed alike, not that
Excel shows them the same.

### Angular tests: JIT and AOT

The Angular adapter's tests (`packages/angular/test`) compile their components at run time
(JIT, `test/setup.ts` loads `@angular/compiler`). Signal inputs (`input()`) are inputs only
after the compiler's transform, which JIT does not run, so a component that uses them goes in
`test/aot/`: the tests' global setup (`test/aot/compile.ts`) compiles that folder with `ngc`
(full AOT, as an app's build) into `test/aot/dist`, and a test imports the compiled file
(`test/signals.test.ts` shows how: the path is built at run time, the type comes from the
source). It adds about ten seconds to the package's test run.

## Storybook

`apps/storybook` (package `gridnova-storybook`) uses `@storybook/html-vite`: the stories call
`createGrid` from the core sources (aliased like the playground), so edits to `packages/core`
show up without a build.

```bash
pnpm storybook         # dev server on http://localhost:6006
pnpm build-storybook   # static site in apps/storybook/storybook-static
pnpm --filter gridnova-storybook test   # smoke test: every story renders a grid in jsdom
```

The smoke test is part of `pnpm test`, and CI builds the static site.

The Storybook is the user guide, organised by module like the docs of other grids: one sidebar
section per product (Introduction, Data Grid, Pivot, Charts, Spreadsheet, and Gantt, Scheduler,
Kanban, Event as they come), one page per feature. A feature page is two files side by side:

```text
src/grid/<area>/<feature>.stories.ts   small stories, one idea each (title 'Data Grid/<Area>/<Feature>')
src/grid/<area>/<feature>.mdx          the guide: what it does, the module table, demos, reference
```

Other products have a top-level folder (`src/pivot`, `src/charts`, `src/spreadsheet`, `src/gantt`).
`src/grid/columns/sizing.*` is the template. A page has, in this order:

1. an intro and the module table (module, entry, in `gridnova`, in `gridnova/lite`);
2. **Try it**: a `TryIt` story whose Controls are the page's main options
   (`<Canvas of={Stories.TryIt} />` and `<Controls of={Stories.TryIt} />`);
3. sections with `<Canvas of={Stories.X} />`, one idea each;
4. **State**: what `getState()` keeps for the feature (`<ApiState pick={[...]} />`), or a
   sentence saying it keeps nothing;
5. **Reference**: `<ApiTable of="GridOptions" pick={[...]} />`, `<ApiTable of="ColumnDef" …>`,
   `<ApiMethods>`, `<ApiEvents>` (from `src/docs/blocks.tsx`);
6. **Related**: links to other guides and the API Reference.

The reference tables and the controls (`controlsFor` in `src/docs/controls.ts`) are drawn from
the JSDoc in `packages/core/src`, `packages/charts/src` and `packages/planner/src`, read at build time by `api/extract.ts`: never write an
option's type, default or description in a page. Document it in the source instead: a comment
above every public member, `@defaultValue x` for its default, and `// ---- name` lines to split
a long interface into sections. `test/api-docs.test.ts` fails when a block names a member that
does not exist or a main type has a member without a comment. The **API Reference** section
(`src/api-reference`) lists every option, method, event and type, with a filter box.

A product that is not built has an `overview.mdx` that says so and no demo. Link pages with
`[text](?path=/docs/<id>--docs)`; the id is the title in lower case with every run of other
characters turned into `-`.

`src/showcase` keeps the large demos from before the guide (Playground, Editing, Spreadsheet…).
Their `meta.id` keeps their story ids, which `apps/e2e` opens. The Storybook toolbar has **Grid
theme**, **Language** and **Direction**: they apply to every grid of every story. "Show code" prints
the `createGrid` call with the options the grids got (`gridSource` in `src/support.ts`).

Build every story's grid through `mount` from `src/support.ts`:

```ts
export const FromCode: StoryObj = {
  name: 'From code',
  // what it shows and what to try, then other args the smoke test also renders the story with
  parameters: params('What it shows and what to try.'),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid({ columns: orderColumns, rowData: makeOrders(500), pagination: true });
      s.button(bar, 'Next page', () => grid.setPage(grid.getPage() + 1));
    }),
};
```

`s.grid` creates the grid in a box and destroys it when the story unmounts or its args change;
options left `undefined` are dropped, so the grid's defaults apply. Register other cleanups
(timers, channels, listeners) with `s.onCleanup` or `s.every`, and explain a mode with `s.note`.
The smoke test renders every story with its default args, with each of its `variants`, and
right to left and dark. Keep stories self-contained: data from `src/support.ts` and
helpers from `src/demos`, no imports from the playground. A new feature gets a
page, or a section in the page of its area.

## Browser tests

jsdom does no layout: a grid of height 0, a merged cell that is never drawn or a pinned column
that scrolls away passes every unit test. `apps/e2e` (package `gridnova-e2e`) drives the
Storybook stories in real browsers with [Playwright](https://playwright.dev): Chromium, Firefox
and WebKit (Safari's engine) run every test, and a phone (Pixel 7 in Chromium) the touch tests:

- `tests/stories.spec.ts`: every story in `storybook-static/index.json` renders a grid larger
  than 200 × 50 px with cells, and logs no page error or `console.error`.
- `tests/interaction.spec.ts`: the core flows with the mouse and keyboard: scroll virtualization,
  fitColumns and viewport resizing, column resize, sort, filter row and popup, cell editing and
  validation, range select with copy and paste, fill handle, row drag, pinned columns, merged
  cells, tooltips, right to left and arrow keys.
- `tests/touch.spec.ts` (the `touch` project only): tap to focus, double tap to edit, tap a
  header to sort, swipe to scroll, long press and drag to select a range, long press for the
  menu. The fingers come from the DevTools protocol (real touch and pointer events, native
  scrolling), so this runs in Chromium only.
- `tests/csp.spec.ts`: the page in `apps/e2e/csp`, served with a Content Security Policy that
  has no `'unsafe-inline'`, loads the core build (`packages/core/dist`, so `pnpm e2e` builds the
  core too) and drives the grid through its features; any refused style or script fails it.

Tests assert geometry and the DOM (boxes, classes, text), never screenshots, so they do not
depend on the fonts of the machine. Scrollbars are shown, as on a desktop.

```bash
pnpm --filter gridnova-e2e exec playwright install chromium firefox webkit   # once (--with-deps on Linux)
E2E_BROWSERS=chromium pnpm --filter gridnova-e2e e2e   # one browser (or a comma list)
pnpm e2e                                    # builds Storybook and the core, then runs the tests
pnpm --filter gridnova-e2e e2e              # runs again against the existing build
pnpm --filter gridnova-e2e e2e --ui         # Playwright's UI, to watch a test step by step
```

The tests open `iframe.html?id=<story id>` on a small static server
(`apps/e2e/serve.mjs`, port 6107, or `E2E_PORT`) that Playwright starts itself, so it does not
clash with Storybook (6006) or the playground (5173). They are not part of `pnpm test`; CI
runs them in their own job and keeps the report and traces of a failed run. A failing test
leaves a trace in `apps/e2e/test-results`: `pnpm --filter gridnova-e2e exec playwright
show-trace <file>`. When a story changes, rebuild before rerunning (`pnpm e2e` does).

A new story is covered by the render test at once; add an interaction test in
`tests/interaction.spec.ts` when the story is about mouse or keyboard behaviour. Pass story args
as `openStory(page, id, { arg: value })` and toolbar globals as a fourth argument
(`{ gridDir: 'rtl' }`).

## Pull requests

1. Add or update tests in `packages/core/test` for behavior changes.
2. Run `pnpm changeset` and describe the change (patch, minor or major). The release workflow uses it to bump versions and write the changelog.
3. Keep the core free of runtime dependencies.

## Releases and the docs site

Publishing stays with the owner; these checks make sure a release would ship what it should.

- `pnpm check:packs` (after `pnpm build`) packs every published package with `pnpm pack`, as
  `pnpm publish` does, and fails when the tarball misses a file its `package.json` points at
  (`main`, `module`, `types`, every `exports` target, `unpkg`), type declarations, the
  CSS (`gridnova`), the script-tag builds, `README.md` or `LICENSE`; when `repository`,
  `homepage`, `bugs`, `keywords`, `license` or the `exports` map are missing; or when a
  `workspace:` version is left in. `--publish-dry-run` then runs `npm publish --dry-run` on
  each tarball. CI runs both; the release workflow runs the check before `changeset publish`.
- `pnpm site` builds the docs site into `site/`: the API reference (TypeDoc, `typedoc.json`,
  with `docs/API.md` as its front page and the roadmap and this file as documents), the
  Storybook and the plain-HTML example of `gridnova-element`, under a landing page. CI builds
  the API reference to catch broken TypeDoc input.
- The **Docs site** workflow (`.github/workflows/pages.yml`) publishes `site/` to GitHub
  Pages. It only runs when started by hand (Actions → Docs site → Run workflow), and Pages must
  be set to "GitHub Actions" in the repository settings first.
- `pnpm format:check` runs `prettier --check .`, also in CI. Text files are checked out with
  LF everywhere (`.gitattributes`), so it gives the same answer on Windows.

## Code layout (core)

`packages/core/src` is split into layers. Higher layers call lower ones, never the reverse.

- `api/`: the public `Grid` class and `createGrid`. A thin facade where every method calls into the modules below. Add new public methods here.
- `core/`: `GridCore` (owns state and wires the modules), resolved options, the `Registry` (editors, renderers, aggregates, presets, hooks), plugins, feature modules (`modules.ts`) and locale text.
- `modules/`: the feature modules of `gridnova/lite` (`gridnova/modules/<name>`), the only files that import the heavy code.
- `services/`: behavior without DOM: data, editing and validation, selection, columns, view (sort/filter/group), clipboard, export, save.
- `ui/`: DOM rendering only: `Frame` (layout, panes, overlay), `HeaderView`, `BodyView`, `CellView`, `FooterView`, `RowForm`, `Renderer` (batches repaints) and the `elements.ts` helpers.
- `interaction/`: mouse, header, keyboard and clipboard handlers that turn DOM events into service calls.
- `editing/`: built-in cell editors and the in-cell editing session.
- `model/`: pure data structures: `ColumnModel`, `RowModel` (change tracking and the filter → sort → group → flatten pipeline), `History`, `Selection`, filters and aggregates.
- `export/`: CSV/TSV, a minimal zip writer and the .xlsx writer.
- `types/`: public types, one file per area.
- `utils/`: small shared helpers (emitter, value comparison, listener bookkeeping).
- `styles/gridnova.css`: the theme, built on CSS custom properties.
