import type { Meta, StoryObj } from '@storybook/html-vite';
import type { ColumnDef, RangeChartType } from 'gridnova';
import {
  describe,
  makeOrders,
  money,
  monthlyTrend,
  MONTHS,
  mount,
  PRODUCTS,
  REGIONS,
  type Row,
} from '../support';

const columns: ColumnDef<Row>[] = [
  { field: 'code', header: 'Order', width: 120 },
  { field: 'customer', header: 'Customer', width: 160 },
  { field: 'region', header: 'Region', width: 100, type: 'select', options: REGIONS },
  { field: 'product', header: 'Product', width: 120, type: 'select', options: PRODUCTS },
  { field: 'qty', header: 'Qty', width: 80, type: 'number' },
  { field: 'price', header: 'Price', width: 110, type: 'number', numberFormat: money },
];

const meta: Meta = { title: 'Spreadsheet' };
export default meta;

export const CellNotes: StoryObj<{ notes: boolean }> = {
  name: 'Cell notes',
  args: { notes: true },
  parameters: describe(
    'Cells with a note have a mark in the corner; hover for the text. With notes: true, right-click a cell (or Shift+F2) to add, edit or delete one. Ctrl+Z undoes note changes.',
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        columns,
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
        editable: true,
        notes: args.notes,
        cellNotes: [
          { rowId: 1, colId: 'qty', text: 'Waiting for the supplier' },
          { rowId: 3, colId: 'customer', text: 'New customer, check credit limit' },
        ],
      });
      grid.setNote(2, 'price', 'Price agreed by phone');
      grid.on('noteChanged', (e) =>
        s.log(`noteChanged ${e.rowId}/${e.colId}: ${e.text ?? '(deleted)'}`),
      );
    }),
};

export const CellFormats: StoryObj = {
  name: 'Cell formats',
  parameters: describe(
    'userFormatting: true lets the user format the selected range with Ctrl+B / I / U and the cell menu (bold, italic, underline, text color, fill, alignment). The buttons call setCellFormat on the selection.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns,
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
        editable: true,
        userFormatting: true,
        cellFormats: [{ rowId: 1, colId: 'qty', format: { bold: true, background: '#fef9c3' } }],
      });
      const range = () => grid.getSelectedRange();
      s.button(bar, 'Bold', () => {
        const r = range();
        if (r) grid.setCellFormat(r, { bold: true });
      });
      s.button(bar, 'Red text', () => {
        const r = range();
        if (r) grid.setCellFormat(r, { color: '#dc2626' });
      });
      s.button(bar, 'Yellow fill', () => {
        const r = range();
        if (r) grid.setCellFormat(r, { background: '#fef9c3' });
      });
      s.button(bar, 'Center', () => {
        const r = range();
        if (r) grid.setCellFormat(r, { align: 'center' });
      });
      s.button(bar, 'Clear', () => {
        const r = range();
        if (r) grid.setCellFormat(r, null);
      });
      grid.on('cellFormatChanged', (e) =>
        s.log(`cellFormatChanged ${e.changes.length} cells (${e.source})`),
      );
    }),
};

export const ConditionalFormats: StoryObj = {
  name: 'Conditional formats',
  parameters: describe(
    'Qty below 5 is red and stops there; above 15 in the North is bold (formula rule). Price has a color scale from red (low) through white to green (high). VIP rows are italic (when rule). Edit values to see the rules follow.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: [
          { field: 'code', header: 'Order', width: 120 },
          { field: 'region', header: 'Region', width: 100 },
          {
            field: 'qty',
            header: 'Qty',
            type: 'number',
            width: 90,
            conditionalFormats: [
              { condition: { op: 'lt', value: 5 }, className: 'gn-cf-bad', stop: true },
              { formula: 'qty > 15 AND region = "North"', className: 'gn-cf-strong' },
              { condition: { op: 'gt', value: 15 }, className: 'gn-cf-good' },
            ],
          },
          {
            field: 'price',
            header: 'Price',
            type: 'number',
            width: 110,
            numberFormat: money,
            conditionalFormats: [{ colorScale: { colors: ['#fde2e1', '#ffffff', '#d9f2e3'] } }],
          },
          {
            field: 'customer',
            header: 'Customer',
            width: 160,
            conditionalFormats: [{ when: ({ row }) => row.vip, style: { fontStyle: 'italic' } }],
          },
        ],
        rowData: makeOrders(200),
        getRowId: (r) => r.id,
        editable: true,
      });
    }),
};

export const SparklinesAndDataBars: StoryObj<{ sparkType: 'line' | 'area' | 'bar' | 'winloss' }> = {
  name: 'Sparklines and data bars',
  args: { sparkType: 'area' },
  argTypes: { sparkType: { control: 'inline-radio', options: ['line', 'area', 'bar', 'winloss'] } },
  parameters: describe(
    'renderer: "sparkline" draws twelve monthly figures in a cell (hover a point for its month); renderer: "bar" draws a data bar behind Qty, scaled to the column. Copy and export see the plain values.',
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: [
          { field: 'code', header: 'Order', width: 120 },
          { field: 'qty', header: 'Qty (bar)', type: 'number', width: 140, renderer: 'bar' },
          {
            colId: 'change',
            header: 'Change (bar ±)',
            type: 'number',
            width: 140,
            valueGetter: (r) => r.qty - 10,
            renderer: 'bar',
          },
          {
            colId: 'trend',
            header: 'Trend (12 mo)',
            width: 160,
            valueGetter: (r) =>
              args.sparkType === 'winloss'
                ? monthlyTrend(r.id).map((v) => v - 30)
                : monthlyTrend(r.id),
            renderer: 'sparkline',
            sparkline: { type: args.sparkType, labels: MONTHS },
            sortable: false,
            filter: false,
          },
        ],
        rowData: makeOrders(300),
        getRowId: (r) => r.id,
      });
    }),
};

export const Formulas: StoryObj<{ formulas: boolean }> = {
  args: { formulas: true },
  parameters: describe(
    'Amount is a formula column (ROUND(qty * price, 2)) and VAT builds on it. With formulas: true you can type a formula into Note, e.g. =UPPER(customer) or =IF(qty > 10, "big", "small"); bad formulas show #NAME?, #VALUE!, #DIV/0!. TAX is a function registered by the story.',
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        // a plugin registers the function before the first render
        plugins: [
          {
            name: 'tax',
            init: (g) => {
              g.registerFunction(
                'tax',
                (amount: unknown, rate: unknown = 0.1) => Number(amount) * Number(rate),
              );
            },
          },
        ],
        columns: [
          { field: 'customer', header: 'Customer', width: 150 },
          { field: 'qty', header: 'Qty', type: 'number', width: 80 },
          { field: 'price', header: 'Price', type: 'number', width: 100 },
          {
            colId: 'amount',
            header: 'Amount',
            type: 'number',
            width: 120,
            formula: 'ROUND(qty * price, 2)',
            aggregate: 'sum',
          },
          {
            colId: 'vat',
            header: 'VAT 10%',
            type: 'number',
            width: 110,
            formula: 'ROUND(amount * 0.1, 2)',
          },
          {
            colId: 'tax',
            header: 'TAX(amount, 0.08)',
            type: 'number',
            width: 150,
            formula: 'ROUND(TAX(amount, 0.08), 2)',
          },
          { field: 'note', header: 'Note (type =…)', width: 200, formulas: args.formulas },
        ],
        rowData: makeOrders(100).map((r, i): Row => ({
          ...r,
          note: i === 0 ? '=UPPER(customer)' : i === 1 ? '=qty / 0' : '',
        })),
        getRowId: (r) => r.id,
        editable: true,
      });
    }),
};

export const RangeCharts: StoryObj<{ type: RangeChartType }> = {
  name: 'Range charts',
  args: { type: 'bar' },
  argTypes: { type: { control: 'inline-radio', options: ['bar', 'line', 'pie'] } },
  parameters: describe(
    'Select Month and some number columns, then "Chart selection". The story opens a chart of the first six months at start. The chart follows edits until closed; switch bar / line / pie inside it.',
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const rows: Row[] = MONTHS.map((m, i) => ({
        id: i + 1,
        month: m,
        north: 100 + ((i * 37) % 80),
        south: 80 + ((i * 53) % 90),
        east: 60 + ((i * 29) % 70),
      }));
      const grid = s.grid<Row>({
        columns: [
          { field: 'month', header: 'Month', width: 90 },
          { field: 'north', header: 'North', type: 'number', width: 90 },
          { field: 'south', header: 'South', type: 'number', width: 90 },
          { field: 'east', header: 'East', type: 'number', width: 90 },
        ],
        rowData: rows,
        getRowId: (r) => r.id,
        editable: true,
      });
      const chart = grid.openChart({
        type: args.type,
        title: 'Sales by region',
        range: { startRow: 0, endRow: 5, startCol: 0, endCol: 3 },
      });
      s.onCleanup(() => chart?.close());
      s.button(bar, 'Chart selection', () => {
        if (!grid.openChart({ type: args.type })) s.log('select some cells first');
      });
      s.button(bar, 'getChartData → log', () => s.log(JSON.stringify(grid.getChartData())));
    }),
};
