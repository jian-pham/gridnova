# gridnova-svelte

Svelte 5 component for [gridnova](https://www.npmjs.com/package/gridnova), a free data grid with virtual scrolling, editing with change tracking, grouping, tree data and Excel export.

```bash
npm install gridnova gridnova-svelte
```

```svelte
<script lang="ts">
  import { GridNova, cell, type Grid, type SvelteColumnDef } from 'gridnova-svelte';
  import 'gridnova/style.css';
  import StatusBadge from './StatusBadge.svelte';

  interface Order {
    id: number;
    code: string;
    qty: number;
    status: string;
  }

  let api = $state<Grid<Order> | null>(null);
  let rows = $state.raw<Order[]>([{ id: 1, code: 'SO-1', qty: 3, status: 'New' }]);

  const columns: SvelteColumnDef<Order>[] = [
    { field: 'code', header: 'Order', pinned: 'left' },
    { field: 'qty', header: 'Qty', type: 'number', aggregate: 'sum' },
    { field: 'status', renderer: (p) => cell(StatusBadge, { value: p.value as string }) },
  ];
</script>

<div style="height: 500px">
  <GridNova
    bind:api
    {columns}
    rowData={rows}
    getRowId={(r) => r.id}
    editable
    onCellValueChanged={(e) => console.log(e.colId, e.newValue)}
  />
</div>

<button onclick={() => api?.save()}>Save</button>
```

- Every grid option is a prop, and every event is an `on…` prop (`onSaveEnd`, `onSelectionChanged`, …). Handlers can change at any time.
- `bind:api` gives the full grid API (`save`, `getChanges`, `openRowForm`, …) once the grid is mounted.
- Changed props are pushed into the grid. A new `columns` or `rowData` array replaces them, so assign a new array rather than mutating it. Prefer `$state.raw` for rows: the grid writes edits into the row objects itself, and a deep `$state` proxy only adds work.
- `plugins` only applies when the grid is created.
- `class` and `style` go to the grid's container, which fills its parent's height.

## Components in cells

Return `cell(Component, props)` from a `renderer`, `headerRenderer` or `detailRenderer`. The component is mounted when the cell is drawn and unmounted when it leaves (scrolling, sorting, new data), and it sees the contexts set above `<GridNova>` (`setContext`). Renderers can still return text, DOM nodes or `{ html }`.

## Icons

The `icons` prop takes what the core takes (SVG or HTML strings, elements) and also Svelte components, such as those of `lucide-svelte` or an SVG component of your own. Use `cell(Icon, { size: 14 })` to pass props.

```svelte
<script lang="ts">
  import { GridNova, cell } from 'gridnova-svelte';
  import { ArrowUp, Filter } from 'lucide-svelte';
</script>

<GridNova {columns} {rowData} icons={{ sort: ArrowUp, filter: cell(Filter, { size: 14 }) }} />
```

Each component is drawn once, its markup kept and copied wherever the grid shows the icon (an SVG becomes a mask that takes the text color, like the built-in icons). The icon is static: state and effects inside it do not run in the grid. A component is told apart from the core's `() => Node` icon functions by its parameters: a function that takes none is called as a core icon. `toIconSpec` and `convertIcons` are exported for other uses.

## Charts without a grid

`gridnova-svelte/chart` is an entry of its own and needs the package `gridnova-charts`, installed at the version of `gridnova`, with its style sheet (`import 'gridnova-charts/style.css'`, after `gridnova/style.css`). For the charts of a grid (`openChart`), call `registerModules(chartsModule)` once.

`<GridNovaChart>` draws one of the grid's charts from rows of your own (`createChart` of `gridnova-charts`): any of its kinds, themes and texts, hover tips and a legend that hides series.

```svelte
<script lang="ts">
  import { GridNovaChart, type ChartHandle } from 'gridnova-svelte/chart';

  interface Sale {
    month: string;
    sales: number;
    cost: number;
  }

  let chart = $state.raw<ChartHandle<Sale> | null>(null);
  let sales = $state.raw<Sale[]>([
    { month: 'Jan', sales: 120, cost: 80 },
    { month: 'Feb', sales: 150, cost: 95 },
  ]);
</script>

<GridNovaChart
  bind:chart
  data={sales}
  category="month"
  series={[{ field: 'sales', name: 'Sales' }, { field: 'cost', name: 'Cost', type: 'line' }]}
  type="combo"
  title="Sales by month"
  height={300}
  onMarkClick={(point) => console.log(point.category, point.value)}
/>

<button onclick={() => chart?.download('png')}>Download</button>
```

- Every option of `createChart` is a prop. A new `data` array draws again (`setData`), a new `type` switches the kind, other changed props go to `setOptions`.
- `bind:chart` gives the chart's handle (`setFormat`, `toSvg`, `toPng`, `download`, …). Bind it to `$state.raw`: a deep `$state` would wrap the handle in a proxy.
- `bind:type` follows the type the user picks with the head's buttons (`types`); `onTypeChange` is called for that pick too, not for a type set from code.
- The chart is created in `onMount` and destroyed on unmount; on the server only the empty element is rendered.

## SSR

The grid is created in `onMount`, so server rendering outputs only the empty container and the grid appears after hydration.
