---
'gridnova-element': minor
---

Add a script-tag build, `dist/gridnova-element.global.js` (`unpkg` / `jsdelivr` field, `gridnova-element/global` export): gridnova, `<gridnova-grid>` and the CSS in one file. It registers the element, adds the CSS to `<head>` unless a `[data-gridnova]` element is there, and exposes the core API as `window.GridNova`. Example page in `examples/cdn.html`.
