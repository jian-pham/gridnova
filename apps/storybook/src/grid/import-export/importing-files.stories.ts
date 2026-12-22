import type { Meta, StoryObj } from '@storybook/html-vite';
import { getWorkbookBytes, importWorkbook, type ColumnDef } from 'gridnova';
import { argsWith, controlsFor } from '../../docs/controls';
import {
  makeOrders,
  money,
  mount,
  orderColumns,
  orderLines,
  params,
  type Row,
} from '../../support';

// The guide is importing-files.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Import & export/Importing files' };
export default meta;

// importFile's options, as controls described from the core's comments
const tryControls = controlsFor('ImportOptions', ['mode', 'key', 'header'], {
  prefix: 'import.',
  category: 'importFile options',
  args: { 'import.mode': 'append', 'import.key': 'code' },
});

export const TryIt: StoryObj = {
  name: 'Try it',
  ...tryControls,
  parameters: params(
    'Each change of the options imports the same three-line CSV file again into five orders. The file changes SO-000001 and adds SO-900001; its "Colour" header matches no column. The status column marks added (I) and updated (U) rows.',
    [{ 'import.mode': 'update' }, { 'import.mode': 'replace', 'import.header': false }],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(5),
        getRowId: (r) => r.id ?? r.code,
        statusColumn: true,
      });
      const file = new Blob(
        [
          'Order,Customer,Qty,Colour\nSO-000001,Changed by import,99,red\nSO-900001,New Co.,5,blue\n',
        ],
        { type: 'text/csv' },
      );
      void grid
        .importFile(Object.assign(file, { name: 'orders.csv' }), argsWith(args, 'import.'))
        .then((r) => s.log(`importFile: ${JSON.stringify(r)}`));
    }),
};

export const Basic: StoryObj = {
  parameters: params(
    'Import file… opens a CSV, TSV or .xlsx file; its headers are matched to the column headers, ids or fields and the rows are added as tracked changes (the I marks). "Import sample" passes rows of cells you already have to importRows.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(20),
        getRowId: (r) => r.id,
        statusColumn: true,
      });
      s.button(bar, 'Import file…', () => {
        void grid
          .openImportDialog()
          .then((r) => s.log(r ? `imported ${JSON.stringify(r)}` : 'no file'));
      });
      s.button(bar, 'Import sample', () => {
        const result = grid.importRows([
          ['Order', 'Customer', 'Qty', 'Status', 'Colour'],
          ['SO-900001', 'New Co.', '5', 'Paid', 'red'],
          ['SO-900002', 'Other Ltd', '12', 'New', 'blue'],
        ]);
        s.log(`importRows: ${JSON.stringify(result)}`);
      });
      s.button(bar, 'Discard', () => grid.revertChanges());
    }),
};

export const UpdateMode: StoryObj = {
  name: 'Update rows by key',
  parameters: params(
    'mode: "update" with key: "code": the row whose Order matches is changed (U), the unknown order is added (I). The file\'s "Customer name" header is mapped to the customer column.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(20),
        getRowId: (r) => r.id,
        statusColumn: true,
      });
      s.button(bar, 'Import', () => {
        const result = grid.importRows(
          [
            ['Order', 'Customer name', 'Qty'],
            ['SO-000001', 'Changed by import', '99'],
            ['SO-900001', 'Added by import', '5'],
          ],
          { mode: 'update', key: 'code', columns: { 'Customer name': 'customer' } },
        );
        s.log(`added ${result.added}, updated ${result.updated}`);
      });
      s.button(bar, 'Discard', () => grid.revertChanges());
    }),
};

export const BeforeImport: StoryObj = {
  name: 'Changing rows before they go in',
  parameters: params(
    'beforeImport gets the rows read from the file: here customers are upper-cased and rows without a quantity are dropped. imported reports the result.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: [],
        getRowId: (r) => r.id ?? r.code,
      });
      grid.on('beforeImport', (e) => {
        e.rows = e.rows
          .filter((r) => r.qty != null)
          .map((r) => ({ ...r, customer: String(r.customer ?? '').toUpperCase() }));
      });
      grid.on('imported', (r) => s.log(`imported: added ${r.added}, skipped ${r.skipped}`));
      s.button(bar, 'Import', () =>
        grid.importRows([
          ['Order', 'Customer', 'Qty'],
          ['SO-1', 'an co.', '3'],
          ['SO-2', 'binh ltd', ''],
          ['SO-3', 'chi jsc', '7'],
        ]),
      );
    }),
};

export const ExcelRoundTrip: StoryObj = {
  name: 'Excel round trip',
  parameters: params(
    'Writes the left grid to .xlsx in memory and imports it into the right grid with xlsx: "full": notes, cell formats, merges, frozen panes and formulas come back. The Qty total the export writes under the rows is left out (skipped), as are group rows. Reading .xlsx needs the excel module.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const cols = s.columns();
      const columns = orderColumns.slice(0, 6);
      const source = s.grid<Row>(
        {
          columns,
          rowData: makeOrders(30),
          getRowId: (r) => r.id,
          cellNotes: [{ rowId: 1, colId: 'qty', text: 'Checked with the warehouse' }],
          cellFormats: [
            { rowId: 1, colId: 'customer', format: { bold: true, background: '#fef9c3' } },
          ],
        },
        { parent: cols, height: 320 },
      );
      const target = s.grid<Row>(
        { columns, rowData: [], getRowId: (r) => r.id ?? r.code },
        { parent: cols, height: 320 },
      );
      s.button(bar, 'Round trip', () => {
        const file = new File([source.getExcelBytes() as BlobPart], 'orders.xlsx');
        void target
          .importFile(file, { mode: 'replace', xlsx: 'full' })
          .then((r) =>
            s.log(
              `importFile: added ${r.added}, skipped ${r.skipped}, unmatched ${r.unmatched.join(', ') || 'none'}`,
            ),
          );
      });
    }),
};

const lineColumns: ColumnDef<Row>[] = [
  { field: 'sku', header: 'SKU', width: 110 },
  { field: 'product', header: 'Product', width: 120 },
  { field: 'qty', header: 'Qty', width: 70, type: 'number' },
  { field: 'price', header: 'Price', width: 100, type: 'number', numberFormat: money },
];

export const Workbook: StoryObj = {
  name: 'Importing a workbook',
  parameters: params(
    "importWorkbook reads every sheet of an .xlsx file into the workbook's sheets of the same name. Here the file is written in memory from two hidden grids with getWorkbookBytes.",
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const book = s.workbook(
        {
          sheets: [
            { name: 'Orders', options: { columns: orderColumns.slice(0, 5), rowData: [] } },
            { name: 'Lines', options: { columns: lineColumns, rowData: [] } },
          ],
        },
        { height: 320 },
      );
      // the sources of the file, not shown
      const hidden = document.createElement('div');
      hidden.hidden = true;
      s.root.appendChild(hidden);
      const orders = s.grid<Row>(
        { columns: orderColumns.slice(0, 5), rowData: makeOrders(25), getRowId: (r) => r.id },
        { parent: hidden, height: 10 },
      );
      const lines = s.grid<Row>(
        { columns: lineColumns, rowData: orderLines(makeOrders(3)[2]!), getRowId: (r) => r.id },
        { parent: hidden, height: 10 },
      );
      s.button(bar, 'Import workbook', () => {
        const bytes = getWorkbookBytes([
          { grid: orders, sheetName: 'Orders' },
          { grid: lines, sheetName: 'Lines' },
        ]);
        void importWorkbook(bytes, book, { mode: 'replace' }).then(({ sheets }) =>
          s.log(sheets.map((x) => `${x.name}: ${x.result?.added ?? 0} rows`).join(', ')),
        );
      });
    }),
};
