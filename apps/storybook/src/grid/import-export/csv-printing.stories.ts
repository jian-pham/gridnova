import type { Meta, StoryObj } from '@storybook/html-vite';
import { argsWith, controlsFor } from '../../docs/controls';
import { makeOrders, mount, orderColumns, params, type Row } from '../../support';

// The guide is csv-printing.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Import & export/CSV & printing' };
export default meta;

// getCsv's options, as controls described from the core's comments; CSV's own defaults
// (formatted text, no group rows) differ from the shared ones
const tryControls = controlsFor(
  'ExportOptions',
  ['formatted', 'separator', 'includeGroupRows', 'includeHiddenRows', 'onlySelected'],
  {
    prefix: 'csv.',
    category: 'getCsv options',
    args: { 'csv.formatted': true, 'csv.separator': ',', 'csv.includeGroupRows': false },
  },
);

export const TryIt: StoryObj = {
  name: 'Try it',
  ...tryControls,
  parameters: params(
    'Change the getCsv options in Controls: the log shows the first lines of the CSV. The grid is grouped by region and hides orders 1 and 2 (hideRows). Sort, filter or select cells and the log follows.',
    [{ 'csv.formatted': false, 'csv.separator': ';', 'csv.includeGroupRows': true }],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(40),
        getRowId: (r) => r.id,
        groupBy: ['region'],
        groupDefaultExpanded: true,
        filterRow: true,
      });
      grid.hideRows([1, 2]);
      const show = () =>
        s.log(grid.getCsv(argsWith(args, 'csv.')).split(/\r?\n/).slice(0, 5).join(' ⏎ '));
      show();
      grid.on('sortChanged', show);
      grid.on('filterChanged', show);
      grid.on('rangeChanged', show);
    }),
};

export const Basic: StoryObj = {
  parameters: params(
    'CSV downloads the displayed rows as a .csv file; Preview logs the first lines of getCsv(). Sort or filter first: the file follows the view.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(200),
        getRowId: (r) => r.id,
        filterRow: true,
      });
      s.button(bar, 'CSV', () => grid.exportCsv({ fileName: 'orders' }));
      s.button(bar, 'Preview', () => s.log(grid.getCsv().split(/\r?\n/).slice(0, 4).join(' ⏎ ')));
    }),
};

export const Options: StoryObj = {
  name: 'Export options',
  parameters: params(
    'Each button logs getCsv() with other options: only some columns, raw values instead of formatted text, a semicolon separator, only the selected range (select some cells first).',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(50),
        getRowId: (r) => r.id,
      });
      const show = (label: string, csv: string) =>
        s.log(`${label}: ${csv.split(/\r?\n/).slice(0, 3).join(' ⏎ ')}`);
      s.button(bar, 'Two columns', () =>
        show('columns', grid.getCsv({ columns: ['code', 'price'] })),
      );
      s.button(bar, 'Raw values', () =>
        show('formatted: false', grid.getCsv({ formatted: false })),
      );
      s.button(bar, 'Semicolons', () => show('separator ;', grid.getCsv({ separator: ';' })));
      s.button(bar, 'Selected range', () =>
        show('onlySelected', grid.getCsv({ onlySelected: true })),
      );
    }),
};

export const Groups: StoryObj = {
  name: 'Group rows',
  parameters: params(
    'Grouped by region: the CSV leaves group rows out by default and keeps every data row; includeGroupRows: true writes them too.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(40),
        getRowId: (r) => r.id,
        groupBy: ['region'],
        groupDefaultExpanded: true,
      });
      s.button(bar, 'Default', () => s.log(grid.getCsv().split(/\r?\n/).slice(0, 4).join(' ⏎ ')));
      s.button(bar, 'With group rows', () =>
        s.log(grid.getCsv({ includeGroupRows: true }).split(/\r?\n/).slice(0, 4).join(' ⏎ ')),
      );
    }),
};

export const Printing: StoryObj = {
  parameters: params(
    'Print opens the browser print dialog for every row (not only those in view), with the header repeated on each page. "Print HTML" logs the size of the page getPrintHtml() builds, to print your own way.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(300),
        getRowId: (r) => r.id,
        cellFormats: [
          { rowId: 1, colId: 'customer', format: { bold: true, background: '#fef9c3' } },
        ],
      });
      s.button(bar, 'Print', () => {
        void grid.print({ title: 'Orders', orientation: 'landscape', includeCellFormats: true });
      });
      s.button(bar, 'Print HTML', () => {
        const html = grid.getPrintHtml({ title: 'Orders' });
        s.log(`getPrintHtml: ${html.length.toLocaleString()} characters`);
      });
    }),
};
