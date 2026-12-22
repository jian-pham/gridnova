import type { Meta, StoryObj } from '@storybook/html-vite';
import type { ColumnDef } from 'gridnova';
import { controlsFor, gridArgs } from '../../docs/controls';
import { makeOrders, mount, orderColumns, params, type Row } from '../../support';

// The guide is fill-handle.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Selection & clipboard/Fill handle' };
export default meta;

/** A few rows with a series started in each column, and empty rows below to fill. */
function seriesRows(): Row[] {
  const start: Row[] = [
    { id: 1, item: 'Item 1', step: 10, date: '2026-01-05', region: 'North' },
    { id: 2, item: 'Item 2', step: 20, date: '2026-01-12', region: 'South' },
  ];
  const empty = Array.from({ length: 18 }, (_, i) => ({
    id: i + 3,
    item: null,
    step: null,
    date: null,
    region: null,
  }));
  return [...start, ...empty];
}

const seriesColumns: ColumnDef<Row>[] = [
  { field: 'item', header: 'Item', width: 140 },
  { field: 'step', header: 'Step', width: 100, type: 'number' },
  { field: 'date', header: 'Week', width: 130, type: 'date' },
  { field: 'region', header: 'Region', width: 120 },
];

// the options on this page, as controls described from the core's comments
const tryControls = controlsFor('GridOptions', ['fillHandle', 'enableRangeSelection', 'editable'], {
  args: { editable: true },
});

export const TryIt: StoryObj = {
  name: 'Try it',
  ...tryControls,
  parameters: params(
    'Change the options in Controls. The first two rows are selected: drag the square at the corner of the range down to continue the series. The log shows fill.',
    [{ fillHandle: false }, { enableRangeSelection: false, editable: false }],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        ...gridArgs(args),
        columns: seriesColumns,
        rowData: seriesRows(),
        getRowId: (r) => r.id,
        rowSelection: 'none',
      });
      grid.setSelectedRange({ startRow: 0, endRow: 1, startCol: 0, endCol: 3 });
      grid.on('fill', (e) => s.log(`fill: ${e.changes.length} cells changed`));
    }),
};

export const Basic: StoryObj = {
  parameters: params(
    'Select a range and drag the small square at its corner down, up, left or right: the values are copied, or a series is continued. One undo step (Ctrl+Z).',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
        editable: true,
        rowSelection: 'none',
      });
    }),
};

export const Series: StoryObj = {
  parameters: params(
    'Select the first two rows and drag the handle down: "Item 1, Item 2" continues as Item 3, 4…, Step by 10, Week by 7 days; Region (plain text) repeats North, South. Hold Ctrl while dragging to copy instead.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        columns: seriesColumns,
        rowData: seriesRows(),
        getRowId: (r) => r.id,
        editable: true,
        rowSelection: 'none',
      });
      grid.setSelectedRange({ startRow: 0, endRow: 1, startCol: 0, endCol: 3 });
    }),
};

export const FromCode: StoryObj = {
  name: 'From code',
  parameters: params(
    'The buttons run the same fills on the selected range without a drag: fillSeries continues the leading rows into the rest, fillDown copies the top row, fillRight the left column.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: seriesColumns,
        rowData: seriesRows(),
        getRowId: (r) => r.id,
        editable: true,
        rowSelection: 'none',
      });
      const select = () =>
        grid.setSelectedRange({ startRow: 0, endRow: 9, startCol: 0, endCol: 3 });
      select();
      s.button(bar, 'Select rows 1–10', select);
      s.button(bar, 'Fill series', () => s.log(`fillSeries → ${grid.fillSeries()}`));
      s.button(bar, 'Fill down', () => s.log(`fillDown → ${grid.fillDown()}`));
      s.button(bar, 'Fill right', () => s.log(`fillRight → ${grid.fillRight()}`));
      s.button(bar, 'Undo', () => grid.undo());
    }),
};

export const Events: StoryObj = {
  parameters: params(
    'beforeFill is cancelable: fills into Price are refused here, and e.invert switches between copy and series as Ctrl does. fill reports the changed cells.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
        editable: true,
        rowSelection: 'none',
      });
      const priceCol = orderColumns.findIndex((c) => 'field' in c && c.field === 'price');
      grid.on('beforeFill', (e) => {
        if (e.target.startCol <= priceCol && e.target.endCol >= priceCol) {
          e.cancel();
          s.log('beforeFill: Price cannot be filled');
          return;
        }
        s.log(
          `beforeFill ${JSON.stringify(e.source)} → ${JSON.stringify(e.target)}, invert ${e.invert}`,
        );
      });
      grid.on('fill', (e) => s.log(`fill: ${e.changes.length} cells changed`));
    }),
};

export const TurnedOff: StoryObj = {
  name: 'Turned off',
  parameters: params(
    'fillHandle: false hides the square; the cells stay editable and the fill methods still work.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
        editable: true,
        rowSelection: 'none',
        fillHandle: false,
      });
    }),
};
