import type { Meta, StoryObj } from '@storybook/html-vite';
import { makeOrders, mount, orderColumns, params, type Row } from '../../support';

// The guide is pinning.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Columns/Pinning' };
export default meta;

/** The order columns, Order pinned left and Status right. */
const pinnedColumns = orderColumns.map((c) =>
  'field' in c && c.field === 'code'
    ? { ...c, pinned: 'left' as const }
    : 'field' in c && c.field === 'status'
      ? { ...c, pinned: 'right' as const }
      : c,
);

export const Basic: StoryObj = {
  parameters: params(
    'Order is pinned to the left and Status to the right: they stay while the other columns scroll sideways. Right-click a header to pin or unpin it from its menu.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>(
        {
          columns: pinnedColumns.map((c) => ({ ...c, width: (c.width ?? 120) + 40 })),
          rowData: makeOrders(200),
          getRowId: (r) => r.id,
        },
        { height: 380 },
      );
    }),
};

export const FromCode: StoryObj = {
  name: 'From code',
  parameters: params(
    'setColumnPinned pins a column left or right, or unpins it with null. The log shows columnPinned.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(200),
        getRowId: (r) => r.id,
        fitColumns: false,
      });
      s.button(bar, 'Customer left', () => grid.setColumnPinned('customer', 'left'));
      s.button(bar, 'Price right', () => grid.setColumnPinned('price', 'right'));
      s.button(bar, 'Unpin all', () => {
        for (const c of grid.getColumns()) if (c.pinned) grid.setColumnPinned(c.colId, null);
      });
      grid.on('columnPinned', (e) => s.log(`columnPinned ${e.colId} → ${e.pinned ?? 'none'}`));
    }),
};
