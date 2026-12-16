import type { Meta, StoryObj } from '@storybook/html-vite';
import type { ColumnDef } from 'gridnova';
import {
  describe,
  makeOrders,
  money,
  mount,
  PRODUCTS,
  REGIONS,
  STATUSES,
  type Row,
} from '../support';

interface ResponsiveArgs {
  width: number;
}

const meta: Meta<ResponsiveArgs> = { title: 'Layout/Responsive' };
export default meta;

const columns: ColumnDef<Row>[] = [
  { field: 'code', header: 'Order', width: 120 },
  { field: 'customer', header: 'Customer', width: 160, editable: true },
  {
    field: 'region',
    header: 'Region',
    width: 100,
    type: 'select',
    options: REGIONS,
    hidingPriority: 1,
  },
  {
    field: 'product',
    header: 'Product',
    width: 120,
    type: 'select',
    options: PRODUCTS,
    hidingPriority: 3,
  },
  { field: 'qty', header: 'Qty', width: 80, type: 'number', editable: true, hidingPriority: 4 },
  {
    field: 'price',
    header: 'Price',
    width: 110,
    type: 'number',
    numberFormat: money,
    hidingPriority: 5,
  },
  { field: 'date', header: 'Date', width: 120, type: 'date', hidingPriority: 0 },
  {
    field: 'status',
    header: 'Status',
    width: 110,
    type: 'select',
    options: STATUSES,
    hidingPriority: 2,
  },
];

export const ResponsiveColumns: StoryObj<ResponsiveArgs> = {
  name: 'Responsive columns',
  args: { width: 520 },
  argTypes: { width: { control: { type: 'range', min: 240, max: 1100, step: 20 } } },
  parameters: describe(
    'responsive: true with hidingPriority on the columns. Make the box narrower (the width control) and the columns of lowest priority hide; press + (or Enter / → on it) to see their values under the row. Order and Customer have no priority and stay.',
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const box = document.createElement('div');
      box.style.width = `${args.width}px`;
      box.style.maxWidth = '100%';
      s.root.appendChild(box);
      const grid = s.grid(
        {
          columns,
          rowData: makeOrders(500),
          getRowId: (r) => r.id,
          responsive: true,
          rowNumbers: true,
        },
        { parent: box },
      );
      grid.on('responsiveColumnsChanged', (e) => s.log(`hidden: ${e.hidden.join(', ') || 'none'}`));
    }),
};
