# gridnova-react

React component for [gridnova](https://www.npmjs.com/package/gridnova), a free data grid with virtual scrolling, editing with change tracking, grouping, tree data and Excel export.

```bash
npm install gridnova gridnova-react
```

```tsx
import { useMemo, useRef } from 'react';
import { GridNova, type GridApi, type ColumnDef } from 'gridnova-react';
import 'gridnova/style.css';

export function Orders({ rows }: { rows: Order[] }) {
  const grid = useRef<GridApi<Order>>(null);
  const columns = useMemo<ColumnDef<Order>[]>(
    () => [
      { field: 'code', header: 'Order', pinned: 'left' },
      { field: 'qty', header: 'Qty', type: 'number', aggregate: 'sum' },
    ],
    [],
  );

  return (
    <div style={{ height: 500 }}>
      <GridNova<Order>
        ref={grid}
        columns={columns}
        rowData={rows}
        getRowId={(r) => r.id}
        editable
        onCellValueChanged={(e) => console.log(e.colId, e.newValue)}
      />
    </div>
  );
}
```

Every grid option is a prop, and every event is an `on…` prop. `ref` gives the full grid API. Keep `columns` and `rowData` referentially stable: a new array replaces them.

## Charts without a grid

`gridnova-react/chart` is an entry of its own and needs the package `gridnova-charts`, installed at the version of `gridnova`, with its style sheet (`import 'gridnova-charts/style.css'`, after `gridnova/style.css`). For the charts of a grid (`openChart`), call `registerModules(chartsModule)` once.

`GridNovaChart` draws a chart from rows of data, with no grid around it: the same 16 kinds, themes and texts as the grid's charts.

```tsx
import { GridNovaChart, type ChartHandle } from 'gridnova-react/chart';

const rows = [
  { month: 'Jan', sales: 120, cost: 80 },
  { month: 'Feb', sales: 150, cost: 95 },
];
const series = [
  { field: 'sales', name: 'Sales' },
  { field: 'cost', name: 'Cost', type: 'line' as const },
];

export function SalesChart() {
  const chart = useRef<ChartHandle>(null);
  return (
    <>
      <GridNovaChart
        ref={chart}
        data={rows}
        category="month"
        series={series}
        type="combo"
        height={300}
        onMarkClick={(p) => console.log(p.category, p.series, p.value)}
      />
      <button onClick={() => chart.current?.download('png')}>Save</button>
    </>
  );
}
```

Every chart option is a prop. A new `data` draws the new rows, a new `type` switches the kind, and other props are applied when their value changes, so keep `data`, `series` and `format` stable. `ref` gives the chart handle (`setFormat`, `toSvg`, `toPng`, `download`, …).
