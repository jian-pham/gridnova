import type { Meta, StoryObj } from '@storybook/html-vite';
import type { GridPlugin } from 'gridnova';
import { makeOrders, money, mount, params, STATUSES, type Row } from '../../support';

// The guide is custom-renderers.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Rendering/Custom renderers' };
export default meta;

const rows = makeOrders(120);
const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const statusLabel = (v: unknown) => STATUSES.find((x) => x.value === v)?.label ?? String(v);
/** Fills for white text. */
const STATUS_COLORS: Record<string, string> = {
  new: '#2563eb',
  paid: '#15803d',
  shipped: '#9333ea',
  cancelled: '#dc2626',
};
/** Text colors that read on a light and on a dark theme. */
const STATUS_TEXT: Record<string, string> = {
  new: 'light-dark(#2563eb, #60a5fa)',
  paid: 'light-dark(#15803d, #4ade80)',
  shipped: 'light-dark(#9333ea, #c084fc)',
  cancelled: 'light-dark(#dc2626, #f87171)',
};

export const Basic: StoryObj = {
  parameters: params(
    'A renderer function returns the cell content. Code returns text (never read as HTML); Status returns { html } with a colored badge, its value escaped first.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: [
          {
            field: 'code',
            header: 'Order',
            width: 140,
            renderer: (p) => `#${String(p.value).slice(3)}`,
          },
          { field: 'customer', header: 'Customer', width: 160 },
          {
            field: 'status',
            header: 'Status',
            width: 130,
            renderer: (p) => ({
              html: `<span style="padding:1px 8px;border-radius:9px;color:#fff;background:${
                STATUS_COLORS[String(p.value)] ?? '#64748b'
              }">${esc(statusLabel(p.value))}</span>`,
            }),
          },
          { field: 'price', header: 'Price', width: 110, type: 'number', numberFormat: money },
        ],
        rowData: rows,
        getRowId: (r) => r.id,
      });
    }),
};

export const DomNodes: StoryObj = {
  name: 'DOM nodes',
  parameters: params(
    'The renderer returns an element: a button that logs the row it belongs to. Listeners on the element work as usual.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: [
          { field: 'code', header: 'Order', width: 130 },
          { field: 'customer', header: 'Customer', width: 160 },
          {
            colId: 'action',
            header: 'Action',
            width: 110,
            sortable: false,
            renderer: (p) => {
              const b = document.createElement('button');
              b.type = 'button';
              b.textContent = 'Open';
              b.addEventListener('click', () => s.log(`open ${String(p.row.code)}`));
              return b;
            },
          },
        ],
        rowData: rows,
        getRowId: (r) => r.id,
      });
    }),
};

export const MountedContent: StoryObj = {
  name: 'Mounted content',
  parameters: params(
    'A renderer returns { mount(el) }: it fills the cell itself and returns a cleanup that runs when the cell goes (scroll away and back). The log counts mounts and cleanups.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      let live = 0;
      s.grid<Row>({
        columns: [
          { field: 'code', header: 'Order', width: 130 },
          {
            field: 'qty',
            header: 'Qty (meter)',
            width: 180,
            type: 'number',
            renderer: (p) => ({
              mount(el) {
                const meter = document.createElement('meter');
                meter.min = 0;
                meter.max = 20;
                meter.value = Number(p.value);
                meter.style.width = '100%';
                el.appendChild(meter);
                live++;
                return () => {
                  live--;
                };
              },
            }),
          },
          { field: 'customer', header: 'Customer', width: 160 },
        ],
        rowData: rows,
        getRowId: (r) => r.id,
      });
      s.every(2000, () => s.log(`mounted cells: ${live}`));
    }),
};

export const ClassesAndStyles: StoryObj = {
  name: 'Classes and styles',
  parameters: params(
    'cellClass and cellStyle style cells from their params; rowClass and rowStyle style whole rows. Quantities over 15 get the built-in gn-cf-strong class, Status is colored, cancelled rows are red and VIP rows italic.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: [
          { field: 'code', header: 'Order', width: 130 },
          { field: 'customer', header: 'Customer', width: 160 },
          {
            field: 'qty',
            header: 'Qty',
            width: 90,
            type: 'number',
            cellClass: (p) => (Number(p.value) > 15 ? 'gn-cf-strong' : undefined),
          },
          {
            field: 'status',
            header: 'Status',
            width: 120,
            formatter: statusLabel,
            cellStyle: (p) => ({ color: STATUS_TEXT[String(p.value)] ?? 'inherit' }),
          },
          { field: 'vip', header: 'VIP', width: 70, type: 'boolean' },
        ],
        rowData: rows,
        getRowId: (r) => r.id,
        rowClass: (node) => (node.data?.status === 'cancelled' ? 'sb-negative' : undefined),
        rowStyle: (node) => (node.data?.vip ? { fontStyle: 'italic' } : undefined),
      });
    }),
};

export const HeaderRenderer: StoryObj = {
  name: 'Header renderer',
  parameters: params(
    'headerRenderer(column) draws the header content: here the header text with a unit under it.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const withUnit = (unit: string) => (column: { header: string }) => ({
        html: `${esc(column.header)} <small style="font-weight:400">(${esc(unit)})</small>`,
      });
      s.grid<Row>({
        columns: [
          { field: 'code', header: 'Order', width: 130 },
          {
            field: 'qty',
            header: 'Qty',
            width: 110,
            type: 'number',
            headerRenderer: withUnit('pcs'),
          },
          {
            field: 'price',
            header: 'Price',
            width: 130,
            type: 'number',
            numberFormat: money,
            headerRenderer: withUnit('USD'),
          },
        ],
        rowData: rows,
        getRowId: (r) => r.id,
      });
    }),
};

const badgePlugin: GridPlugin<Row> = {
  name: 'badge',
  init(grid) {
    grid.registerRenderer('badge', (p) => ({
      html: `<b style="color:${STATUS_TEXT[String(p.value)] ?? 'inherit'}">● ${esc(
        statusLabel(p.value),
      )}</b>`,
    }));
  },
};

export const NamedRenderer: StoryObj = {
  name: 'Named renderer',
  parameters: params(
    "A plugin registers a renderer under a name with registerRenderer; columns then pick it with renderer: 'badge'.",
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        plugins: [badgePlugin],
        columns: [
          { field: 'code', header: 'Order', width: 130 },
          { field: 'customer', header: 'Customer', width: 160 },
          { field: 'status', header: 'Status', width: 140, renderer: 'badge' },
        ],
        rowData: rows,
        getRowId: (r) => r.id,
      });
    }),
};
