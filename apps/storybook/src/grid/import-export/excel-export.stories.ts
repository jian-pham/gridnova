import type { Meta, StoryObj } from '@storybook/html-vite';
import { exportWorkbook, getWorkbookBytes, readXlsxSheetNames, type ColumnDef } from 'gridnova';
import {
  makeOrders,
  money,
  mount,
  orderColumns,
  orderLines,
  params,
  REGIONS,
  STATUSES,
  type Row,
} from '../../support';

// The guide is excel-export.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Import & export/Excel export' };
export default meta;

export const Basic: StoryObj = {
  parameters: params(
    'Excel downloads an .xlsx of the displayed rows: header groups, group rows as an outline, the footer totals, number and date formats, the cell note on the first Qty and the cell format on the first Customer.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: [
          { field: 'code', header: 'Order', width: 120 },
          {
            header: 'Customer',
            children: [
              { field: 'customer', header: 'Name', width: 160 },
              { field: 'region', header: 'Region', width: 100, type: 'select', options: REGIONS },
            ],
          },
          { field: 'qty', header: 'Qty', width: 80, type: 'number', aggregate: 'sum' },
          { field: 'price', header: 'Price', width: 110, type: 'number', numberFormat: money },
          { field: 'date', header: 'Date', width: 120, type: 'date' },
        ],
        rowData: makeOrders(200),
        getRowId: (r) => r.id,
        groupBy: ['region'],
        groupDefaultExpanded: true,
        cellNotes: [{ rowId: 1, colId: 'qty', text: 'Becomes an Excel note' }],
        cellFormats: [
          { rowId: 1, colId: 'customer', format: { bold: true, background: '#fef9c3' } },
        ],
      });
      s.button(bar, 'Excel', () => {
        void grid.exportExcel({ fileName: 'orders', sheetName: 'Orders' });
      });
    }),
};

const styledColumns: ColumnDef<Row>[] = [
  { field: 'code', header: 'Order', width: 120, pinned: 'left' },
  {
    field: 'customer',
    header: 'Customer',
    width: 160,
    cellStyle: (p) => (p.row.vip ? { fontStyle: 'italic', color: '#7c3aed' } : undefined),
  },
  { field: 'region', header: 'Region', width: 100, type: 'select', options: REGIONS },
  {
    field: 'qty',
    header: 'Qty',
    width: 80,
    type: 'number',
    conditionalFormats: [
      { condition: { op: 'gt', value: 15 }, className: 'gn-cf-good' },
      { condition: { op: 'lt', value: 3 }, className: 'gn-cf-bad' },
    ],
  },
  { field: 'price', header: 'Price', width: 110, type: 'number', numberFormat: money },
  { field: 'status', header: 'Status', width: 110, type: 'select', options: STATUSES },
];

export const StylesAndDropdowns: StoryObj = {
  name: 'Styles, dropdowns and frozen columns',
  parameters: params(
    'includeCellStyles writes the Qty rules and the italic VIP customers (cellStyle) as cell styles; "As Excel rules" writes the Qty rules as Excel conditional formatting instead. includeDropdowns gives Region and Status a dropdown of their labels; freezePinnedColumns keeps the pinned Order column in place.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: styledColumns,
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
      });
      const base = {
        fileName: 'orders-styled',
        includeDropdowns: true,
        freezePinnedColumns: true,
      };
      s.button(bar, 'Styles', () => {
        void grid.exportExcel({ ...base, includeCellStyles: true });
      });
      s.button(bar, 'As Excel rules', () => {
        void grid.exportExcel({ ...base, includeCellStyles: true, conditionalFormats: 'rules' });
      });
    }),
};

export const Workbook: StoryObj = {
  name: 'Several sheets',
  parameters: params(
    'exportWorkbook writes one .xlsx with a sheet per grid. "Sheet names" builds the same file in memory with getWorkbookBytes and logs its sheets.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const cols = s.columns();
      const orders = s.grid<Row>(
        {
          columns: orderColumns.slice(0, 5),
          rowData: makeOrders(30),
          getRowId: (r) => r.id,
        },
        { parent: cols, height: 300 },
      );
      const lines = s.grid<Row>(
        {
          columns: [
            { field: 'sku', header: 'SKU', width: 110 },
            { field: 'product', header: 'Product', width: 120 },
            { field: 'qty', header: 'Qty', width: 70, type: 'number' },
            { field: 'price', header: 'Price', width: 100, type: 'number', numberFormat: money },
          ],
          rowData: orderLines(makeOrders(3)[2]!),
          getRowId: (r) => r.id,
        },
        { parent: cols, height: 300 },
      );
      const sheets = [
        { grid: orders, sheetName: 'Orders' },
        { grid: lines, sheetName: 'Lines', options: { columns: ['sku', 'qty'] } },
      ];
      s.button(bar, 'Workbook', () => {
        void exportWorkbook(sheets, { fileName: 'order-2026-001' });
      });
      s.button(bar, 'Sheet names', () => {
        void readXlsxSheetNames(getWorkbookBytes(sheets)).then((names) =>
          s.log(`sheets: ${names.join(', ')}`),
        );
      });
    }),
};

export const Subtotals: StoryObj = {
  name: 'Formulas and subtotals',
  parameters: params(
    'The Amount column is a formula. formulas: "columns" writes it as an Excel formula in every cell; subtotals: true gives the group rows and the footer SUBTOTAL formulas, so the totals follow edits made in Excel.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: [
          { field: 'code', header: 'Order', width: 120 },
          { field: 'region', header: 'Region', width: 100 },
          { field: 'qty', header: 'Qty', width: 80, type: 'number', aggregate: 'sum' },
          { field: 'price', header: 'Price', width: 110, type: 'number', numberFormat: money },
          {
            colId: 'amount',
            header: 'Amount',
            width: 120,
            type: 'number',
            numberFormat: money,
            formula: 'qty*price',
            aggregate: 'sum',
          },
        ],
        rowData: makeOrders(60),
        getRowId: (r) => r.id,
        groupBy: ['region'],
        groupDefaultExpanded: true,
      });
      s.button(bar, 'Excel with formulas', () => {
        void grid.exportExcel({
          fileName: 'orders-formulas',
          formulas: 'columns',
          subtotals: true,
        });
      });
    }),
};
