import type { Meta, StoryObj } from '@storybook/html-vite';
import { argsWith, controlsFor, gridArgs, mergeControls } from '../../docs/controls';
import { makeOrders, money, mount, params, type Row } from '../../support';

// The guide is tooltips.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Rendering/Tooltips' };
export default meta;

const rows = makeOrders(100).map((r) => ({
  ...r,
  remark: `Deliver to the ${r.region.toLowerCase()} warehouse, gate ${1 + (r.id % 6)}, between 8:00 and 17:00; call the customer first.`,
}));

// the options on this page, as controls described from the core's comments
const tryControls = mergeControls(
  controlsFor('GridOptions', ['tooltipDelay'], { args: { tooltipDelay: 500 } }),
  controlsFor('ColumnDef', ['tooltip', 'headerTooltip'], {
    prefix: 'remark.',
    category: 'Remark column',
    args: { 'remark.tooltip': 'overflow', 'remark.headerTooltip': 'Delivery instructions' },
  }),
);
// `tooltip` is `boolean | 'overflow' | function`: pick one of the first three here
tryControls.argTypes['remark.tooltip'] = {
  ...tryControls.argTypes['remark.tooltip'],
  control: { type: 'select' },
  options: ['overflow', 'true', 'false'],
};
const tooltipArg = (v: unknown) => (v === 'true' ? true : v === 'false' ? false : v);

export const TryIt: StoryObj = {
  name: 'Try it',
  ...tryControls,
  parameters: params(
    "Change the options in Controls. tooltip on Remark: 'overflow' shows the text only when it is cut off, true always, false never. Hover the Remark header for its headerTooltip.",
    [{ 'remark.tooltip': 'true', tooltipDelay: 0 }],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const remark = argsWith(args, 'remark.');
      s.grid<Row>({
        ...gridArgs(args),
        columns: [
          { field: 'code', header: 'Order', width: 120 },
          { field: 'customer', header: 'Customer', width: 120 },
          {
            field: 'remark',
            header: 'Remark',
            width: 260,
            ...remark,
            tooltip: tooltipArg(remark.tooltip) as boolean | 'overflow',
          },
        ],
        rowData: rows,
        getRowId: (r) => r.id,
      });
    }),
};

export const Basic: StoryObj = {
  parameters: params(
    "tooltip: 'overflow' on every column (through defaultColumn): hover a cut-off Remark to read it whole. Short cells show no tooltip.",
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        defaultColumn: { tooltip: 'overflow' },
        columns: [
          { field: 'code', header: 'Order', width: 120 },
          { field: 'customer', header: 'Customer', width: 100 },
          { field: 'remark', header: 'Remark', width: 260 },
        ],
        rowData: rows,
        getRowId: (r) => r.id,
      });
    }),
};

export const TooltipFunction: StoryObj = {
  name: 'Tooltip function',
  parameters: params(
    'tooltip(params) returns the text: Total explains how it was computed. tooltip: true on Customer always shows the cell text.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: [
          { field: 'code', header: 'Order', width: 120 },
          { field: 'customer', header: 'Customer', width: 160, tooltip: true },
          {
            colId: 'total',
            header: 'Total',
            width: 130,
            type: 'number',
            numberFormat: money,
            valueGetter: (r) => r.qty * r.price,
            tooltip: (p) => `${String(p.row.qty)} × ${Number(p.row.price).toFixed(2)}`,
          },
        ],
        rowData: rows,
        getRowId: (r) => r.id,
      });
    }),
};

export const HeaderTooltips: StoryObj = {
  name: 'Header tooltips',
  parameters: params(
    'headerTooltip explains a header. A header without one shows its text when the text is cut off (the narrow "Quantity ordered").',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: [
          { field: 'code', header: 'Order', width: 120, headerTooltip: 'Sales order number' },
          { field: 'qty', header: 'Quantity ordered', width: 70, type: 'number' },
          {
            field: 'price',
            header: 'Price',
            width: 110,
            type: 'number',
            numberFormat: money,
            headerTooltip: 'Unit price, before tax',
          },
        ],
        rowData: rows,
        getRowId: (r) => r.id,
      });
    }),
};

export const Delay: StoryObj = {
  parameters: params(
    'tooltipDelay: 0 shows tooltips at once (the default is 500 ms). Once one shows, the next cell shows its own at once anyway.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        tooltipDelay: 0,
        defaultColumn: { tooltip: true },
        columns: [
          { field: 'code', header: 'Order', width: 120 },
          { field: 'customer', header: 'Customer', width: 160 },
          { field: 'region', header: 'Region', width: 110 },
        ],
        rowData: rows,
        getRowId: (r) => r.id,
      });
    }),
};
