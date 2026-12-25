# gridnova-element

`<gridnova-grid>`, a custom element for [gridnova](https://www.npmjs.com/package/gridnova), a free data grid with virtual scrolling, editing with change tracking, grouping, tree data and Excel export. Use it on a plain page or in any framework that renders HTML (Lit, Solid, Astro, htmx, server templates, …).

```bash
npm install gridnova gridnova-element
```

```html
<gridnova-grid id="orders" theme="gn-theme-striped" row-numbers editable style="height: 500px">
</gridnova-grid>
<button id="save">Save</button>

<script type="module">
  import 'gridnova-element/define'; // registers <gridnova-grid>
  import 'gridnova/style.css'; // with a bundler; else a <link> to the CSS file

  const grid = document.getElementById('orders');
  grid.columns = [
    { field: 'code', header: 'Order', pinned: 'left' },
    { field: 'qty', header: 'Qty', type: 'number', aggregate: 'sum' },
  ];
  grid.rowData = [{ id: 1, code: 'SO-1', qty: 3 }];
  grid.options = { getRowId: (r) => r.id, onSave: (payload) => postOrders(payload.rows) };

  grid.addEventListener('gn-cell-value-changed', (e) => console.log(e.detail.newValue));
  grid.addEventListener('gn-before-rows-delete', (e) => {
    if (!confirm('Delete?')) e.preventDefault(); // cancels the delete
  });

  document.querySelector('#save').onclick = () => grid.api.save();
</script>
```

## From a script tag (no bundler)

`dist/gridnova-element.global.js` holds gridnova, its charts, the elements and their CSS in one file. Loading it registers `<gridnova-grid>` and adds the CSS to the page (a `<style data-gridnova>` first in `<head>`, so the page's own rules win). The core API is on `window.GridNova` as well (`GridNova.createGrid`, `GridNova.GridNovaElement`, `GridNova.define`), so do not load `gridnova.global.js` next to it.

```html
<script src="https://cdn.jsdelivr.net/npm/gridnova-element/dist/gridnova-element.global.js"></script>
<!-- or: <script src="https://unpkg.com/gridnova-element"></script> -->

<gridnova-grid id="orders" row-numbers editable style="height: 400px"></gridnova-grid>
<script>
  const grid = document.getElementById('orders');
  grid.columns = [
    { field: 'code', header: 'Order' },
    { field: 'qty', type: 'number' },
  ];
  grid.rowData = [{ id: 1, code: 'SO-1', qty: 3 }];
</script>
```

To style the grid from your own copy of `gridnova.css`, give its `<link>` a `data-gridnova` attribute: the script then adds no CSS. A working page is in [`examples/cdn.html`](examples/cdn.html) (open it after `pnpm --filter gridnova-element build`). Bundlers keep using the ES module entries above; the global file is also exported as `gridnova-element/global`.

## Properties

| Property  | What                                                                                     |
| --------- | ---------------------------------------------------------------------------------------- |
| `columns` | Column definitions. A new array replaces them (`setColumns`).                            |
| `rowData` | Rows. A new array replaces them (`setRowData`).                                          |
| `options` | Every other grid option. Assign a new object to change options; only changed keys apply. |
| `api`     | The grid API (`save`, `getChanges`, `setSortModel`, …), or `null` while not in the page. |

Properties can be set before or after the element is in the page, and before the element is defined. `plugins` only applies when the grid is created. Renderers return text, DOM nodes, `{ html }` or `{ mount(el) { …; return cleanup } }` to put your own widgets in cells.

## Attributes

Simple options can also be attributes. An attribute wins over the same key in `options`.

`theme`, `locale`, `row-height`, `header-height`, `page-size`, `tooltip-delay`, `row-selection`, `new-row-position`, `validation-mode`, `density`, and the flags `editable`, `pagination`, `row-numbers`, `status-column`, `checkbox-column`, `filter-row`, `group-panel`, `side-panel`, `status-bar`, `toolbar`, `flash-changes`, `rtl` (present means true; `="false"` means false).

## Events

Every grid event is dispatched on the element as a `CustomEvent` named `gn-` plus the event name in kebab case: `cellValueChanged` → `gn-cell-value-changed`, `saveEnd` → `gn-save-end`. The grid's payload is `event.detail`. Events bubble and cross shadow roots. For cancelable grid events (`beforeSort`, `beforeRowsDelete`, …) `event.preventDefault()` cancels the operation.

The `gn-` prefix keeps grid events apart from native DOM events of the same name (`copy`, `paste`, `scroll`) that bubble up from the cells, and the lowercase names work in HTML-based templates (`@gn-save-end` in Vue, `(gn-save-end)` in Angular).

## Charts without a grid

With a bundler, `gridnova-element/chart` and `gridnova-element/define-chart` need the package `gridnova-charts`, installed at the version of `gridnova`, with its style sheet (`import 'gridnova-charts/style.css'`, after `gridnova/style.css`). The script build holds it already.

`<gridnova-chart>` draws one of the grid's charts from rows of your own (`createChart` of `gridnova-charts`): any of its kinds, themes and texts, hover tips and a legend that hides series. `gridnova-element/define-chart` and the script build register it; `defineChart('my-chart')` registers it under another tag.

```html
<gridnova-chart id="sales" type="combo" chart-title="Sales by month" height="300"></gridnova-chart>
<script>
  const chart = document.getElementById('sales');
  chart.data = [
    { month: 'Jan', sales: 120, cost: 80 },
    { month: 'Feb', sales: 150, cost: 95 },
  ];
  chart.options = {
    category: 'month',
    series: [
      { field: 'sales', name: 'Sales' },
      { field: 'cost', name: 'Cost', type: 'line' },
    ],
  };
  chart.addEventListener('gn-mark-click', (e) => console.log(e.detail.point));
</script>
```

- Properties: `data` (the rows; a new array draws again), `options` (every other option of `createChart`; assign a new object), and `chart`, the handle (`setFormat`, `toSvg`, `toPng`, `download`, …), or `null` while not in the page.
- Attributes, winning over the same key in `options`: `type`, `chart-title` (not `title`, which would give the whole element the browser's tooltip), `theme`, `locale`, `height` (a number is pixels), and the flags `tools`, `legend-toggle`, `animate`.
- `type` is also a property, reflected to the attribute. When the user picks another type with the head's buttons (`options.types`) the attribute follows, `gn-type-change` is dispatched with `{ type }` as `detail` and `options.onTypeChange` is called.
- `gn-mark-click` is dispatched for a press on a mark (or Enter / Space on the focused one), with `{ point, event }` as `detail`; `options.onMarkClick` is called as well.
- The chart is drawn in the element itself, in the light DOM. With no height of its own the element gets the chart's default (320px). Moving it keeps the chart; removing it destroys the chart, and putting it back draws a new one.

## Tag name and styling

`import 'gridnova-element/define'` registers `<gridnova-grid>`. To choose the tag, call `define('my-grid')` from `gridnova-element` instead; it returns the element class (`GridNovaElement`).

The grid renders in the light DOM, not a shadow root, so the page's `gridnova/style.css`, theme classes and `--gn-*` CSS variables style it as they do any grid. Give the element a height; it is made `display: block` when nothing else sets its display.

When the element is moved in the page the grid is kept; when it is removed the grid is destroyed.
