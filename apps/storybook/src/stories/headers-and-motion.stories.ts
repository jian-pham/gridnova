import type { Meta, StoryObj } from '@storybook/html-vite';
import type { ColumnDef } from 'gridnova';
import { describe, makeOrders, money, mount, REGIONS, STATUSES, type Row } from '../support';

const meta: Meta = { title: 'Headers & row motion' };
export default meta;

export const HeaderWrap: StoryObj<{ wrapHeaderText: boolean; autoHeaderHeight: boolean }> = {
  name: 'Header text wrap and auto height',
  args: { wrapHeaderText: true, autoHeaderHeight: true },
  parameters: describe(
    'Long header texts wrap (wrapHeaderText) and the header rows grow to the tallest header (autoHeaderHeight), the group row on its own. Resize a column: the header height follows. Turn the options off to see one line with an ellipsis.',
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const flags = {
        wrapHeaderText: args.wrapHeaderText,
        autoHeaderHeight: args.autoHeaderHeight,
      };
      const columns: ColumnDef<Row>[] = [
        { field: 'code', header: 'Order', width: 110 },
        { field: 'customer', header: 'Customer name as on the invoice', width: 150, ...flags },
        {
          header: 'Quantities and prices agreed with the customer at the time of the order',
          ...flags,
          children: [
            {
              field: 'qty',
              header: 'Quantity ordered',
              width: 110,
              type: 'number',
              ...flags,
            },
            {
              field: 'price',
              header: 'Unit price before discounts and taxes',
              width: 120,
              type: 'number',
              numberFormat: money,
              ...flags,
            },
          ],
        },
        { field: 'region', header: 'Region', width: 100, type: 'select', options: REGIONS },
        {
          field: 'status',
          header: 'Delivery status reported by the carrier',
          width: 130,
          type: 'select',
          options: STATUSES,
          ...flags,
        },
      ];
      s.grid({
        columns,
        rowData: makeOrders(200),
        getRowId: (r) => r.id,
        filterRow: true,
        fitColumns: false,
      });
    }),
};
