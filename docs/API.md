# gridnova API

`createGrid(container, options)` returns the grid, which is also the API object.

```ts
import { createGrid } from 'gridnova';
import 'gridnova/style.css';

const grid = createGrid(document.getElementById('grid')!, {
  columns: [
    { field: 'code', header: 'Order' },
    { field: 'qty', type: 'number' },
  ],
  rowData,
  getRowId: (row) => row.id,
});
```

## Where the documentation is

- **The guide** is the Storybook (`pnpm storybook`, or `storybook/` on the docs site): a page per
  feature with live demos, the options it uses, what it saves in the state, its methods and
  events. Its sources are `apps/storybook/src/**/*.mdx`.
- **The API Reference** section of the Storybook lists every grid option, column option,
  method, event, state field and exported type, with a filter box.
- **These pages** (TypeDoc) give the same declarations per symbol, with their signatures.

Every description, in all three, comes from the JSDoc comment above the member in
`packages/core/src`: change the comment, not a page. `apps/storybook/test/api-docs.test.ts`
fails when an exported member has no comment.

## Frameworks

The core works in any page; `gridnova-react`, `gridnova-vue`, `gridnova-angular`,
`gridnova-svelte` and `gridnova-element` wrap it. See the Storybook's Introduction → Frameworks
(`apps/storybook/src/introduction/frameworks.mdx`), which also covers server rendering.
