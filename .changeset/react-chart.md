---
'gridnova-react': minor
---

`<GridNovaChart>`: a chart without a grid (`createChart` of `gridnova-charts`). Its props are the chart's options (`data`, `category`, `series`, `type`, `title`, …) plus `className` and `style`; a new `data` calls `setData`, a new `type` `setType`, other changed props `setOptions`. `onMarkClick` and `onTypeChange` always call the latest prop, and `ref` gives the chart's handle (`download`, `toPng`, …). It is created after mount, so server rendering gives an empty element.
