# gridnova-angular

Angular component for [gridnova](https://www.npmjs.com/package/gridnova), a free data grid with virtual scrolling, editing with change tracking, grouping, tree data and Excel export.

```bash
npm install gridnova gridnova-angular
```

Add the stylesheet once, in `angular.json` (`"styles": ["node_modules/gridnova/dist/gridnova.css"]`) or in your global `styles.css` (`@import 'gridnova/style.css';`).

```ts
import { Component } from '@angular/core';
import { GnGridComponent, ngCell, type NgColumnDef, type NgGridOptions } from 'gridnova-angular';
import { StatusBadgeComponent } from './status-badge.component';

interface Order {
  id: number;
  code: string;
  qty: number;
  status: string;
}

@Component({
  selector: 'app-orders',
  imports: [GnGridComponent],
  template: `
    <gn-grid
      #grid
      style="height: 500px"
      [columns]="columns"
      [rowData]="rows"
      [options]="options"
      (cellValueChanged)="onChange($event)"
      (saveEnd)="saved($event)"
    />
    <button (click)="grid.api?.save()">Save</button>
  `,
})
export class OrdersComponent {
  rows: Order[] = [{ id: 1, code: 'SO-1', qty: 3, status: 'New' }];
  columns: NgColumnDef<Order>[] = [
    { field: 'code', header: 'Order', pinned: 'left' },
    { field: 'qty', header: 'Qty', type: 'number', aggregate: 'sum' },
    { field: 'status', renderer: (p) => ngCell(StatusBadgeComponent, { value: p.value }) },
  ];
  options: NgGridOptions<Order> = { getRowId: (r) => r.id, editable: true };

  onChange(e: { colId: string; newValue: unknown }) {
    console.log(e.colId, e.newValue);
  }
  saved(e: unknown) {
    console.log(e);
  }
}
```

## Inputs

| Input     | What                                                                                                                                          |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `columns` | Column definitions (required). A new array replaces them.                                                                                     |
| `rowData` | Rows. A new array replaces them; pushing into the same array is not seen.                                                                     |
| `options` | Every other grid option. Pass a new object to change options; only changed keys are applied. `plugins` only applies when the grid is created. |

## Outputs

One output per grid event, with the grid's name: `(cellValueChanged)`, `(saveEnd)`, `(selectionChanged)`, `(beforeRowsDelete)` (call `$event.cancel()` to stop it), … Three events whose names are also DOM events get a `grid` prefix, so the native event bubbling from the cells is not mixed in: `(gridCopy)`, `(gridPaste)`, `(gridScroll)`.

## The API

The grid API (`save`, `getChanges`, `openRowForm`, `setSortModel`, …) is `api` on the component: `grid.api` through a template reference, or `@ViewChild(GnGridComponent) grid` in the class. It is `null` until the component has rendered once.

## Components in cells

Return `ngCell(Component, inputs)` from a `renderer`, `headerRenderer` or `detailRenderer`. Inputs are set with `setInput`, and the component gets its dependencies from where `<gn-grid>` sits in your app (providers of parent components included). It is created when the cell is drawn and destroyed when the cell leaves (scrolling, sorting, new data). Renderers can still return text, DOM nodes or `{ html }`. When a pushed value (`applyTransaction`) redraws the cell, the same component instance gets the new inputs; an input the previous `ngCell` set and the new one leaves out goes back to the value the component had when it was created, as a prop left out does in React, Vue and Svelte.

## Icons

`options.icons` takes what the core takes (SVG or HTML strings, elements, `() => Node`) and also Angular components; `ngCell(IconComponent, { size: 14 })` sets their inputs.

```ts
options: NgGridOptions<Order> = {
  icons: { sort: ArrowUpIconComponent, filter: ngCell(FilterIconComponent, { size: 14 }) },
};
```

Each component is created once (with the DI of `<gn-grid>`), rendered, and its markup kept; the grid copies that markup wherever it shows the icon, and an SVG becomes a mask that takes the text color like the built-in icons. The icon is static: bindings inside it are not updated later. Keep the `icons` object the same between changes so the components are not rendered again.

## Charts without a grid

`gridnova-angular/chart` is an entry of its own and needs the package `gridnova-charts`, installed at the version of `gridnova`, with its style sheet (`import 'gridnova-charts/style.css'`, after `gridnova/style.css`). For the charts of a grid (`openChart`), call `registerModules(chartsModule)` once.

`<gn-chart>` (`GnChartComponent`) draws one of the grid's charts from rows of your own (`createChart` of `gridnova-charts`): any of its kinds, themes and texts, hover tips and a legend that hides series.

```ts
import { Component } from '@angular/core';
import { GnChartComponent, type ChartSeries, type GnChartMarkClick } from 'gridnova-angular/chart';

interface Sale {
  month: string;
  sales: number;
  cost: number;
}

@Component({
  selector: 'app-sales-chart',
  imports: [GnChartComponent],
  template: `
    <gn-chart
      #chart
      [data]="sales"
      category="month"
      [series]="series"
      type="combo"
      title="Sales by month"
      [height]="300"
      (markClick)="onMark($event)"
    />
    <button (click)="chart.chart?.download('png')">Download</button>
  `,
})
export class SalesChartComponent {
  sales: Sale[] = [
    { month: 'Jan', sales: 120, cost: 80 },
    { month: 'Feb', sales: 150, cost: 95 },
  ];
  series: ChartSeries<Sale>[] = [
    { field: 'sales', name: 'Sales' },
    { field: 'cost', name: 'Cost', type: 'line' },
  ];
  onMark({ point }: GnChartMarkClick) {
    console.log(point.category, point.value);
  }
}
```

- Every option of `createChart` is an input: `data` (required), `category`, `series`, `type`, `title`, `types`, `tools`, `format`, `theme`, `locale`, `localeText`, `components`, `height`, `tooltip`, `legendToggle`, `animate`. A new `data` array draws again, a new `type` switches the kind, other changed inputs go to `setOptions`.
- `(markClick)` emits `{ point, event }` for a press on a mark (or Enter / Space on the focused one).
- `(typeChange)` emits the type the user picks with the head's buttons (`types`), so `[(type)]` stays in step; a type set from code is not emitted.
- The `chart` getter is the chart's handle (`setFormat`, `toSvg`, `toPng`, `download`, …), or `null` before the first render.
- As with `<gn-grid>`, the chart is created outside the zone in `afterNextRender` (nothing on the server) and destroyed with the component.

## Change detection and SSR

- The grid is created outside Angular's zone, so scrolling and pointer moves do not run change detection. Outputs are emitted inside the zone, and only for outputs that have a listener. Zoneless apps work the same way.
- Cell components created during one render are created together, in one pass.
- The grid is created in `afterNextRender`, which does not run on the server: server rendering outputs only the empty `<gn-grid>`.

The package is built with ng-packagr in partial compilation mode and needs Angular 20 or later (tested with Angular 22).
