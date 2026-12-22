import type { Meta, StoryObj } from '@storybook/html-vite';
import { makeOrders, mount, orderColumns, params, type Row } from '../../support';

// The guide is group-panel.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Data/Group panel' };
export default meta;

export const Basic: StoryObj = {
  parameters: params(
    'Drag a header onto the bar above the grid to group by it. Drag a chip along the bar to reorder, off the bar (or press ×) to ungroup.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(500),
        getRowId: (r) => r.id,
        groupPanel: true,
        groupBy: ['region'],
      });
    }),
};

export const FollowsCode: StoryObj = {
  name: 'Follows setGroupBy',
  parameters: params(
    'The bar shows what setGroupBy sets, and changes from the bar fire groupByChanged like any other grouping.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(500),
        getRowId: (r) => r.id,
        groupPanel: true,
      });
      s.button(bar, 'Region › Product', () => grid.setGroupBy(['region', 'product']));
      s.button(bar, 'Status', () => grid.setGroupBy(['status']));
      s.button(bar, 'Clear', () => grid.setGroupBy([]));
      grid.on('groupByChanged', (e) =>
        s.log(`groupByChanged ${JSON.stringify(e.groupBy)} (${e.origin})`),
      );
    }),
};
