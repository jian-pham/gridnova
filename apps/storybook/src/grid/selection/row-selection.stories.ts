import type { Meta, StoryObj } from '@storybook/html-vite';
import { controlsFor, gridArgs } from '../../docs/controls';
import { makeOrders, mount, orderColumns, params, type Row } from '../../support';

// The guide is row-selection.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Selection & clipboard/Row selection' };
export default meta;

// the options on this page, as controls described from the core's comments
const tryControls = controlsFor('GridOptions', ['rowSelection', 'checkboxColumn', 'rowNumbers'], {
  args: { rowSelection: 'multiple', checkboxColumn: true },
});

export const TryIt: StoryObj = {
  name: 'Try it',
  ...tryControls,
  parameters: params(
    'Change the options in Controls and select rows: click, Ctrl+click, the check boxes, Space. The status bar counts the selected rows; the log shows selectionChanged.',
    [{ rowSelection: 'single', checkboxColumn: false, rowNumbers: true }, { rowSelection: 'none' }],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        ...gridArgs(args),
        columns: orderColumns,
        rowData: makeOrders(300),
        getRowId: (r) => r.id,
        statusBar: true,
      });
      grid.on('selectionChanged', (e) => s.log(`selectionChanged: ${e.selected.length} rows`));
    }),
};

export const Basic: StoryObj = {
  parameters: params(
    'Click a row to select it; Ctrl+click adds or removes a row. The status bar counts the selected rows; the log shows selectionChanged.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(300),
        getRowId: (r) => r.id,
        statusBar: true,
      });
      grid.on('selectionChanged', (e) => s.log(`selectionChanged: ${e.selected.length} rows`));
    }),
};

export const CheckboxColumn: StoryObj = {
  name: 'Checkbox column',
  parameters: params(
    'checkboxColumn adds a pinned column of check boxes; the header box selects every row that passes the filter. Drag down the boxes to tick many rows; Shift+click ticks from the last one clicked. A click on a cell no longer selects the row.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(300),
        getRowId: (r) => r.id,
        checkboxColumn: true,
        filterRow: true,
        statusBar: true,
      });
      grid.on('selectionChanged', (e) => s.log(`selectionChanged: ${e.selected.length} rows`));
    }),
};

export const Single: StoryObj = {
  name: 'Single row',
  parameters: params(
    'rowSelection: "single" keeps one row selected at a time, with or without the checkbox column.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(300),
        getRowId: (r) => r.id,
        rowSelection: 'single',
        checkboxColumn: true,
      });
      grid.on('selectionChanged', (e) =>
        s.log(`selected: ${e.selected.map((r) => r.code).join(', ') || 'none'}`),
      );
    }),
};

export const RowNumbers: StoryObj = {
  name: 'Row numbers',
  parameters: params(
    'rowNumbers adds a pinned column of row numbers. Clicking a number selects the whole row as a cell range, Shift+click several rows: ready to copy or clear.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(300),
        getRowId: (r) => r.id,
        rowNumbers: true,
        statusBar: true,
      });
    }),
};

export const FromCode: StoryObj = {
  name: 'From code',
  parameters: params(
    'selectRows selects rows by id, selectAll every row that passes the filter, deselectAll clears; getSelectedRows reads the selected rows. Rows 1, 3 and 5 start selected (initialState.selectedRows).',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(300),
        getRowId: (r) => r.id,
        checkboxColumn: true,
        statusBar: true,
        initialState: { selectedRows: ['1', '3', '5'] },
      });
      s.button(bar, 'Select 10–14', () => grid.selectRows([10, 11, 12, 13, 14]));
      s.button(bar, 'Unselect 3', () => grid.selectRows([3], false));
      s.button(bar, 'Select all', () => grid.selectAll());
      s.button(bar, 'Deselect all', () => grid.deselectAll());
      s.button(bar, 'Read', () => {
        const rows = grid.getSelectedRows();
        s.log(
          `${rows.length} selected: ${rows
            .slice(0, 8)
            .map((r) => r.code)
            .join(', ')}${rows.length > 8 ? ', …' : ''}`,
        );
      });
    }),
};
