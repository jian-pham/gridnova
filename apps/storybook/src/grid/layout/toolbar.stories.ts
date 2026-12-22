import type { Meta, StoryObj } from '@storybook/html-vite';
import type { Grid } from 'gridnova';
import { argsWith, controlsFor, mergeControls } from '../../docs/controls';
import { makeOrders, mount, orderColumns, params, type Row } from '../../support';

// The guide is toolbar.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Layout/Toolbar' };
export default meta;

const rows = makeOrders(300);

// the options on this page, as controls described from the core's comments
const tryControls = mergeControls(
  controlsFor('GridOptions', ['toolbar', 'density'], {
    args: { toolbar: true, density: 'standard' },
  }),
  controlsFor('ToolbarOptions', ['searchDelay'], {
    prefix: 'toolbar.',
    category: 'ToolbarOptions',
    args: { 'toolbar.searchDelay': 250 },
  }),
);
// `density` is a `Density`: the three names as a select
tryControls.argTypes.density = {
  ...tryControls.argTypes.density,
  control: { type: 'select' },
  options: ['compact', 'standard', 'comfortable'],
};

export const TryIt: StoryObj = {
  name: 'Try it',
  ...tryControls,
  parameters: params(
    'Change the options in Controls: toolbar turns the default bar on, density scales the rows, searchDelay is how long the search box waits after the last key.',
    [{ toolbar: false, density: 'compact' }],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: rows,
        getRowId: (r) => r.id,
        density: args.density as 'compact' | 'standard' | 'comfortable',
        toolbar: args.toolbar ? argsWith(args, 'toolbar.') : false,
      });
      grid.on('densityChanged', (e) => s.log(`densityChanged ${e.density}`));
    }),
};

export const Basic: StoryObj = {
  parameters: params(
    'toolbar: true adds the default bar: quick search, then Columns, Filters, Density and Export at the far end.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({ columns: orderColumns, rowData: rows, getRowId: (r) => r.id, toolbar: true });
    }),
};

export const PickItems: StoryObj = {
  name: 'Pick the items',
  parameters: params(
    'A list picks the built-in items and their order: search, a spacer that pushes the rest to the end, undo and redo (edit a cell to enable them), a separator, Columns and Print.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: orderColumns,
        rowData: rows,
        getRowId: (r) => r.id,
        editable: true,
        toolbar: ['search', 'spacer', 'undo', 'redo', 'separator', 'columns', 'print'],
      });
    }),
};

export const OwnItems: StoryObj = {
  name: 'Items of your own',
  parameters: params(
    'A button (Refresh), a button with a menu (Region), and any content (the row count, updated on filter). Each gets the grid API.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const count = document.createElement('span');
      count.style.opacity = '0.7';
      const grid: Grid<Row> = s.grid<Row>({
        columns: orderColumns,
        rowData: rows,
        getRowId: (r) => r.id,
        toolbar: [
          'search',
          {
            id: 'refresh',
            label: 'Refresh',
            onClick: (api) => {
              api.setRowData(makeOrders(300));
              s.log('refresh');
            },
          },
          {
            id: 'region',
            label: 'Region',
            items: () => [
              ...['North', 'South', 'East', 'West'].map((r) => ({
                label: r,
                action: () => grid.setColumnFilter('region', { op: 'equals', value: r }),
              })),
              'separator' as const,
              { label: 'All regions', action: () => grid.setColumnFilter('region', null) },
            ],
          },
          'spacer',
          { id: 'count', render: () => count },
        ],
      });
      const show = () => (count.textContent = `${grid.getDisplayedRowCount()} orders`);
      show();
      grid.on('filterChanged', show);
    }),
};

export const ExportMenu: StoryObj = {
  name: 'Export menu',
  parameters: params(
    'The object form picks the export formats (Excel and CSV only) and their options (the file name).',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: orderColumns,
        rowData: rows,
        getRowId: (r) => r.id,
        toolbar: {
          items: ['search', 'spacer', 'export'],
          exportFormats: ['excel', 'csv'],
          exportOptions: { excel: { fileName: 'orders' }, csv: { fileName: 'orders' } },
          searchDelay: 100,
        },
      });
    }),
};

export const Density: StoryObj = {
  parameters: params(
    "The Density menu scales rows and headers: compact, standard or comfortable. The grid starts compact (density: 'compact'); the log shows densityChanged.",
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: rows,
        getRowId: (r) => r.id,
        density: 'compact',
        toolbar: ['search', 'spacer', 'density'],
      });
      grid.on('densityChanged', (e) => s.log(`densityChanged ${e.density}`));
    }),
};
