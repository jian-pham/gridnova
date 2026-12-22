import type { Meta, StoryObj } from '@storybook/html-vite';
import type { ColumnDef } from 'gridnova';
import { makeOrders, money, mount, params, STATUSES, type Row, type Scope } from '../../support';

// The guide is responsive-list-view.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Layout/Responsive & list view' };
export default meta;

const rows = makeOrders(300);

const columns: ColumnDef<Row>[] = [
  { field: 'code', header: 'Order', width: 120 },
  { field: 'customer', header: 'Customer', width: 160 },
  { field: 'region', header: 'Region', width: 100, hidingPriority: 3 },
  { field: 'product', header: 'Product', width: 120, hidingPriority: 4 },
  { field: 'qty', header: 'Qty', width: 80, type: 'number', hidingPriority: 2 },
  {
    field: 'price',
    header: 'Price',
    width: 110,
    type: 'number',
    numberFormat: money,
    hidingPriority: 5,
  },
  { field: 'date', header: 'Date', width: 120, type: 'date', hidingPriority: 1 },
];

/** A box whose width the buttons change, for a grid that reacts to its own width. */
function sizedBox(s: Scope, widths: number[], start: number): HTMLElement {
  const bar = s.toolbar();
  const box = document.createElement('div');
  box.style.width = `${start}px`;
  box.style.maxWidth = '100%';
  s.root.appendChild(box);
  for (const w of widths) s.button(bar, `${w} px`, () => (box.style.width = `${w}px`));
  return box;
}

const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const statusLabel = (v: unknown) => STATUSES.find((x) => x.value === v)?.label ?? String(v);

const card = (data: Row) => ({
  html: `<div style="display:flex;flex-direction:column;gap:3px;font-size:13px"><div style="display:flex;justify-content:space-between"><b>${esc(
    data.customer,
  )}</b><span>${esc(statusLabel(data.status))}</span></div><div style="opacity:.7">${esc(data.code)} · ${esc(
    data.product,
  )} × ${esc(data.qty)} · ${esc(data.region)}</div></div>`,
});

export const Responsive: StoryObj = {
  name: 'Responsive columns',
  parameters: params(
    'responsive: true with hidingPriority. Narrow the grid with the buttons: Date hides first, then Qty, Region, …; press + on a row to see the hidden values under it. Order and Customer have no priority and stay.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const box = sizedBox(s, [900, 600, 420, 320], 600);
      const grid = s.grid<Row>(
        { columns, rowData: rows, getRowId: (r) => r.id, responsive: true },
        { parent: box },
      );
      grid.on('responsiveColumnsChanged', (e) => s.log(`hidden: ${e.hidden.join(', ') || 'none'}`));
      grid.on('rowDetailToggled', (e) => s.log(`rowDetailToggled ${e.node.id} ${e.open}`));
    }),
};

export const ListView: StoryObj = {
  name: 'List view',
  parameters: params(
    'listView without a breakpoint: every row is a card drawn by the renderer. The header is gone, so the toolbar holds the search and the Columns menu; ↑ ↓ move between cards and the checkbox column selects.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const box = document.createElement('div');
      box.style.width = '380px';
      box.style.maxWidth = '100%';
      s.root.appendChild(box);
      s.grid<Row>(
        {
          columns,
          rowData: rows,
          getRowId: (r) => r.id,
          checkboxColumn: true,
          rowSelection: 'multiple',
          toolbar: ['search', 'spacer', 'columns'],
          listView: { rowHeight: 64, renderer: ({ data }) => card(data) },
        },
        { parent: box, height: 480 },
      );
    }),
};

export const Breakpoint: StoryObj = {
  parameters: params(
    "listView.breakpoint: 600. Below 600 px wide the rows are cards, from 600 px the table. The breakpoint is the grid's own width, not the window's. The log shows listViewChanged.",
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const box = sizedBox(s, [900, 600, 420], 900);
      const grid = s.grid<Row>(
        {
          columns,
          rowData: rows,
          getRowId: (r) => r.id,
          toolbar: ['search', 'spacer', 'columns'],
          listView: { breakpoint: 600, rowHeight: 'auto', renderer: ({ data }) => card(data) },
        },
        { parent: box },
      );
      grid.on('listViewChanged', (e) => s.log(e.active ? 'cards' : 'table'));
    }),
};
