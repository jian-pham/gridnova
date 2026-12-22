import type { Meta, StoryObj } from '@storybook/html-vite';
import { controlsFor, gridArgs } from '../../docs/controls';
import { makeOrders, mount, orderColumns, params, type Row } from '../../support';

// The guide is cell-range-selection.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Selection & clipboard/Cell & range selection' };
export default meta;

// the options on this page, as controls described from the core's comments
const tryControls = controlsFor(
  'GridOptions',
  ['enableRangeSelection', 'rowSelection', 'statusBar'],
  { args: { rowSelection: 'none', statusBar: true } },
);

export const TryIt: StoryObj = {
  name: 'Try it',
  ...tryControls,
  parameters: params(
    'Change the options in Controls, then drag over cells or use Shift+arrows. The log shows rangeChanged.',
    [{ enableRangeSelection: false, rowSelection: 'multiple', statusBar: false }],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        ...gridArgs(args),
        columns: orderColumns,
        rowData: makeOrders(300),
        getRowId: (r) => r.id,
      });
      grid.on('rangeChanged', (e) => s.log(`rangeChanged ${JSON.stringify(e.range)}`));
    }),
};

export const Basic: StoryObj = {
  parameters: params(
    'Drag over cells, Shift+click or Shift+arrows to select a range; Ctrl+A selects everything. Select numbers: the status bar shows their average, count and sum.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(300),
        getRowId: (r) => r.id,
        rowSelection: 'none',
        statusBar: { aggregates: ['count', 'sum', 'avg', 'min', 'max'] },
      });
    }),
};

export const FromCode: StoryObj = {
  name: 'From code',
  parameters: params(
    'setSelectedRange selects by row and column index (columns as shown), setFocusedCell moves the focus, getSelectedRange and getFocusedCell read them back.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(300),
        getRowId: (r) => r.id,
        rowSelection: 'none',
      });
      s.button(bar, 'Rows 2–6, Qty to Price', () =>
        grid.setSelectedRange({ startRow: 2, endRow: 6, startCol: 4, endCol: 5 }),
      );
      s.button(bar, 'Focus row 10, Customer', () => grid.setFocusedCell(10, 'customer'));
      s.button(bar, 'Clear range', () => grid.setSelectedRange(null));
      s.button(bar, 'Read', () =>
        s.log(
          `range ${JSON.stringify(grid.getSelectedRange())}, focus ${JSON.stringify(grid.getFocusedCell())}`,
        ),
      );
    }),
};

export const Summary: StoryObj = {
  name: 'Range summary',
  parameters: params(
    'getRangeSummary gives the count, sum, average, min and max of a range, for a display of your own. The log updates on rangeChanged.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(300),
        getRowId: (r) => r.id,
        rowSelection: 'none',
      });
      grid.on('rangeChanged', (e) => {
        if (!e.range) return s.log('no range');
        const m = grid.getRangeSummary();
        s.log(
          `${m.cells} cells, ${m.count} not blank, ${m.numbers} numbers: sum ${m.sum.toFixed(2)}, avg ${m.avg?.toFixed(2) ?? '-'}, min ${m.min ?? '-'}, max ${m.max ?? '-'}`,
        );
      });
      grid.setSelectedRange({ startRow: 0, endRow: 9, startCol: 4, endCol: 4 });
    }),
};

export const Events: StoryObj = {
  parameters: params(
    'focusChanged fires when the focused cell moves, rangeChanged when the range changes. Both fire only on a real change.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(300),
        getRowId: (r) => r.id,
        rowSelection: 'none',
      });
      grid.on('focusChanged', (e) => s.log(`focusChanged ${JSON.stringify(e.position)}`));
      grid.on('rangeChanged', (e) => s.log(`rangeChanged ${JSON.stringify(e.range)}`));
    }),
};

export const SingleCell: StoryObj = {
  name: 'Single cell only',
  parameters: params(
    'enableRangeSelection: false: a click focuses one cell, dragging and Shift do not grow a range, and Ctrl+A does not select the sheet.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(300),
        getRowId: (r) => r.id,
        rowSelection: 'none',
        enableRangeSelection: false,
      });
    }),
};
