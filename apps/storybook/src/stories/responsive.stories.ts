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

const escapeHtml = (s: unknown) =>
  String(s ?? '').replace(
    /[&<>"]/g,
    (c) => `&${{ '&': 'amp', '<': 'lt', '>': 'gt', '"': 'quot' }[c]};`,
  );

export const ListView: StoryObj<ResponsiveArgs & { breakpoint: number }> = {
  name: 'List view',
  args: { width: 380, breakpoint: 600 },
  argTypes: {
    width: { control: { type: 'range', min: 280, max: 1100, step: 20 } },
    breakpoint: { control: { type: 'range', min: 0, max: 1200, step: 50 } },
  },
  parameters: describe(
    'listView: below the breakpoint each row is a card from the renderer; from the breakpoint up it is the table again (move the width control). Search, sort, the Columns menu and export stay in the toolbar; the checkbox column selects cards, ↑ ↓ move between them.',
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const box = document.createElement('div');
      box.style.width = `${args.width}px`;
      box.style.maxWidth = '100%';
      s.root.appendChild(box);
      const status = (v: string) => STATUSES.find((x) => x.value === v)?.label ?? v;
      const grid = s.grid(
        {
          columns,
          rowData: makeOrders(1000),
          getRowId: (r) => r.id,
          checkboxColumn: true,
          toolbar: ['search', 'spacer', 'columns', 'export'],
          listView: {
            breakpoint: args.breakpoint,
            rowHeight: 76,
            renderer: ({ data }) => ({
              html: `<div class="sb-card"><div class="sb-card-top"><b>${escapeHtml(data.customer)}</b><span class="sb-card-status sb-status-${escapeHtml(data.status)}">${escapeHtml(status(data.status))}</span></div><div class="sb-card-meta">${escapeHtml(data.code)} · ${escapeHtml(data.product)} × ${data.qty} · ${escapeHtml(data.region)}</div><div class="sb-card-meta">${escapeHtml(data.date)} · ${Number(data.price).toFixed(2)}</div></div>`,
            }),
          },
        },
        { parent: box, height: 520 },
      );
      grid.setSortModel([{ colId: 'customer', dir: 'asc' }]);
      grid.on('listViewChanged', (e) => s.log(e.active ? 'cards' : 'table'));
    }),
};
