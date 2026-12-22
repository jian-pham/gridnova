import type { Meta, StoryObj } from '@storybook/html-vite';
import { argsWith, controlsFor, mergeControls } from '../../docs/controls';
import { makeOrders, mount, orderColumns, params, type Row } from '../../support';

// The guide is status-bar.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Layout/Status bar' };
export default meta;

const rows = makeOrders(1200);

// the options on this page, as controls described from the core's comments
const tryControls = mergeControls(
  controlsFor('GridOptions', ['statusBar', 'rowSelection'], {
    args: { statusBar: true, rowSelection: 'multiple' },
  }),
  controlsFor('StatusBarOptions', ['rows'], {
    prefix: 'statusBar.',
    category: 'StatusBarOptions',
    args: { 'statusBar.rows': true },
  }),
);

export const TryIt: StoryObj = {
  name: 'Try it',
  ...tryControls,
  parameters: params(
    'Change the options in Controls. Qty and Price of the first rows are selected to start: the right side shows their numbers. Select rows with the checkboxes to see "· n selected".',
    [{ statusBar: false }, { 'statusBar.rows': false, rowSelection: 'single' }],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: rows,
        getRowId: (r) => r.id,
        checkboxColumn: true,
        rowSelection: args.rowSelection as 'none' | 'single' | 'multiple',
        statusBar: args.statusBar ? argsWith(args, 'statusBar.') : false,
      });
      grid.setSelectedRange({ startRow: 0, endRow: 5, startCol: 4, endCol: 5 });
    }),
};

export const Basic: StoryObj = {
  parameters: params(
    'statusBar: true. The left shows the row count (and the selected rows); select two or more cells (Qty and Price are selected to start) and the right shows their average, count and sum.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: rows,
        getRowId: (r) => r.id,
        checkboxColumn: true,
        rowSelection: 'multiple',
        statusBar: true,
      });
      grid.setSelectedRange({ startRow: 0, endRow: 5, startCol: 4, endCol: 5 });
    }),
};

export const Aggregates: StoryObj = {
  parameters: params(
    'aggregates picks the numbers shown for a selected range, in order: here count, sum, min and max. Select some cells to see them.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: rows,
        getRowId: (r) => r.id,
        statusBar: { aggregates: ['count', 'sum', 'min', 'max'] },
      });
      grid.setSelectedRange({ startRow: 0, endRow: 9, startCol: 4, endCol: 4 });
    }),
};

export const Panels: StoryObj = {
  name: 'Panels of your own',
  parameters: params(
    'panels picks the built-in panels and adds your own: a saved / unsaved panel that updates on every edit, the total quantity of the rows shown, and a version on the right.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: orderColumns,
        rowData: rows,
        getRowId: (r) => r.id,
        editable: true,
        statusBar: {
          aggregates: ['sum', 'avg'],
          panels: [
            'rows',
            {
              id: 'saved',
              render: (api) => (api.hasChanges() ? 'Unsaved changes' : 'Saved'),
              update: (api) => (api.hasChanges() ? 'Unsaved changes' : 'Saved'),
            },
            {
              id: 'qty',
              render: () => '',
              update: (api) =>
                `Qty shown: ${api.getDisplayedRows().reduce((n, r) => n + Number(r.qty), 0)}`,
            },
            { id: 'version', align: 'right', render: () => ({ html: '<small>v2.4</small>' }) },
            'aggregates',
          ],
        },
      });
    }),
};

export const MovePanels: StoryObj = {
  name: 'Move built-in panels',
  parameters: params(
    "A built-in id with an align and no render moves that panel: the range numbers on the left, the row count on the right. 'selected' is left out.",
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: rows,
        getRowId: (r) => r.id,
        statusBar: {
          panels: [
            { id: 'aggregates', align: 'left' },
            { id: 'rows', align: 'right' },
          ],
        },
      });
      grid.setSelectedRange({ startRow: 0, endRow: 4, startCol: 4, endCol: 5 });
    }),
};
