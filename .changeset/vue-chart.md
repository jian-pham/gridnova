---
'gridnova-vue': minor
---

`<GridNovaChart>`: a chart without a grid (`createChart` of `gridnova-charts`), with `data` and `type` props, every other option in `options`, a `mark-click` event, and `v-model:type` following the type the user picks with the head's buttons. The chart's handle is `api` on the component ref. It is created after mount, so server rendering gives an empty element.
