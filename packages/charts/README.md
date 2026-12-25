# gridnova-charts

Charts for [gridnova](https://www.npmjs.com/package/gridnova): of a range of the grid's cells, of a pivot, or of rows of your own without a grid. 16 kinds, drawn as SVG, with no chart library.

```bash
npm install gridnova gridnova-charts
```

Install both at the same version, and import both style sheets. The package is ES modules only (no `require`):

```ts
import 'gridnova/style.css';
import 'gridnova-charts/style.css';
```

## Charts of a grid

Register the module once, or pass it to one grid in `modules`:

```ts
import { createGrid, registerModules } from 'gridnova'; // or 'gridnova/lite'
import { chartsModule } from 'gridnova-charts';

registerModules(chartsModule);

const grid = createGrid(el, { columns, rowData });
grid.openChart({ type: 'bar', range: { startRow: 0, endRow: 11, startCol: 0, endCol: 3 } });
```

## A chart without a grid

```ts
import { createChart } from 'gridnova-charts';

createChart(document.querySelector('#sales'), {
  data: rows,
  category: 'month',
  series: [{ field: 'north', name: 'North' }],
  title: 'Sales by region',
});
```

The framework packages have it as a component: `gridnova-react/chart`, `gridnova-vue/chart`, `gridnova-svelte/chart`, `gridnova-angular/chart` and `gridnova-element/chart`.

The guides and live demos are in the Storybook of the [repository](https://github.com/jian-pham/gridnova), under Charts.

## License

MIT
