---
'gridnova-angular': minor
---

`GnChartComponent` (`<gn-chart>`): a chart without a grid (`createChart` of `gridnova-charts`). An input per chart option (`data`, `category`, `series`, `type`, `title`, …), the `markClick` output (`{ point, event }`) and `typeChange`, so `[(type)]` follows the type the user picks with the head's buttons. The `chart` getter gives the handle. It is drawn after the first render, so it is safe in server rendering.
