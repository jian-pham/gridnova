---
'gridnova-element': minor
---

`<gridnova-chart>`: a chart without a grid (`createChart` of `gridnova-charts`), registered with `<gridnova-grid>` (and by the CDN build), or alone with `defineChart()`. The `data`, `options` and `type` properties set it, as do the attributes `type`, `chart-title`, `theme`, `locale`, `height`, `tools`, `legend-toggle` and `animate`; `chart` is the handle. It fires `gn-mark-click` (`{ point, event }`) and `gn-type-change` (`{ type }`, the `type` attribute following).
