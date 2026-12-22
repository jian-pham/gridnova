import type { Meta, StoryObj } from '@storybook/html-vite';
import { makeOrders, mount, orderColumns, params, type Row } from '../support';

// The guide is getting-started.mdx; these are the demos it shows.
const meta: Meta = { title: 'Introduction/Getting started' };
export default meta;

export const FirstGrid: StoryObj = {
  name: 'First grid',
  parameters: params('Columns and rows, nothing else: sorting, filters and the keyboard are on.'),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>(
        {
          columns: [
            { field: 'code', header: 'Order' },
            { field: 'customer', header: 'Customer' },
            { field: 'qty', header: 'Qty', type: 'number' },
            { field: 'date', header: 'Date', type: 'date' },
          ],
          rowData: makeOrders(50),
          getRowId: (r) => r.id,
        },
        { height: 320 },
      );
    }),
};

export const EditAndSave: StoryObj = {
  name: 'Edit and save',
  parameters: params(
    'Edit cells, add (Insert) or delete rows: the status column marks them I, U or D. Save validates, logs what would be sent, and commits.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: orderColumns.map((c) =>
          'field' in c && c.field === 'customer' ? { ...c, required: true } : c,
        ),
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
        editable: true,
        rowNumbers: true,
        statusColumn: true,
        filterRow: true,
      });
      s.button(bar, 'Save', () => {
        const errors = grid.validate();
        if (errors.length) return s.log(`${errors.length} invalid cell(s)`);
        const data = grid.getSaveData();
        s.log(`would send ${data.length} row(s): ${data.map((r) => r._status).join(' ')}`);
        grid.commitChanges();
      });
      s.button(bar, 'Undo', () => grid.undo());
    }),
};
