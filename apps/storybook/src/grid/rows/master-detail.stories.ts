import type { Meta, StoryObj } from '@storybook/html-vite';
import { createGrid } from 'gridnova';
import {
  makeOrders,
  money,
  mount,
  orderColumns,
  orderLines,
  params,
  type Row,
} from '../../support';

// The guide is master-detail.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Rows/Master–detail' };
export default meta;

export const Basic: StoryObj = {
  parameters: params(
    'Click the toggle next to an order (or press → on it) to open a panel under the row. The panel holds whatever detailRenderer returns: here a short summary.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
        detailHeight: 'auto',
        detailRenderer: ({ data }) => {
          const p = document.createElement('p');
          p.style.margin = '0';
          p.textContent = `${data.customer} ordered ${data.qty} × ${data.product} on ${data.date}, shipped from the ${data.region} region.`;
          return p;
        },
      });
    }),
};

export const NestedGrid: StoryObj = {
  name: 'A grid in the panel',
  parameters: params(
    'Each order opens a grid of its lines. { mount } creates the inner grid and returns its cleanup, which runs when the panel closes or scrolls away. Orders with an id divisible by 5 have no lines: isRowMaster gives them no toggle.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(200),
        getRowId: (r) => r.id,
        isRowMaster: (r) => r.id % 5 !== 0,
        detailHeight: 190,
        detailRenderer: ({ data }) => ({
          mount: (host: HTMLElement) => {
            const box = document.createElement('div');
            box.style.height = '160px';
            host.appendChild(box);
            const lines = createGrid(box, {
              columns: [
                { field: 'sku', header: 'SKU', width: 110 },
                { field: 'product', header: 'Product', width: 130 },
                { field: 'qty', header: 'Qty', type: 'number', width: 80 },
                {
                  field: 'price',
                  header: 'Price',
                  type: 'number',
                  width: 100,
                  numberFormat: money,
                },
              ],
              rowData: orderLines(data),
            });
            return () => lines.destroy();
          },
        }),
      });
    }),
};

export const FromCode: StoryObj = {
  name: 'From code',
  parameters: params(
    'setDetailOpen opens or closes one row, setAllDetailsOpen every row. The toggle sits in Customer (detailToggle). The log shows rowDetailToggled.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: orderColumns.map((c) =>
          'field' in c && c.field === 'customer' ? { ...c, detailToggle: true, width: 190 } : c,
        ),
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
        detailHeight: ({ data }) => (data.vip ? 120 : 60),
        detailRenderer: ({ data }) => ({
          html: `<b>${data.vip ? 'VIP customer' : 'Customer'}</b>: order ${data.code}`,
        }),
      });
      s.button(bar, 'Open row 2', () => grid.setDetailOpen(2, true));
      s.button(bar, 'Toggle row 3', () => grid.setDetailOpen(3));
      s.button(bar, 'Open all', () => grid.setAllDetailsOpen(true));
      s.button(bar, 'Close all', () => grid.setAllDetailsOpen(false));
      s.button(bar, 'Is row 2 open?', () => s.log(`row 2 open: ${grid.isDetailOpen(2)}`));
      grid.on('rowDetailToggled', (e) => s.log(`rowDetailToggled ${e.node.id} → ${e.open}`));
    }),
};
