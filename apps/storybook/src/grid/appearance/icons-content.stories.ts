import type { Meta, StoryObj } from '@storybook/html-vite';
import type { ColumnDef } from 'gridnova';
import { REQUIRED_ICONS } from '../../docs/requiredIcon';
import { makeOrders, mount, orderColumns, params, STATUSES, type Row } from '../../support';

// The guide is icons-content.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Appearance/Icons & custom content' };
export default meta;

const svg = (path: string) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="${path}"/></svg>`;

export const Basic: StoryObj = {
  name: 'Custom icons',
  parameters: params(
    "icons replaces the sort, filter, check and required icons with SVG markup of your own; SVG takes the theme's text color. Sort a column and open a filter to see them.",
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: orderColumns.map((c) => (c.field === 'customer' ? { ...c, required: true } : c)),
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
        checkboxColumn: true,
        rowSelection: 'multiple',
        icons: {
          sort: svg('M12 19V5M5 12l7-7 7 7'),
          sortDesc: svg('M12 5v14M5 12l7 7 7-7'),
          filter: svg('M3 5h18l-7 8v6l-4-2v-4z'),
          check: svg('M5 12l5 5L20 7'),
          required: svg('M12 4v16M5 8l14 8M19 8L5 16'),
        },
      });
    }),
};

export const RequiredIcon: StoryObj = {
  name: 'Required icon in the header',
  parameters: params(
    'icons.required is the mark in the header of a column with required: true, here Customer and Qty. One grid for each kind: the * of the grid, an SVG in the color of the mark, and markup.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const cols = s.columns();
      for (const [name, required] of Object.entries(REQUIRED_ICONS)) {
        const box = document.createElement('div');
        const title = document.createElement('p');
        title.textContent = name;
        box.append(title);
        cols.append(box);
        s.grid<Row>(
          {
            columns: [
              { field: 'code', header: 'Order', width: 110, editable: false },
              { field: 'customer', header: 'Customer', width: 130, required: true },
              { field: 'qty', header: 'Qty', width: 80, type: 'number', required: true },
            ],
            rowData: makeOrders(5),
            getRowId: (r) => r.id,
            editable: true,
            icons: required ? { required } : {},
          },
          { parent: box, height: 230 },
        );
      }
    }),
};

export const IconFont: StoryObj = {
  name: 'Markup and functions',
  parameters: params(
    'Markup that is not SVG is used as it is (a text arrow here, an icon font in an app): the group rows open with ▸. A function is called for each use: it draws the picture of the empty grid on the right.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const cols = s.columns();
      s.grid<Row>(
        {
          columns: orderColumns.slice(0, 5),
          rowData: makeOrders(40),
          getRowId: (r) => r.id,
          groupBy: ['region'],
          icons: { toggle: '<span aria-hidden="true">▸</span>' },
        },
        { parent: cols, height: 260 },
      );
      s.grid<Row>(
        {
          columns: orderColumns.slice(0, 4),
          rowData: [],
          getRowId: (r) => r.id,
          icons: {
            empty: () => {
              const el = document.createElement('span');
              el.textContent = '📭';
              el.style.fontSize = '32px';
              return el;
            },
          },
        },
        { parent: cols, height: 260 },
      );
    }),
};

const colors: Record<string, string> = {
  new: '#2563eb',
  paid: '#15803d',
  shipped: '#7c3aed',
  cancelled: '#dc2626',
};
const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export const Renderers: StoryObj = {
  name: 'Cell renderers',
  parameters: params(
    'A renderer returns text (never parsed as HTML), a DOM node, or { html }. Status is a DOM node, Customer is { html } with the value escaped, VIP is text.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const columns: ColumnDef<Row>[] = [
        { field: 'code', header: 'Order', width: 120 },
        {
          field: 'customer',
          header: 'Customer',
          width: 180,
          renderer: (p) => ({ html: `<b>${esc(p.value)}</b>` }),
        },
        {
          field: 'status',
          header: 'Status',
          width: 120,
          renderer: (p) => {
            const el = document.createElement('span');
            el.textContent = STATUSES.find((x) => x.value === p.value)?.label ?? String(p.value);
            el.style.cssText = `color:#fff;background:${colors[String(p.value)] ?? '#6b7280'};padding:1px 8px;border-radius:9px`;
            return el;
          },
        },
        { field: 'vip', header: 'VIP', width: 70, renderer: (p) => (p.value ? '★' : '') },
        { field: 'qty', header: 'Qty', width: 80, type: 'number' },
      ];
      s.grid<Row>({ columns, rowData: makeOrders(100), getRowId: (r) => r.id });
    }),
};
