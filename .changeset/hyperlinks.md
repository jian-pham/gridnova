---
'gridnova': minor
'gridnova-angular': minor
---

Hyperlinks (item 104): the `HYPERLINK(url, [label])` function and `renderer: 'link'` (with `link: { label }`). A cell whose formula is one HYPERLINK call, or a link column's value, is drawn as a link when its address is `http`, `https` or `mailto` (anything else stays plain text). A click selects the cell; Ctrl/Cmd+click, a middle click or Ctrl+Enter (key action `openLink`) opens it in a new tab after the cancelable `beforeLinkOpen` event (an output in `gridnova-angular`). The link has no tab stop and is read as a link; its tooltip says how to open it (`linkOpenHint` in `localeText`). Excel export writes link columns as hyperlinks and HYPERLINK as the formula, blue and underlined; import reads hyperlinks with `hyperlinks: true` (part of `xlsx: 'full'`), as does `readXlsxSheet(bytes, { hyperlinks: true })`. PDF export adds link annotations, Word export hyperlinks, print `<a href>`. Nothing changes for columns without a link renderer or a HYPERLINK formula.
