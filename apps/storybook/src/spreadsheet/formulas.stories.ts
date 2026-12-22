import type { Meta, StoryObj } from '@storybook/html-vite';
import type { Grid } from 'gridnova';
import { argsWith, controlsFor, mergeControls } from '../docs/controls';
import { makeOrders, money, mount, params, type Row } from '../support';
import { budget, budgetColumns } from './sheet-data';

// The guide is formulas.mdx; these are the demos it shows.
const meta: Meta = { title: 'Spreadsheet/Formulas' };
export default meta;

// the options on this page, as controls described from the core's comments
const tryControls = mergeControls(
  controlsFor('ColumnDef', ['formula'], {
    prefix: 'amount.',
    category: 'Amount column',
    args: { 'amount.formula': 'ROUND(qty * price, 2)' },
  }),
  controlsFor('ColumnDef', ['formulas'], {
    prefix: 'note.',
    category: 'Note column',
    args: { 'note.formulas': true },
  }),
);

export const TryIt: StoryObj = {
  name: 'Try it',
  ...tryControls,
  parameters: params(
    'Type another formula for Amount in Controls (qty * price * 1.1, IF(qty > 10, qty * price, 0)…). Note takes typed formulas while formulas is on: type =UPPER(customer) into it.',
    [{ 'amount.formula': 'qty / 0', 'note.formulas': false }],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: [
          { field: 'customer', header: 'Customer', width: 160 },
          { field: 'qty', header: 'Qty', type: 'number', width: 80, editable: true },
          {
            field: 'price',
            header: 'Price',
            type: 'number',
            width: 100,
            numberFormat: money,
            editable: true,
          },
          {
            colId: 'amount',
            header: 'Amount',
            type: 'number',
            width: 120,
            numberFormat: money,
            ...argsWith(args, 'amount.'),
          },
          {
            field: 'note',
            header: 'Note (type =…)',
            width: 220,
            editable: true,
            ...argsWith(args, 'note.'),
          },
        ],
        rowData: makeOrders(50).map((r, i) => ({ ...r, note: i === 0 ? '=UPPER(customer)' : '' })),
        getRowId: (r) => r.id,
      });
    }),
};

export const Basic: StoryObj = {
  name: 'Formula columns',
  parameters: params(
    'Amount is a formula column, qty * price; VAT builds on it. Both are read-only; sort, filter and the footer use the results. Edit a Qty or a Price.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: [
          { field: 'customer', header: 'Customer', width: 160 },
          { field: 'qty', header: 'Qty', type: 'number', width: 80, editable: true },
          {
            field: 'price',
            header: 'Price',
            type: 'number',
            width: 100,
            numberFormat: money,
            editable: true,
          },
          {
            colId: 'amount',
            header: 'Amount',
            type: 'number',
            width: 120,
            formula: 'ROUND(qty * price, 2)',
            numberFormat: money,
            aggregate: 'sum',
          },
          {
            colId: 'vat',
            header: 'VAT 10%',
            type: 'number',
            width: 110,
            formula: 'ROUND(amount * 0.1, 2)',
            numberFormat: money,
          },
        ],
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
      });
    }),
};

export const Typed: StoryObj = {
  name: 'Typed formulas',
  parameters: params(
    'With formulas: true on a column, a cell may hold a formula: type =UPPER(customer) or =IF(qty > 10, "big", "small") into Note. Editing shows the formula again. The second row shows an error code.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: [
          { field: 'customer', header: 'Customer', width: 160 },
          { field: 'qty', header: 'Qty', type: 'number', width: 80 },
          { field: 'note', header: 'Note (type =…)', width: 240, formulas: true },
        ],
        rowData: makeOrders(50).map((r, i) => ({
          ...r,
          note: i === 0 ? '=UPPER(customer)' : i === 1 ? '=qty / 0' : '',
        })),
        getRowId: (r) => r.id,
        editable: true,
      });
    }),
};

export const CellAddresses: StoryObj = {
  name: 'Cell addresses',
  parameters: params(
    'Formulas read other rows by address, as a sheet does: Total is =SUM(B1:E1), the last row sums each column. Columns are lettered in definition order, rows numbered in data order. Click a cell: the formula bar shows its formula.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: budgetColumns,
        rowData: budget(),
        getRowId: (r) => r.id,
        editable: true,
        spreadsheet: true,
      });
      s.button(bar, 'Address of the focused cell', () => {
        const f = grid.getFocusedCell();
        s.log(f ? (grid.getCellAddress(f.rowId, f.colId) ?? '?') : 'click a cell first');
      });
      s.button(bar, 'getCellAt("F7") → log', () => s.log(JSON.stringify(grid.getCellAt('F7'))));
      s.button(bar, 'Fill down', () => s.log(`fillDown → ${grid.fillDown()}`));
    }),
};

export const CustomFunction: StoryObj = {
  name: 'Functions of your own',
  parameters: params(
    'registerFunction adds TAX(amount, rate), here from a plugin; the Tax column calls it. Names may be typed in any case.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        // a plugin registers the function before the formula column is first worked out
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
          { field: 'customer', header: 'Customer', width: 160 },
          { field: 'price', header: 'Price', type: 'number', width: 100, numberFormat: money },
          {
            colId: 'tax',
            header: 'TAX(price, 0.08)',
            type: 'number',
            width: 150,
            formula: 'ROUND(TAX(price, 0.08), 2)',
            numberFormat: money,
          },
        ],
        rowData: makeOrders(50),
        getRowId: (r) => r.id,
      });
    }),
};

const GALLERY: Array<[string, string]> = [
  ['VLOOKUP(103, $A$1:$C$4, 2, FALSE)', 'exact lookup'],
  ['XLOOKUP("Ana", B1:B4, C1:C4)', 'lookup any direction'],
  ['INDEX(B1:B4, MATCH(MAX(C1:C4), C1:C4, 0))', 'name of the largest'],
  ['SUMIFS(C1:C4, A1:A4, ">=102", B1:B4, "<>Joe")', 'conditional sum'],
  ['COUNTIF(B1:B4, "*a*")', 'wildcards'],
  ['TEXT(DATE(2026, 12, 16), "dddd, mmmm d")', 'date as text'],
  ['NETWORKDAYS(DATE(2026, 1, 1), DATE(2026, 3, 31))', 'working days'],
  ['ROUND(PMT(0.06 / 12, 360, 250000), 2)', 'monthly payment'],
  ['TEXTJOIN(", ", TRUE, B1:B4)', 'join a range'],
  ['IFERROR(1 / 0, "n/a")', 'catch errors'],
  ['LET(x, C1 * 2, x + x)', 'names inside a formula'],
  ['NOPE(1)', 'unknown function: #NAME?'],
];

export const Gallery: StoryObj = {
  name: 'Function gallery',
  parameters: params(
    'Rows 1–4 of A–C are the data the formulas read. Each Formula cell is editable: change it and the Result follows. Result calls evaluateFormula.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const data = [
        [101, 'Kim', 10],
        [102, 'Ben', 20],
        [103, 'Ana', 30],
        [104, 'Joe', 40],
      ];
      let grid: Grid<Row> | null = null;
      grid = s.grid<Row>({
        columns: [
          { field: 'a', header: 'A', width: 70, type: 'number' },
          { field: 'b', header: 'B', width: 70 },
          { field: 'c', header: 'C', width: 70, type: 'number' },
          { field: 'what', header: 'What', width: 170 },
          { field: 'formula', header: 'Formula (edit me)', width: 380, editable: true },
          {
            colId: 'result',
            header: 'Result',
            width: 180,
            valueGetter: (row) => grid?.evaluateFormula(String(row.formula), row) ?? null,
            formatter: (v) =>
              v instanceof Date
                ? v.toDateString()
                : typeof v === 'number'
                  ? String(Number(v.toPrecision(10)))
                  : String(v ?? ''),
          },
        ],
        rowData: GALLERY.map(([formula, what], i) => ({
          id: i + 1,
          a: data[i]?.[0] ?? null,
          b: data[i]?.[1] ?? null,
          c: data[i]?.[2] ?? null,
          what,
          formula,
        })),
        getRowId: (r) => r.id,
      });
      grid.refreshCells();
      grid.on('cellValuesChanged', () => grid?.refreshCells());
    }),
};
