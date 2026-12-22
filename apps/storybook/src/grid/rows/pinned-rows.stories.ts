import type { Meta, StoryObj } from '@storybook/html-vite';
import { makeOrders, mount, orderColumns, params, type Row } from '../../support';

// The guide is pinned-rows.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Rows/Pinned rows' };
export default meta;

const sum = (rows: Row[], field: string) => rows.reduce((s, r) => s + Number(r[field] ?? 0), 0);

export const Basic: StoryObj = {
  parameters: params(
    'A target row stays under the header and a totals row above the bottom edge while the other rows scroll. Sorting and filters leave them alone.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const rows = makeOrders(300);
      s.grid<Row>({
        columns: orderColumns,
        rowData: rows,
        getRowId: (r) => r.id,
        pinnedTopRowData: [{ id: 'target', code: 'Target', qty: 3000 }],
        pinnedBottomRowData: [
          {
            id: 'total',
            code: 'Total',
            qty: sum(rows, 'qty'),
          },
        ],
      });
    }),
};

export const Styled: StoryObj = {
  name: 'Styling pinned rows',
  parameters: params(
    'Pinned rows carry node.pinned (top or bottom): rowClass gives them a class of their own, and a renderer can draw them differently.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const rows = makeOrders(200);
      s.grid<Row>({
        columns: [
          { field: 'code', header: 'Order', width: 120 },
          { field: 'customer', header: 'Customer', width: 170 },
          {
            field: 'qty',
            header: 'Qty',
            width: 100,
            type: 'number',
            renderer: (p) => (p.node.pinned ? `Σ ${String(p.value)}` : String(p.value)),
          },
        ],
        rowData: rows,
        getRowId: (r) => r.id,
        rowClass: (node) => (node.pinned ? 'gn-cell-aggregate' : ''),
        pinnedBottomRowData: [{ id: 'total', code: 'Total', qty: sum(rows, 'qty') }],
      });
    }),
};

export const FromCode: StoryObj = {
  name: 'From code',
  parameters: params(
    'setPinnedRows replaces the pinned rows: here the bottom row is worked out again on every filterChanged. Type in the filter row to see it follow.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(300),
        getRowId: (r) => r.id,
        filterRow: true,
      });
      const update = () => {
        const shown = grid.getDisplayedRows();
        grid.setPinnedRows({
          bottom: [{ id: 'total', code: `${shown.length} rows`, qty: sum(shown, 'qty') }],
        });
      };
      update();
      s.button(bar, 'Update totals', update);
      s.button(bar, 'Clear', () => grid.setPinnedRows({ top: [], bottom: [] }));
      grid.on('filterChanged', update);
    }),
};
