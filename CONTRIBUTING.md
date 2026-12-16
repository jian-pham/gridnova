# Contributing

Thanks for helping. This is a pnpm monorepo:

```
packages/core     gridnova (vanilla TS core, CSS theme)
packages/react    gridnova-react
packages/vue      gridnova-vue
packages/angular  gridnova-angular (built with ng-packagr)
packages/svelte   gridnova-svelte (built with svelte-package)
packages/element  gridnova-element (custom element)
apps/playground   Vite demo that runs the core from source
apps/storybook    Storybook with a story for every documented feature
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
```

Run the bench before and after changes to sorting, filtering, grouping or editing, and mention the numbers in the pull request.

## Storybook

`apps/storybook` (package `gridnova-storybook`) uses `@storybook/html-vite`: the stories call
`createGrid` from the core sources (aliased like the playground), so edits to `packages/core`
show up without a build.

```bash
pnpm storybook         # dev server on http://localhost:6006
pnpm build-storybook   # static site in apps/storybook/storybook-static
pnpm --filter gridnova-storybook test   # smoke test: every story renders a grid in jsdom
```

The smoke test is part of `pnpm test`, and CI builds the static site. The **Grid theme** menu in
Storybook's toolbar puts every story in the dark, striped or borderless theme.

To add a story, open the file of its sidebar group in `apps/storybook/src/stories` (or add
`<area>.stories.ts` with a `title`) and export a story whose `render` builds the grid through
`mount` from `src/support.ts`:

```ts
export const MyFeature: StoryObj<{ pageSize: number }> = {
  args: { pageSize: 50 }, // shown in Controls
  parameters: describe('What it shows and what to try.'),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid({
        columns,
        rowData: makeOrders(500),
        pagination: true,
        pageSize: args.pageSize,
      });
      s.button(bar, 'Next page', () => grid.setPage(grid.getPage() + 1));
    }),
};
```

`s.grid` creates the grid in a box and destroys it when the story unmounts or its args change;
register other cleanups (timers, channels, listeners) with `s.onCleanup` or `s.every`. Keep
stories self-contained: data from `src/support.ts`, no imports from the playground. A new
feature in `docs/API.md` should get a story.

## Browser tests

jsdom does no layout: a grid of height 0, a merged cell that is never drawn or a pinned column
that scrolls away passes every unit test. `apps/e2e` (package `gridnova-e2e`) drives the
Storybook stories in a real Chromium with [Playwright](https://playwright.dev):

- `tests/stories.spec.ts`: every story in `storybook-static/index.json` renders a grid larger
  than 200 × 50 px with cells, and logs no page error or `console.error`.
- `tests/interaction.spec.ts`: the core flows with the mouse and keyboard: scroll virtualization,
  fitColumns and viewport resizing, column resize, sort, filter row and popup, cell editing and
  validation, range select with copy and paste, fill handle, row drag, pinned columns, merged
  cells, tooltips, right to left and arrow keys.

Tests assert geometry and the DOM (boxes, classes, text), never screenshots, so they do not
depend on the fonts of the machine. Scrollbars are shown, as on a desktop.

```bash
pnpm --filter gridnova-e2e exec playwright install chromium   # once (add --with-deps on Linux)
pnpm e2e                                    # builds Storybook, then runs the tests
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
as `openStory(page, id, { arg: value })`.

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
- `core/`: `GridCore` (owns state and wires the modules), resolved options, the `Registry` (editors, renderers, aggregates, presets, hooks), plugins and locale text.
- `services/`: behavior without DOM: data, editing and validation, selection, columns, view (sort/filter/group), clipboard, export, save.
- `ui/`: DOM rendering only: `Frame` (layout, panes, overlay), `HeaderView`, `BodyView`, `CellView`, `FooterView`, `RowForm`, `Renderer` (batches repaints) and the `elements.ts` helpers.
- `interaction/`: mouse, header, keyboard and clipboard handlers that turn DOM events into service calls.
- `editing/`: built-in cell editors and the in-cell editing session.
- `model/`: pure data structures: `ColumnModel`, `RowModel` (change tracking and the filter → sort → group → flatten pipeline), `History`, `Selection`, filters and aggregates.
- `export/`: CSV/TSV, a minimal zip writer and the .xlsx writer.
- `types/`: public types, one file per area.
- `utils/`: small shared helpers (emitter, value comparison, listener bookkeeping).
- `styles/gridnova.css`: the theme, built on CSS custom properties.
