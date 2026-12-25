# gridnova-vue

Vue 3 component for [gridnova](https://www.npmjs.com/package/gridnova), a free data grid with virtual scrolling, editing with change tracking, grouping, tree data and Excel export.

```bash
npm install gridnova gridnova-vue
```

```vue
<script setup lang="ts">
import { ref } from 'vue';
import { GridNova } from 'gridnova-vue';
import 'gridnova/style.css';

const grid = ref();
const columns = [
  { field: 'code', header: 'Order', pinned: 'left' },
  { field: 'qty', header: 'Qty', type: 'number', aggregate: 'sum' },
];
const rows = ref([{ id: 1, code: 'SO-1', qty: 3 }]);

function save() {
  console.log(grid.value.api.getSaveData());
}
</script>

<template>
  <div style="height: 500px">
    <GridNova
      ref="grid"
      :columns="columns"
      :row-data="rows"
      :options="{ editable: true, getRowId: (r) => r.id }"
      @cell-value-changed="(e) => console.log(e)"
    />
  </div>
</template>
```

`columns` and `rowData` are props, other options go in `options`, and events are emitted with kebab-case names. The grid API is `api` on the component ref.

## Charts without a grid

`gridnova-vue/chart` is an entry of its own and needs the package `gridnova-charts`, installed at the version of `gridnova`, with its style sheet (`import 'gridnova-charts/style.css'`, after `gridnova/style.css`). For the charts of a grid (`openChart`), call `registerModules(chartsModule)` once.

`GridNovaChart` draws a chart from rows of data, with no grid around it: the same 16 kinds, themes and texts as the grid's charts.

```vue
<script setup lang="ts">
import { ref } from 'vue';
import { GridNovaChart } from 'gridnova-vue/chart';

const chart = ref();
const rows = ref([
  { month: 'Jan', sales: 120, cost: 80 },
  { month: 'Feb', sales: 150, cost: 95 },
]);
const options = {
  category: 'month',
  series: [
    { field: 'sales', name: 'Sales' },
    { field: 'cost', name: 'Cost', type: 'line' },
  ],
  height: 300,
};
</script>

<template>
  <GridNovaChart
    ref="chart"
    :data="rows"
    type="combo"
    :options="options"
    @mark-click="(p) => console.log(p.category, p.series, p.value)"
  />
  <button @click="chart.api.download('png')">Save</button>
</template>
```

`data` and `type` are props, other chart options go in `options`, and a press on a mark emits `mark-click`. The chart handle is `api` on the component ref.
