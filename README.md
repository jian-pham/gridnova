# gridnova

A fast, free (MIT) data grid for the web. It doesn't depend on any framework, and ships thin wrappers for React, Vue, Angular and Svelte, plus a custom element for everything else.

It handles large, editable business sheets: virtual scrolling over 100k+ rows, Excel-style keyboard and clipboard, inline editing with change tracking (I/U/D), validation, undo/redo, grouping, tree data, totals and Excel export.

| Package                                |                                                                     |
| -------------------------------------- | ------------------------------------------------------------------- |
| [`gridnova`](packages/core)            | Core grid, vanilla TypeScript, no dependencies                      |
| [`gridnova-react`](packages/react)     | React component                                                     |
| [`gridnova-vue`](packages/vue)         | Vue 3 component                                                     |
| [`gridnova-angular`](packages/angular) | Angular component                                                   |
| [`gridnova-svelte`](packages/svelte)   | Svelte 5 component                                                  |
| [`gridnova-element`](packages/element) | `<gridnova-grid>` custom element                                    |
| [`gridnova-charts`](packages/charts)   | Charts of a range, of a pivot, or without a grid                    |
| [`gridnova-planner`](packages/planner) | Gantt timeline, resource scheduler, event calendar and Kanban board |

## Install

```bash
npm install gridnova
```

```ts
import { createGrid } from 'gridnova';
import 'gridnova/style.css';

const grid = createGrid(document.getElementById('grid')!, {
  columns: [
    { field: 'name', header: 'Name', required: true },
    { field: 'qty', header: 'Qty', type: 'number', aggregate: 'sum' },
    { field: 'date', header: 'Date', type: 'date' },
    { field: 'status', header: 'Status', type: 'select', options: ['New', 'Paid', 'Shipped'] },
  ],
  rowData: rows,
  getRowId: (r) => r.id,
  editable: true,
  rowNumbers: true,
  statusColumn: true,
  filterRow: true,
});

// later, when saving
if (!grid.validate().length) {
  await api.save(grid.getSaveData()); // [{ ...row, _status: 'I' | 'U' | 'D' }]
  grid.commitChanges();
}
```

The container needs a height. Without a bundler you can load it from a CDN: `https://unpkg.com/gridnova` exposes `window.GridNova.createGrid`, and `https://unpkg.com/gridnova-element` is the `<gridnova-grid>` element with the CSS in one script tag (see [gridnova-element](packages/element/README.md)).

### React

```tsx
import { GridNova, type GridApi } from 'gridnova-react';
import 'gridnova/style.css';

const ref = useRef<GridApi<Order>>(null);
<GridNova<Order>
  ref={ref}
  columns={columns} // keep stable (useMemo)
  rowData={rows}
  editable
  onCellValueChanged={(e) => console.log(e)}
/>;
```

### Vue

```vue
<script setup lang="ts">
import { GridNova } from 'gridnova-vue';
import 'gridnova/style.css';
</script>

<template>
  <GridNova
    :columns="columns"
    :row-data="rows"
    :options="{ editable: true }"
    @cell-value-changed="onChange"
  />
</template>
```

## Features

- **Rendering:** row and column virtualization, pinned left and right columns, header groups on several levels, sticky header and footer.
- **Columns:** resize, drag to reorder, show/hide, pin, `flex` widths, auto-size, custom renderers, formatters and cell classes.
- **Data:** multi-column sort (Shift+click), a filter row (`>10`, `1..5`, `>10 & <50`, `<0 | >100`, `^start`, `=exact`, `!not`), an Excel-style filter popup (conditions plus a searchable value list), a quick filter, an Excel-style fill handle (copy or continue a series), typed values (text, number, date, boolean, select).
- **Tooltips:** cell and header tooltips (cut-off text, fixed text or a function), validation messages on hover and keyboard focus.
- **Server-side data:** a `dataSource` loads rows in blocks as they scroll into view, with sort, filters, quick filter and grouping done on the server; editing and save still work. `gridnova/adapters` makes the data source and the save handler for OData v4, REST and GraphQL servers.
- **Pages:** optional pagination with a page bar (rows per page, first / previous / next / last, go to page).
- **State:** save and restore column layout, sort, filters, grouping and open rows as JSON (`getState` / `setState`), or keep it in `localStorage` with `persistState`.
- **Selection:** focused cell, range selection with mouse or keyboard, row selection with a checkbox column, and whole rows via the row-number column.
- **Keyboard:** arrows, Tab, Enter, F2, Esc, Home/End, Ctrl+arrows, PageUp/Down, Ctrl+A, Delete, and type-to-edit.
- **Editing:** built-in editors (text, number, date, select, checkbox) plus custom ones, `required` and `validator` checks, and undo/redo (Ctrl+Z, Ctrl+Y).
- **Change tracking:** rows are marked added, changed or deleted, and changed cells are flagged. `getChanges()`, `getSaveData()`, `commitChanges()` and `revertChanges()` cover the save cycle.
- **Forms and saving:** a built-in add/edit row form (`openRowForm`), row-level validation, `save()` that sends I/U/D rows to your API and applies server ids or errors, and delete with confirmation.
- **Extensible:** plugins, named editors, renderers, aggregates and column presets, cell and header hooks, 50+ events (with cancelable `before…` events to block or change edits, pastes, sorts, deletes and saves), and translatable UI text (`localeText`).
- **Custom content:** cell and header renderers return text, DOM nodes, HTML, or React / Vue components; merged cells; icons from any icon set (SVG, icon fonts, React or Vue icon components).
- **Menus:** a header menu (sort, pin, autosize, group, hide, show/hide columns) you can extend, and `openMenu` for your own menus.
- **Clipboard:** copy, cut and paste to and from Excel or Google Sheets (TSV). A single pasted value fills the selected range.
- **Hierarchy:** group by one or more columns, with group aggregates and expand/collapse. Tree data can come from nested `children` or from a `parentId` field.
- **Totals:** a footer with `sum`, `avg`, `min`, `max`, `count` or your own function.
- **Export:** CSV (UTF-8 with BOM) and native `.xlsx`, keeping header groups, number and date formats, group outlines and totals. The `.xlsx` writer has no dependencies.
- **Rows:** drag rows to reorder them, also into another parent in tree data; rows of different heights (`getRowHeight`, `setRowHeight`, or `autoHeight` columns that grow to fit wrapped text).
- **Master–detail:** open a row to show a panel under it with any content, such as another grid.
- **Find and replace:** Ctrl+F highlights matching cells and steps through them; Ctrl+H replaces one or all.
- **Import and print:** read CSV, TSV or `.xlsx` files into the grid as tracked changes; print every page with the header repeated on each printed page.
- **Status bar:** row count, and count, sum and average of the selected cells.
- **More layout:** rows pinned to the top or bottom, cells that span several columns, and editors for long option lists (type to filter) and multi-line text.
- **Formulas:** computed columns such as `qty * price`, and cells where users type `=qty*price`. A safe parser (no `eval`), common functions, and your own with `registerFunction`.
- **Charts in cells:** sparklines (line, area, bars, win/loss) and data bars, built in SVG with no chart library.
- **Pivot:** turn rows around (rows × columns × values) with exact subtotals and totals, from the API or a Pivot tab in the side panel; or compute a pivot to show in another grid. It also works with a server `dataSource`.
- **Conditional formats and range charts:** style cells by rules (conditions, formulas, color scales); chart selected cells as bars, lines or a pie.
- **Right to left:** `rtl: true` for Arabic, Hebrew and Persian.
- **More for trees, groups and live data:** parent rows that total the rows below them, a bar to group rows by dragging headers onto it, and cells that flash green or red when their value changes.
- **Side panel and drag between grids:** tabs for a Columns panel (show, hide, find, reorder, group by) and a Filters panel; drag rows from one grid into another, or onto any element.
- **Touch and accessibility:** tap, long-press and drag gestures on phones and tablets; ARIA grid roles, row and column positions and the focused cell for screen readers.
- **Theming:** CSS custom properties, with dark, striped and borderless variants built in.

See [docs/API.md](docs/API.md) for every option, method and event.

## Development

```bash
pnpm install
pnpm dev          # playground (Vite)
pnpm storybook    # a story for every feature, on http://localhost:6006
pnpm test         # unit tests (vitest + jsdom)
pnpm build        # build all packages
pnpm lint
pnpm format:check # prettier
pnpm check:packs  # what each package would publish (after pnpm build)
pnpm site         # docs site in site/: API reference, Storybook, examples
```

Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.

## License

MIT
