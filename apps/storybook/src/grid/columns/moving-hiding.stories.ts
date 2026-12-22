import type { Meta, StoryObj } from '@storybook/html-vite';
import { argsWith, controlsFor, gridArgs, mergeControls } from '../../docs/controls';
import { makeOrders, mount, orderColumns, params, type Row } from '../../support';

// The guide is moving-hiding.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Columns/Moving & hiding columns' };
export default meta;

// the options on this page, as controls described from the core's comments
const tryControls = mergeControls(
  controlsFor('GridOptions', ['sidePanel', 'toolbar']),
  controlsFor('ColumnDef', ['hidden', 'movable'], { prefix: 'region.', category: 'Region column' }),
);

export const TryIt: StoryObj = {
  name: 'Try it',
  ...tryControls,
  parameters: params(
    "Change the options in Controls. Drag headers to move columns; the Columns side panel and the toolbar's Columns menu show and hide them. The log shows columnMoved and columnVisible.",
    [{ sidePanel: true, toolbar: true, 'region.hidden': true, 'region.movable': false }],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const region = argsWith(args, 'region.');
      const grid = s.grid<Row>({
        ...gridArgs(args),
        columns: orderColumns.map((c) =>
          'field' in c && c.field === 'region' ? { ...c, ...region } : c,
        ),
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
      });
      grid.on('columnMoved', (e) => s.log(`columnMoved ${e.colId} → ${e.toIndex}`));
      grid.on('columnVisible', (e) => s.log(`columnVisible ${e.colId} → ${e.visible}`));
    }),
};

export const Basic: StoryObj = {
  parameters: params(
    'Drag a header to move its column; a line shows where it lands. Order cannot be moved (movable: false). The log shows columnMoved.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        columns: orderColumns.map((c) =>
          'field' in c && c.field === 'code' ? { ...c, movable: false } : c,
        ),
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
      });
      grid.on('columnMoved', (e) => s.log(`columnMoved ${e.colId} → ${e.toIndex}`));
    }),
};

export const Hidden: StoryObj = {
  name: 'Hidden columns',
  parameters: params(
    'Date and VIP start hidden (hidden: true). Right-click a header: Hide takes that column away, and the Columns submenu shows or hides any column.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        columns: orderColumns.map((c) =>
          'field' in c && (c.field === 'date' || c.field === 'vip') ? { ...c, hidden: true } : c,
        ),
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
      });
      grid.on('columnVisible', (e) => s.log(`columnVisible ${e.colId} → ${e.visible}`));
    }),
};

export const FromCode: StoryObj = {
  name: 'From code',
  parameters: params(
    'moveColumn moves a column to a place in display order; setColumnVisible shows or hides it. The log shows the events.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
      });
      s.button(bar, 'Price first', () => grid.moveColumn('price', 0));
      s.button(bar, 'Customer last', () =>
        grid.moveColumn('customer', grid.getColumns().filter((c) => !c.hidden).length - 1),
      );
      s.button(bar, 'Hide Region', () => grid.setColumnVisible('region', false));
      s.button(bar, 'Show Region', () => grid.setColumnVisible('region', true));
      grid.on('columnMoved', (e) => s.log(`columnMoved ${e.colId} → ${e.toIndex}`));
      grid.on('columnVisible', (e) => s.log(`columnVisible ${e.colId} → ${e.visible}`));
    }),
};

export const CancelMove: StoryObj = {
  name: 'Refusing a move',
  parameters: params(
    'beforeColumnMove is cancelable: here no column may move into the first place, so Order stays first.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
      });
      grid.on('beforeColumnMove', (e) => {
        if (e.toIndex === 0) {
          e.cancel();
          s.log(`beforeColumnMove: ${e.colId} to the first place refused`);
        }
      });
    }),
};

export const ColumnsPanel: StoryObj = {
  name: 'Columns panel and toolbar',
  parameters: params(
    'The Columns side panel lists every column: tick to show or hide, drag the grip to reorder, search by name. The toolbar has a Columns menu too.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
        sidePanel: { panels: ['columns'], open: 'columns' },
        toolbar: ['search', 'spacer', 'columns'],
      });
    }),
};
