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
docs/             API reference
```

## Setup

Node 22.22+ (24 recommended) and pnpm. The Angular package's build (ng-packagr) needs it.

```bash
pnpm install
pnpm dev        # playground
pnpm test
pnpm lint
pnpm typecheck
pnpm build
pnpm --filter gridnova bench   # timings on 100k rows (ROWS=500000 to change)
```

Run the bench before and after changes to sorting, filtering, grouping or editing, and mention the numbers in the pull request.

## Pull requests

1. Add or update tests in `packages/core/test` for behavior changes.
2. Run `pnpm changeset` and describe the change (patch, minor or major). The release workflow uses it to bump versions and write the changelog.
3. Keep the core free of runtime dependencies.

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
