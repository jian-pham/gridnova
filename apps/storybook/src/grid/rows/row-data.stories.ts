import type { Meta, StoryObj } from '@storybook/html-vite';
import { makeOrders, mount, orderColumns, params, type Row } from '../../support';

// The guide is row-data.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Rows/Row data & ids' };
export default meta;

export const Basic: StoryObj = {
  parameters: params('rowData is an array of plain objects; getRowId gives each row a stable id.'),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(1000),
        getRowId: (r) => r.id,
      });
    }),
};

export const RowIds: StoryObj = {
  name: 'Finding rows by id',
  parameters: params(
    'With getRowId, getNode(id) finds a row wherever it is in the sorted, filtered view. Sort first, then press the buttons.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(200),
        getRowId: (r) => r.code,
      });
      s.button(bar, "getNode('SO-000042')", () => {
        const node = grid.getNode('SO-000042');
        s.log(node ? `id ${node.id}, customer ${node.data.customer}, state ${node.state}` : 'none');
      });
      s.button(bar, "getValue('SO-000042', 'qty')", () =>
        s.log(`qty = ${String(grid.getValue('SO-000042', 'qty'))}`),
      );
      s.button(bar, 'First row shown', () => {
        const node = grid.getNodeAt(0);
        s.log(node ? `getNodeAt(0): ${node.id}` : 'no rows');
      });
    }),
};

export const SetRowData: StoryObj = {
  name: 'Replacing the data',
  parameters: params(
    'setRowData replaces every row; the sort and filters stay and apply to the new rows. The log shows rowDataChanged and what getRowData and getDisplayedRowCount return.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(50),
        getRowId: (r) => r.id,
      });
      for (const n of [10, 50, 5000])
        s.button(bar, `${n} rows`, () => grid.setRowData(makeOrders(n)));
      s.button(bar, 'Count', () =>
        s.log(
          `getRowData(): ${grid.getRowData().length}, getDisplayedRowCount(): ${grid.getDisplayedRowCount()}`,
        ),
      );
      grid.on('rowDataChanged', (e) => s.log(`rowDataChanged: ${e.rowCount} rows`));
    }),
};
