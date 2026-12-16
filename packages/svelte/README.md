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
    { field: 'status', renderer: (p) => cell(StatusBadge, { value: p.value }) },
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

## SSR

The grid is created in `onMount`, so server rendering outputs only the empty container and the grid appears after hydration.
