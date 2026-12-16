import type { Meta, StoryObj } from '@storybook/html-vite';
import { describe, money, mount, PRODUCTS, seeded, type Row } from '../support';

const meta: Meta = { title: 'Spans and alignment' };
export default meta;

/** Orders of one to four lines: the order's first line holds its code, customer and line count. */
function spannedOrders(orders: number): Row[] {
  const rnd = seeded(11);
  const rows: Row[] = [];
  for (let o = 1; o <= orders; o++) {
    const lines = 1 + Math.floor(rnd() * 4);
    for (let l = 0; l < lines; l++)
      rows.push({
        id: `${o}-${l}`,
        order: l === 0 ? `SO-${String(o).padStart(4, '0')}` : '',
        customer: l === 0 ? `Customer ${o}` : '',
        lines: l === 0 ? lines : 1,
        product: PRODUCTS[Math.floor(rnd() * PRODUCTS.length)],
        qty: 1 + Math.floor(rnd() * 9),
        price: Math.round(rnd() * 900 * 100) / 100,
      });
  }
  return rows;
}

export const RowSpans: StoryObj = {
  name: 'Row spans',
  parameters: describe(
    'Order and Customer use rowSpan: one real cell over the lines of each order. Double-click a span to edit it (the value is on its first row), move with the arrows (one stop per span), select a range across it and copy. Scroll down: a span stays drawn while any of its rows is in view. Order is pinned left. The buttons export the spans as merged Excel cells, and print and PDF draw each one once.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid(
        {
          columns: [
            {
              field: 'order',
              header: 'Order',
              width: 120,
              pinned: 'left',
              rowSpan: (p) => p.row.lines,
            },
            { field: 'customer', header: 'Customer', width: 160, rowSpan: (p) => p.row.lines },
            { field: 'product', header: 'Product', width: 140 },
            { field: 'qty', header: 'Qty', width: 80, type: 'number', aggregate: 'sum' },
            { field: 'price', header: 'Price', width: 110, type: 'number', numberFormat: money },
          ],
          rowData: spannedOrders(400),
          getRowId: (r) => r.id,
          editable: true,
          checkboxColumn: true,
        },
        { height: 460 },
      );
      s.button(bar, 'Excel', () => grid.exportExcel({ fileName: 'order-lines' }));
      s.button(bar, 'PDF', () => grid.exportPdf({ fileName: 'order-lines', title: 'Order lines' }));
      s.button(bar, 'Print', () => void grid.print({ title: 'Order lines' }));
      grid.on('cellValueChanged', (e) => s.log(`${e.colId} of ${e.node.id}: ${e.newValue}`));
    }),
};
