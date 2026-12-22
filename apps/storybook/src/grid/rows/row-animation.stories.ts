import type { Meta, StoryObj } from '@storybook/html-vite';
import { controlsFor } from '../../docs/controls';
import { makeOrders, mount, orderColumns, params, seeded, type Row } from '../../support';

// The guide is row-animation.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Rows/Row animation' };
export default meta;

// the option on this page, as a control described from the core's comments
const tryControls = controlsFor('GridOptions', ['animateRows'], { args: { animateRows: true } });

export const TryIt: StoryObj = {
  name: 'Try it',
  ...tryControls,
  parameters: params(
    'Turn animateRows off and on in Controls, then sort by a column or press Shuffle: with it on, the rows slide to their new place.',
    [{ animateRows: false }],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const rnd = seeded(5);
      const grid = s.grid<Row>({
        ...args,
        columns: orderColumns,
        rowData: makeOrders(20),
        getRowId: (r) => r.id,
      });
      s.button(bar, 'Shuffle', () => {
        grid.setRowData([...grid.getRowData()].sort(() => rnd() - 0.5));
      });
    }),
};

export const Basic: StoryObj = {
  parameters: params(
    'animateRows: true. Sort by a column, or type in the filter row: the rows slide to their new place.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(60),
        getRowId: (r) => r.id,
        animateRows: true,
        filterRow: true,
      });
    }),
};

export const DataChanges: StoryObj = {
  name: 'Adding, removing and replacing rows',
  parameters: params(
    'Rows are matched by id (getRowId), so after setRowData the rows that stay slide to their new place. Added rows appear in their place; the rows around them slide.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const rnd = seeded(9);
      const rows = makeOrders(20);
      let next = 1000;
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: rows,
        getRowId: (r) => r.id,
        animateRows: true,
      });
      s.button(bar, 'Shuffle', () => {
        grid.setRowData([...grid.getRowData()].sort(() => rnd() - 0.5));
      });
      s.button(bar, 'Add a row at 2', () => {
        const [row] = makeOrders(1);
        grid.applyTransaction({ add: [{ ...row, id: next, code: `NEW-${next++}` }], addIndex: 2 });
      });
      s.button(bar, 'Remove the first row', () => {
        const first = grid.getNodeAt(0);
        if (first) grid.applyTransaction({ remove: [first.data] });
      });
    }),
};
