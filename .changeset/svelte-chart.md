---
'gridnova-svelte': minor
---

`<GridNovaChart>`: a chart without a grid (`createChart` of `gridnova-charts`). Every chart option is a prop, with `class` and `style`; `bind:chart` gives the chart's handle and `bind:type` follows the type the user picks with the head's buttons; `onMarkClick` and `onTypeChange` are callback props. A new `data` calls `setData`, a new `type` `setType`, other changed props `setOptions`. Server rendering gives an empty element.
