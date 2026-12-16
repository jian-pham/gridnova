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
