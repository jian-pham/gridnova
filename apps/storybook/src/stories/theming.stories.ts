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

const columns: ColumnDef<Row>[] = [
  { field: 'code', header: 'Order', width: 120, pinned: 'left' },
  { field: 'customer', header: 'Customer', width: 160 },
  { field: 'region', header: 'Region', width: 100, type: 'select', options: REGIONS },
  { field: 'product', header: 'Product', width: 120, type: 'select', options: PRODUCTS },
  { field: 'qty', header: 'Qty', width: 80, type: 'number', aggregate: 'sum' },
  { field: 'price', header: 'Price', width: 110, type: 'number', numberFormat: money },
  { field: 'status', header: 'Status', width: 110, type: 'select', options: STATUSES },
  { field: 'vip', header: 'VIP', width: 70, type: 'boolean' },
];

const meta: Meta = { title: 'Theming' };
export default meta;

interface ThemeArgs {
  dark: boolean;
  striped: boolean;
  borderless: boolean;
}

export const BuiltInThemes: StoryObj<ThemeArgs> = {
  name: 'Built-in themes',
  args: { dark: false, striped: true, borderless: false },
  parameters: describe(
    'theme takes root classes, space separated: gn-theme-dark, gn-theme-striped, gn-theme-borderless. The "Grid theme" menu in the Storybook toolbar applies one to every story.',
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const theme = [
        args.dark && 'gn-theme-dark',
        args.striped && 'gn-theme-striped',
        args.borderless && 'gn-theme-borderless',
      ]
        .filter(Boolean)
        .join(' ');
      if (args.dark) s.root.classList.add('sb-dark');
      s.grid<Row>({
        columns,
        rowData: makeOrders(300),
        getRowId: (r) => r.id,
        theme,
        editable: true,
        checkboxColumn: true,
        groupBy: ['region'],
        groupDefaultExpanded: true,
      });
    }),
};

interface VarArgs {
  accent: string;
  headerBg: string;
  fontSize: number;
  focusBorder: string;
  rangeBorder: string;
}

export const CssVariables: StoryObj<VarArgs> = {
  name: 'CSS variables',
  args: {
    accent: '#0f766e',
    headerBg: '#f0fdfa',
    fontSize: 13,
    focusBorder: '2px solid #0f766e',
    rangeBorder: '1px dashed #0f766e',
  },
  argTypes: {
    accent: { control: 'color' },
    headerBg: { control: 'color' },
    fontSize: { control: { type: 'range', min: 10, max: 20, step: 1 } },
  },
  parameters: describe(
    "Override the theme's custom properties on .gn-root or a class passed as theme: --gn-accent, --gn-header-bg, --gn-font-size, --gn-focus-border, --gn-range-border, and many more (see the theme file). Change them in Controls.",
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        columns,
        rowData: makeOrders(300),
        getRowId: (r) => r.id,
        editable: true,
        theme: 'sb-custom-theme',
      });
      const root = grid.elements.root;
      root.style.setProperty('--gn-accent', args.accent);
      root.style.setProperty('--gn-header-bg', args.headerBg);
      root.style.setProperty('--gn-font-size', `${args.fontSize}px`);
      root.style.setProperty('--gn-focus-border', args.focusBorder);
      root.style.setProperty('--gn-range-border', args.rangeBorder);
    }),
};

export const CustomIcons: StoryObj = {
  name: 'Custom icons and cell content',
  parameters: describe(
    "icons replaces the grid's icons with any SVG (drawn in the text color) or markup. Status uses a renderer returning a DOM node; Region merges equal neighbours.",
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const svg = (path: string) =>
        `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="${path}"/></svg>`;
      const colors: Record<string, string> = {
        new: '#2563eb',
        paid: '#16a34a',
        shipped: '#7c3aed',
        cancelled: '#dc2626',
      };
      s.grid<Row>({
        columns: [
          { field: 'region', header: 'Region', width: 100, merge: true },
          ...columns.filter((c) => c.field !== 'region' && c.field !== 'status'),
          {
            field: 'status',
            header: 'Status',
            width: 120,
            renderer: (p) => {
              const el = document.createElement('span');
              el.textContent = String(p.value);
              el.style.cssText = `color:#fff;background:${colors[p.value] ?? '#6b7280'};padding:1px 8px;border-radius:9px`;
              return el;
            },
          },
        ],
        rowData: makeOrders(200).sort((a, b) => a.region.localeCompare(b.region)),
        getRowId: (r) => r.id,
        groupBy: [],
        icons: {
          sort: svg('M12 19V5M5 12l7-7 7 7'),
          sortDesc: svg('M12 5v14M5 12l7 7 7-7'),
          filter: svg('M3 5h18l-7 8v6l-4-2v-4z'),
        },
      });
    }),
};

export const Accessibility: StoryObj = {
  parameters: describe(
    "The grid follows the ARIA grid pattern: role grid (treegrid when grouped), aria-rowcount / aria-colcount for the full size, aria-rowindex / aria-colindex on rows and cells, aria-activedescendant for the focused cell, aria-selected, aria-sort, aria-expanded, aria-invalid on invalid cells. Tab into the grid and use a screen reader, or inspect the DOM. The log below lists the root's ARIA attributes.",
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        columns: columns.map((c) => (c.field === 'customer' ? { ...c, required: true } : c)),
        rowData: makeOrders(200).map((r, i): Row => (i === 1 ? { ...r, customer: '' } : r)),
        getRowId: (r) => r.id,
        ariaLabel: 'Orders',
        groupBy: ['region'],
        groupDefaultExpanded: true,
        editable: true,
      });
      grid.setSortModel([{ colId: 'qty', dir: 'desc' }]);
      grid.validate({ focus: false }); // marks the blank required customer (aria-invalid)
      const aria = [...grid.elements.root.attributes]
        .filter((a) => a.name === 'role' || a.name.startsWith('aria-'))
        .map((a) => `${a.name}="${a.value}"`);
      s.log(`root: ${aria.join(' ')}`);
    }),
};
