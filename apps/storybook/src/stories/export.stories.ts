import type { Meta, StoryObj } from '@storybook/html-vite';
import { exportWorkbook, type ColumnDef } from 'gridnova';
import {
  describe,
  makeOrders,
  money,
  mount,
  orderLines,
  PRODUCTS,
  REGIONS,
  STATUSES,
  type Row,
} from '../support';

const columns: ColumnDef<Row>[] = [
  { field: 'code', header: 'Order', width: 120 },
  {
    header: 'Customer',
    children: [
      { field: 'customer', header: 'Name', width: 160 },
      { field: 'region', header: 'Region', width: 100, type: 'select', options: REGIONS },
    ],
  },
  { field: 'product', header: 'Product', width: 120, type: 'select', options: PRODUCTS },
  { field: 'qty', header: 'Qty', width: 80, type: 'number', aggregate: 'sum' },
  { field: 'price', header: 'Price', width: 110, type: 'number', numberFormat: money },
  { field: 'date', header: 'Date', width: 120, type: 'date' },
  { field: 'status', header: 'Status', width: 110, type: 'select', options: STATUSES },
];

const meta: Meta = { title: 'Export & print' };
export default meta;

interface ExportArgs {
  onlySelected: boolean;
  grouped: boolean;
  orientation: 'portrait' | 'landscape';
}

export const ExportAndPrint: StoryObj<ExportArgs> = {
  name: 'CSV, Excel, PDF, Word and print',
  args: { onlySelected: false, grouped: true, orientation: 'landscape' },
  argTypes: { orientation: { control: 'inline-radio', options: ['portrait', 'landscape'] } },
  parameters: describe(
    'Each button downloads a file (or opens the print dialog) of the displayed rows: header groups, group rows, totals, number and date formats, notes and cell formats in Excel, cell formats and page numbers in Word. Select cells and turn on onlySelected to export just those. "Preview CSV" logs the text instead.',
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns,
        rowData: makeOrders(300),
        getRowId: (r) => r.id,
        groupBy: args.grouped ? ['region'] : [],
        groupDefaultExpanded: true,
        cellNotes: [{ rowId: 1, colId: 'qty', text: 'Exported as an Excel note' }],
        cellFormats: [{ rowId: 1, colId: 'price', format: { bold: true, background: '#fef9c3' } }],
      });
      const opts = { onlySelected: args.onlySelected, fileName: 'orders' };
      s.button(bar, 'CSV', () => grid.exportCsv(opts));
      s.button(bar, 'Excel', () => grid.exportExcel({ ...opts, sheetName: 'Orders' }));
      s.button(bar, 'PDF', () =>
        grid.exportPdf({ ...opts, title: 'Orders', orientation: args.orientation }),
      );
      s.button(bar, 'Word', () =>
        grid.exportWord({ ...opts, title: 'Orders', orientation: args.orientation }),
      );
      s.button(
        bar,
        'Print',
        () =>
          void grid.print({
            title: 'Orders',
            orientation: args.orientation,
            onlySelected: args.onlySelected,
          }),
      );
      s.button(bar, 'Preview CSV', () =>
        s.log(grid.getCsv({ ...opts, formatted: true }).slice(0, 400)),
      );
    }),
};

export const Workbook: StoryObj = {
  name: 'Workbook (several grids, one file)',
  parameters: describe(
    'exportWorkbook writes one .xlsx with a sheet per grid: Orders and Lines here, the second with only some columns.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const cols = s.columns();
      const orders = makeOrders(20);
      const ordersGrid = s.grid<Row>(
        { columns: columns.slice(0, 4), rowData: orders, getRowId: (r) => r.id },
        { parent: cols, height: 340 },
      );
      const lines = orders.flatMap((o) =>
        orderLines(o).map((l) => ({ ...l, id: `${o.id}-${l.id}`, order: o.code })),
      );
      const linesGrid = s.grid<Row>(
        {
          columns: [
            { field: 'order', header: 'Order', width: 120 },
            { field: 'sku', header: 'SKU', width: 110 },
            { field: 'qty', header: 'Qty', type: 'number', width: 70, aggregate: 'sum' },
            { field: 'price', header: 'Price', type: 'number', width: 90 },
          ],
          rowData: lines,
          getRowId: (r) => r.id,
        },
        { parent: cols, height: 340 },
      );
      s.button(bar, 'Export workbook', () =>
        exportWorkbook(
          [
            { grid: ordersGrid, sheetName: 'Orders' },
            { grid: linesGrid, sheetName: 'Lines', options: { columns: ['order', 'sku', 'qty'] } },
          ],
          { fileName: 'orders-and-lines' },
        ),
      );
    }),
};
