---
'gridnova': minor
'gridnova-charts': minor
'gridnova-react': minor
'gridnova-vue': minor
'gridnova-svelte': minor
'gridnova-angular': minor
'gridnova-element': minor
---

Charts are a package of their own, `gridnova-charts`; `gridnova` no longer includes them. Install it at the version of `gridnova`, import `gridnova-charts/style.css` after `gridnova/style.css`, and call `registerModules(chartsModule)` once for `openChart`, `openPivotChart` and `getChartData` of a grid; without it the error names the import. `createChart`, `pivotChartData`, `chartsModule` and the types of `createChart` come from `gridnova-charts` instead of `gridnova` and `gridnova/modules/charts`. The chart components are an entry of their own: `GridNovaChart` from `gridnova-react/chart`, `gridnova-vue/chart` and `gridnova-svelte/chart`, `GnChartComponent` from `gridnova-angular/chart`, and `<gridnova-chart>` from `gridnova-element/chart`, registered by `gridnova-element/define-chart` and no longer by `gridnova-element/define`. `window.GridNova` of `gridnova` no longer has charts; the script build of `gridnova-element` still does. The package is ES modules only: an app that loads `gridnova` with `require` cannot use it.
