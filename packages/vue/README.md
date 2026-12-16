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
