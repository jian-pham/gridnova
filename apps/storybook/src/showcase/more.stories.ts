import type { Meta, StoryObj } from '@storybook/html-vite';
import type { ColumnDef, GridApi, PresenceUser } from 'gridnova';
import { ruleAssistant } from '../demos/ask-assistant';
import { connect } from '../demos/collaboration';
import { PACKAGES } from '../demos/packages';
import {
  makeOrders,
  money,
  mount,
  orderColumns,
  params,
  PRODUCTS,
  REGIONS,
  type Row,
} from '../support';

// the id keeps the story ids (and the e2e tests' URLs) from before the docs moved
const meta: Meta = { title: 'Showcase/More', id: 'more', tags: ['autodocs'] };
export default meta;

// ------------------------------------------------------------------ theming

interface ThemeArgs {
  accent: string;
  headerBg: string;
  fontSize: number;
  focusBorder: string;
  rangeBorder: string;
  customIcons: boolean;
}

export const Theming: StoryObj<ThemeArgs> = {
  args: {
    accent: '#988149',
    headerBg: '#f0fdfa',
    fontSize: 13,
    focusBorder: '2px solid #0f766e',
    rangeBorder: '1px dashed #0f766e',
    customIcons: true,
  },
  argTypes: {
    accent: { control: 'color' },
    headerBg: { control: 'color' },
    fontSize: { control: { type: 'range', min: 10, max: 20, step: 1 } },
  },
  parameters: params(
    "The built-in themes (gn-theme-dark, gn-theme-striped, gn-theme-borderless) and the presets (Ledger, Paper and Ticker from gridnova/themes/*.css, each with its dark variant), the language and the direction are in the Storybook toolbar and apply to every story. Here: the theme's custom properties (--gn-accent, --gn-header-bg, --gn-font-size, --gn-focus-border, --gn-range-border and more) from Controls; icons replaced by any SVG; Status drawn by a renderer returning a DOM node; Region merging equal neighbours. The grid follows the ARIA grid pattern (aria-rowcount, aria-rowindex, aria-activedescendant, aria-sort, aria-invalid on the blank required customer…): the log lists the root's attributes.",
    [{ customIcons: false, fontSize: 18 }],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const svg = (path: string) =>
        `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="${path}"/></svg>`;
      const colors: Record<string, string> = {
        new: '#2563eb',
        paid: '#15803d', // white on it keeps 4.5:1
        shipped: '#7c3aed',
        cancelled: '#dc2626',
      };
      const columns: ColumnDef<Row>[] = [
        { field: 'region', header: 'Region', width: 100, merge: true, pinned: 'left' },
        ...orderColumns
          .filter((c) => 'field' in c && !['region', 'status', 'date'].includes(String(c.field)))
          .map((c) => ('field' in c && c.field === 'customer' ? { ...c, required: true } : c)),
        {
          field: 'status',
          header: 'Status',
          width: 120,
          renderer: (p) => {
            const el = document.createElement('span');
            el.textContent = String(p.value);
            el.style.cssText = `color:#fff;background:${colors[String(p.value)] ?? '#6b7280'};padding:1px 8px;border-radius:9px`;
            return el;
          },
        },
      ];
      const grid = s.grid<Row>({
        columns,
        rowData: makeOrders(200)
          .sort((a, b) => a.region.localeCompare(b.region))
          .map((r, i): Row => (i === 1 ? { ...r, customer: '' } : r)),
        getRowId: (r) => r.id,
        ariaLabel: 'Orders',
        editable: true,
        checkboxColumn: true,
        theme: 'sb-custom-theme',
        icons: args.customIcons
          ? {
              sort: svg('M12 19V5M5 12l7-7 7 7'),
              sortDesc: svg('M12 5v14M5 12l7 7 7-7'),
              filter: svg('M3 5h18l-7 8v6l-4-2v-4z'),
            }
          : undefined,
      });
      const root = grid.elements.root;
      root.style.setProperty('--gn-accent', args.accent);
      root.style.setProperty('--gn-header-bg', args.headerBg);
      root.style.setProperty('--gn-font-size', `${args.fontSize}px`);
      root.style.setProperty('--gn-focus-border', args.focusBorder);
      root.style.setProperty('--gn-range-border', args.rangeBorder);
      grid.validate({ focus: false }); // marks the blank required customer (aria-invalid)
      const aria = [...root.attributes]
        .filter((a) => a.name === 'role' || a.name.startsWith('aria-'))
        .map((a) => `${a.name}="${a.value}"`);
      s.log(`root: ${aria.join(' ')}`);
    }),
};

// ------------------------------------------------------------------ collaboration

const collabColumns: ColumnDef<Row>[] = [
  { field: 'code', header: 'Order', width: 110, editable: false },
  { field: 'customer', header: 'Customer', width: 150 },
  { field: 'region', header: 'Region', width: 90, type: 'select', options: REGIONS },
  { field: 'product', header: 'Product', width: 110, type: 'select', options: PRODUCTS },
  { field: 'qty', header: 'Qty', width: 70, type: 'number', aggregate: 'sum' },
  { field: 'price', header: 'Price', width: 100, type: 'number', numberFormat: money },
];

export const Collaboration: StoryObj<{ mode: 'two grids' | 'from code'; channel: string }> = {
  args: { mode: 'two grids', channel: 'gridnova-storybook-collab' },
  argTypes: {
    mode: { control: 'inline-radio', options: ['two grids', 'from code'] },
    channel: { if: { arg: 'mode', eq: 'two grids' } },
  },
  parameters: params(
    'Two grids: Ann (left) and Bob (right) edit the same rows. Each grid sends its edits and focused cell over a BroadcastChannel; the other applies them with applyRemoteChanges and shows the person with setPresence. Leave an edit unsaved in one grid and change the same cell in the other: it is marked as a conflict. Open the story in a second tab to sync across tabs. "From code": setPresence draws people on cells (dashed while editing) or whole rows.',
    [{ mode: 'from code' }],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      if (args.mode === 'from code') {
        const bar = s.toolbar();
        const grid = s.grid<Row>({
          columns: collabColumns,
          rowData: makeOrders(100),
          getRowId: (r) => r.id,
          editable: true,
        });
        const users: PresenceUser[] = [
          { id: 'chi', name: 'Chi', rowId: 2, colId: 'qty' },
          {
            id: 'dung',
            name: 'Dung',
            color: '#16a34a',
            rowId: 4,
            colId: 'customer',
            editing: true,
          },
          { id: 'ha', name: 'Ha', color: '#ea580c', rowId: 6 },
        ];
        grid.setPresence(users);
        let row = 2;
        s.button(bar, 'Move Chi down', () => {
          row = (row % 20) + 1;
          users[0] = { ...users[0]!, rowId: row };
          grid.setPresence(users);
        });
        s.button(bar, 'Clear', () => grid.setPresence([]));
        s.button(bar, 'Restore', () => grid.setPresence(users));
        return;
      }
      const cols = s.columns();
      const make = () =>
        s.grid<Row>(
          {
            columns: collabColumns,
            rowData: makeOrders(200),
            getRowId: (r) => r.id,
            editable: true,
            statusColumn: true,
          },
          { parent: cols, height: 400 },
        );
      const ann = make();
      const bob = make();
      connect(s, ann, { id: 'ann', name: 'Ann', color: '#2563eb' }, args.channel);
      connect(s, bob, { id: 'bob', name: 'Bob', color: '#db2777' }, args.channel);
    }),
};

// ------------------------------------------------------------------ ask the grid

export const AskTheGrid: StoryObj = {
  name: 'Ask the grid',
  parameters: params(
    'queryAssistant turns a question into sort, filters, grouping and pivot; the grid checks the answer (unknown columns are rejected) and applies it as one undo step. Try "paid laptop orders with qty over 10, largest price first", "group by region", "pivot qty by region and product", "sort by column foo" (rejected) or "reset". This demo assistant is a few rules; an app calls its own language model.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: orderColumns.filter((c) => !('field' in c) || c.field !== 'vip'),
        rowData: makeOrders(2000),
        getRowId: (r) => r.id,
        queryAssistant: ruleAssistant,
        statusBar: true,
      });
      grid.on('queryAnswered', (e) =>
        s.log(
          e.applied
            ? `"${e.question}" → ${JSON.stringify({ ...e.query, message: undefined })}`
            : `"${e.question}" rejected: ${e.errors.join('; ')}`,
        ),
      );
      for (const question of [
        'paid orders with qty over 15, newest first',
        'group by region',
        'pivot qty by region and product',
        'reset',
      ])
        s.button(bar, question, () => void grid.ask(question));
      s.button(bar, 'Undo', () => grid.undo());
    }),
};

// ------------------------------------------------------------------ date tree filter

export const DateTreeFilter: StoryObj = {
  name: 'Date tree filter',
  parameters: params(
    'filterTree lists a date column\'s values in the filter popup as years → months → days, with tri-state check marks. Open the Date filter: ↑ ↓ move, → opens, ← closes, Space ticks; type "march" or "2025" to search. The filter stays an `in` list of dates.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: orderColumns,
        // orders over three years
        rowData: makeOrders(600).map((r) => ({
          ...r,
          date: `${2024 + (r.id % 3)}${String(r.date).slice(4)}`,
        })),
        getRowId: (r) => r.id,
        filterTree: true,
      });
    }),
};

// ------------------------------------------------------------------ status bar panels

export const StatusBarPanels: StoryObj = {
  name: 'Status bar panels',
  parameters: params(
    'statusBar.panels orders the built-in panels (rows, selected, aggregates) and adds panels of the app: an unsaved-changes note that updates with the data, and a version on the right. Edit a cell, select rows or a range of numbers.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const changes = (api: GridApi<Row>) => {
        const n = api.getChanges().changed.length;
        return n ? `${n} unsaved` : 'All saved';
      };
      s.grid<Row>({
        columns: orderColumns.map((c) => ({ ...c, editable: true })),
        rowData: makeOrders(200),
        getRowId: (r) => r.id,
        rowSelection: 'multiple',
        checkboxColumn: true,
        statusBar: {
          aggregates: ['sum', 'avg', 'max'],
          panels: [
            'rows',
            'selected',
            { id: 'changes', render: changes, update: changes },
            'aggregates',
            { id: 'version', align: 'right', render: () => 'v2.4' },
          ],
        },
      });
    }),
};

// ------------------------------------------------------------------ frameworks

export const Frameworks: StoryObj = {
  parameters: params(
    "The stories use the framework-free core (@storybook/html-vite), so they show what every wrapper renders. The wrappers pass options and events through and add components in cells; see each package's README for its API. They have no stories of their own: their behaviour is covered by their unit tests.",
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>(
        {
          columns: [
            { field: 'pkg', header: 'Package', width: 160, pinned: 'left' },
            { field: 'what', header: 'What', width: 420, wrapText: true, autoHeight: true },
            { field: 'usage', header: 'Usage', flex: 1, minWidth: 280, tooltip: 'overflow' },
          ],
          rowData: PACKAGES,
          getRowId: (r) => r.id,
          ariaLabel: 'Framework packages',
        },
        { height: 300 },
      );
    }),
};
