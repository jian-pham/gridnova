---
'gridnova': patch
---

`print()` works under a strict Content Security Policy (`style-src` without `'unsafe-inline'`): the print frame's stylesheet is a constructed `CSSStyleSheet` and the page has no `style` attributes. New grid option `cspNonce`, given to the frame's `<style>` in browsers without constructable stylesheets.
