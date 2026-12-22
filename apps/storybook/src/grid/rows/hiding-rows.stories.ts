import type { Meta, StoryObj } from '@storybook/html-vite';
import { makeOrders, mount, orderColumns, params, type Row } from '../../support';

// The guide is hiding-rows.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Rows/Hiding rows' };
export default meta;

export const Basic: StoryObj = {
  parameters: params(
    'Tick some rows and press "Hide selected": they leave the view but stay in the data. "Show all" brings them back. The log shows hiddenRowsChanged.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
        checkboxColumn: true,
        footer: true,
      });
      s.button(bar, 'Hide selected', () => grid.hideRows(grid.getSelectedNodes().map((n) => n.id)));
      s.button(bar, 'Hide rows 1–5', () => grid.hideRows([1, 2, 3, 4, 5]));
      s.button(bar, 'Show all', () => grid.showRows());
      s.button(bar, 'Count', () =>
        s.log(
          `hidden ${grid.getHiddenRows().length}, in data ${grid.getRowData().length}, shown ${grid.getDisplayedRowCount()}`,
        ),
      );
      grid.on('hiddenRowsChanged', (e) => s.log(`hiddenRowsChanged: [${e.rowIds.join(', ')}]`));
    }),
};
