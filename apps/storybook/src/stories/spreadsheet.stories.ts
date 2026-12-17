import type { Meta, StoryObj } from '@storybook/html-vite';
import type { ColumnDef, Grid, GridOptions } from 'gridnova';
import {
  makeOrders,
  money,
  monthlyTrend,
  MONTHS,
  mount,
  params,
  type Row,
  type Scope,
} from '../support';

const meta: Meta = { title: 'Spreadsheet' };
export default meta;

const cat = (category: string, extra: Record<string, unknown> = {}) => ({
  table: { category },
  ...extra,
});

const ITEMS = ['Rent', 'Salaries', 'Software', 'Travel', 'Marketing', 'Training'];

/** A budget: quarters in B–E, typed formulas in F and G, a totals row at the end. */
function budget(): Row[] {
  const rows: Row[] = ITEMS.map((item, i) => {
    const n = i + 1;
    return {
      id: n,
      item,
      q1: 1000 + ((i * 370) % 900),
      q2: 1100 + ((i * 530) % 800),
      q3: 900 + ((i * 290) % 1000),
      q4: 1200 + ((i * 410) % 700),
      total: `=SUM(B${n}:E${n})`,
      note: `=IF(F${n} > AVERAGE($F$1:$F$${ITEMS.length}), "above average", "")`,
    };
  });
  const last = ITEMS.length;
  rows.push({
    id: last + 1,
    item: 'Total',
    q1: `=SUM(B1:B${last})`,
    q2: `=SUM(C1:C${last})`,
    q3: `=SUM(D1:D${last})`,
    q4: `=SUM(E1:E${last})`,
    total: `=SUM(F1:F${last})`,
    note: `=TEXT(F${last + 1}, "#,##0") & " in " & COUNTA(A1:A${last}) & " lines"`,
  });
  return rows;
}

const GALLERY: Array<[string, string]> = [
  ['VLOOKUP(103, $A$1:$C$4, 2, FALSE)', 'exact lookup'],
  ['XLOOKUP("Ana", B1:B4, C1:C4)', 'lookup any direction'],
  ['INDEX(B1:B4, MATCH(MAX(C1:C4), C1:C4, 0))', 'name of the largest'],
  ['SUMIFS(C1:C4, A1:A4, ">=102", B1:B4, "<>Joe")', 'conditional sum'],
  ['COUNTIF(B1:B4, "*a*")', 'wildcards'],
  ['AVERAGEIF(C1:C4, "<>20")', 'conditional average'],
  ['TEXT(DATE(2026, 12, 16), "dddd, mmmm d")', 'date as text'],
  ['EOMONTH(DATE(2026, 2, 10), 0)', 'month end'],
  ['NETWORKDAYS(DATE(2026, 1, 1), DATE(2026, 3, 31))', 'working days'],
  ['ROUND(PMT(0.06 / 12, 360, 250000), 2)', 'monthly payment'],
  ['STDEV.S(C1:C4)', 'statistics'],
  ['TEXTJOIN(", ", TRUE, B1:B4)', 'join a range'],
  ['IFERROR(1 / 0, "n/a")', 'catch errors'],
  ['SWITCH(WEEKDAY(TODAY(), 2), 6, "weekend", 7, "weekend", "weekday")', 'switch'],
  ['=NOPE(1)', 'unknown function → #NAME?'],
];

interface SheetArgs {
  sheet: 'budget' | 'orders' | 'functions';
  columnLetters: boolean;
  rowNumbers: boolean;
  nameBox: boolean;
  formulaBar: boolean;
  notes: boolean;
  userFormatting: boolean;
  conditionalFormats: boolean;
  sparkType: 'line' | 'area' | 'bar' | 'winloss';
}

/** Options every sheet shares: the spreadsheet bars, notes and formatting from the controls. */
function common(args: SheetArgs): Partial<GridOptions<Row>> {
  const bars = args.columnLetters || args.rowNumbers || args.nameBox || args.formulaBar;
  return {
    getRowId: (r) => r.id,
    editable: true,
    spreadsheet: bars
      ? {
          columnLetters: args.columnLetters,
          rowNumbers: args.rowNumbers,
          nameBox: args.nameBox,
          formulaBar: args.formulaBar,
        }
      : undefined,
    notes: args.notes || undefined,
    userFormatting: args.userFormatting || undefined,
  };
}

function budgetSheet(s: Scope, args: SheetArgs): Grid<Row> {
  s.note(
    'Cell references: columns are lettered in definition order and rows numbered from 1 in data order. Total is =SUM(B1:E1); the last row sums the columns; Note uses IF, AVERAGE with $ absolutes, TEXT and COUNTA; Share is a formula column. Click a cell: the name box shows its address and the formula bar its formula; edit there and press Enter. Type B7 or A1:C3 into the name box (Ctrl+G) to go there.',
  );
  const quarter = (field: string, header: string): ColumnDef<Row> => ({
    field,
    header,
    type: 'number',
    width: 100,
    formulas: true,
    numberFormat: { maximumFractionDigits: 0 },
  });
  const grid = s.grid<Row>({
    ...common(args),
    columns: [
      { field: 'item', header: 'Item', width: 130 },
      quarter('q1', 'Q1'),
      quarter('q2', 'Q2'),
      quarter('q3', 'Q3'),
      quarter('q4', 'Q4'),
      { ...quarter('total', 'Total'), width: 120 },
      { field: 'note', header: 'Note', width: 220, formulas: true },
      {
        colId: 'share',
        header: 'Share %',
        type: 'number',
        width: 100,
        formula: 'IF(ROW() <= 6, ROUND(total / SUM(F1:F6) * 100, 1), "")',
      },
    ],
    rowData: budget(),
    cellNotes: [{ rowId: 2, colId: 'q3', text: 'Two new hires from July' }],
  });
  if (args.nameBox) grid.goToCell('F1');
  return grid;
}

function ordersSheet(s: Scope, args: SheetArgs): Grid<Row> {
  s.note(
    'Amount is a formula column (ROUND(qty * price, 2)) and VAT builds on it; TAX is a function registered by a plugin. Type a formula into Note, e.g. =UPPER(customer) or =IF(qty > 10, "big", "small"); bad ones show #NAME?, #VALUE!, #DIV/0!. Conditional formats: Qty below 5 red, above 15 in the North bold (formula rule); Price on a color scale; VIP customers italic. Qty has a data bar, Trend a sparkline (hover a point).',
  );
  const cf = args.conditionalFormats;
  return s.grid<Row>({
    ...common(args),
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
      {
        field: 'customer',
        header: 'Customer',
        width: 150,
        conditionalFormats: cf
          ? [{ when: ({ row }) => row.vip, style: { fontStyle: 'italic' } }]
          : undefined,
      },
      { field: 'region', header: 'Region', width: 90 },
      {
        field: 'qty',
        header: 'Qty',
        type: 'number',
        width: 110,
        renderer: 'bar',
        conditionalFormats: cf
          ? [
              { condition: { op: 'lt', value: 5 }, className: 'gn-cf-bad', stop: true },
              { formula: 'qty > 15 AND region = "North"', className: 'gn-cf-strong' },
              { condition: { op: 'gt', value: 15 }, className: 'gn-cf-good' },
            ]
          : undefined,
      },
      {
        field: 'price',
        header: 'Price',
        type: 'number',
        width: 100,
        numberFormat: money,
        conditionalFormats: cf
          ? [{ colorScale: { colors: ['#fde2e1', '#ffffff', '#d9f2e3'] } }]
          : undefined,
      },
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
        width: 100,
        formula: 'ROUND(amount * 0.1, 2)',
      },
      {
        colId: 'tax',
        header: 'TAX(amount, 0.08)',
        type: 'number',
        width: 140,
        formula: 'ROUND(TAX(amount, 0.08), 2)',
      },
      {
        colId: 'trend',
        header: 'Trend (12 mo)',
        width: 150,
        valueGetter: (r) =>
          args.sparkType === 'winloss' ? monthlyTrend(r.id).map((v) => v - 30) : monthlyTrend(r.id),
        renderer: 'sparkline',
        sparkline: { type: args.sparkType, labels: MONTHS },
        sortable: false,
        filter: false,
      },
      { field: 'note', header: 'Note (type =…)', width: 200, formulas: true },
    ],
    rowData: makeOrders(200).map((r, i): Row => ({
      ...r,
      note: i === 0 ? '=UPPER(customer)' : i === 1 ? '=qty / 0' : '',
    })),
    cellNotes: [
      { rowId: 1, colId: 'qty', text: 'Waiting for the supplier' },
      { rowId: 3, colId: 'customer', text: 'New customer, check credit limit' },
    ],
    cellFormats: [{ rowId: 1, colId: 'price', format: { bold: true, background: '#fef9c3' } }],
  });
}

function functionsSheet(s: Scope, args: SheetArgs): Grid<Row> {
  s.note(
    'About 200 spreadsheet functions are built in. The top four rows (A–C) are the data the formulas read; each Formula cell is editable: change it and see the result.',
  );
  const data = [
    [101, 'Kim', 10],
    [102, 'Ben', 20],
    [103, 'Ana', 30],
    [104, 'Joe', 40],
  ];
  let grid: Grid<Row> | null = null;
  grid = s.grid<Row>({
    ...common(args),
    columns: [
      { field: 'a', header: 'A', width: 70, type: 'number' },
      { field: 'b', header: 'B', width: 70 },
      { field: 'c', header: 'C', width: 70, type: 'number' },
      { field: 'what', header: 'What', width: 190 },
      { field: 'formula', header: 'Formula (edit me)', width: 420 },
      {
        colId: 'result',
        header: 'Result',
        width: 200,
        // works out the formula text of its row
        valueGetter: (row) => grid?.evaluateFormula(String(row.formula), row) ?? null,
        formatter: (v) =>
          v instanceof Date
            ? v.toDateString()
            : typeof v === 'number'
              ? String(Number(v.toPrecision(10)))
              : String(v ?? ''),
      },
    ],
    rowData: GALLERY.map(([f, what], i) => ({
      id: i + 1,
      a: data[i]?.[0] ?? null,
      b: data[i]?.[1] ?? null,
      c: data[i]?.[2] ?? null,
      what,
      formula: f.replace(/^=/, ''),
    })),
  });
  grid.refreshCells();
  grid.on('cellValuesChanged', () => grid?.refreshCells());
  return grid;
}

export const Spreadsheet: StoryObj<SheetArgs> = {
  args: {
    sheet: 'budget',
    columnLetters: true,
    rowNumbers: true,
    nameBox: true,
    formulaBar: true,
    notes: true,
    userFormatting: true,
    conditionalFormats: true,
    sparkType: 'area',
  },
  argTypes: {
    sheet: {
      control: {
        type: 'inline-radio',
        labels: {
          budget: 'budget (A1 references)',
          orders: 'orders (formula columns, formats, sparklines)',
          functions: 'function gallery',
        },
      },
      options: ['budget', 'orders', 'functions'],
    },
    columnLetters: cat('Spreadsheet bars'),
    rowNumbers: cat('Spreadsheet bars'),
    nameBox: cat('Spreadsheet bars'),
    formulaBar: cat('Spreadsheet bars'),
    notes: cat('Cells'),
    userFormatting: cat('Cells'),
    conditionalFormats: cat('Cells', { if: { arg: 'sheet', eq: 'orders' } }),
    sparkType: cat('Cells', {
      control: 'inline-radio',
      options: ['line', 'area', 'bar', 'winloss'],
      if: { arg: 'sheet', eq: 'orders' },
    }),
  },
  parameters: params(
    'Formulas, cell references and spreadsheet chrome: column letters, row numbers, a name box and a formula bar. Cells with a note have a corner mark (hover); with notes, right-click a cell or Shift+F2 to add one. With userFormatting, Ctrl+B / I / U and the cell menu format the selection; the buttons call setCellFormat. Pick a sheet in Controls.',
    [
      { sheet: 'orders', sparkType: 'winloss' },
      {
        sheet: 'functions',
        columnLetters: false,
        rowNumbers: false,
        nameBox: false,
        formulaBar: false,
        notes: false,
        userFormatting: false,
      },
    ],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid =
        args.sheet === 'orders'
          ? ordersSheet(s, args)
          : args.sheet === 'functions'
            ? functionsSheet(s, args)
            : budgetSheet(s, args);
      if (args.userFormatting) {
        const formats: Array<[string, Parameters<Grid<Row>['setCellFormat']>[1]]> = [
          ['Bold', { bold: true }],
          ['Red text', { color: '#dc2626' }],
          ['Yellow fill', { background: '#fef9c3' }],
          ['Center', { align: 'center' }],
          ['Clear format', null],
        ];
        for (const [label, format] of formats)
          s.button(bar, label, () => {
            const r = grid.getSelectedRange();
            if (r) grid.setCellFormat(r, format);
            else s.log('select some cells first');
          });
      }
      if (args.nameBox || args.columnLetters) {
        s.button(bar, 'Go to E7', () => s.log(`goToCell("E7") → ${grid.goToCell('E7')}`));
        s.button(bar, 'Address of focus', () => {
          const f = grid.getFocusedCell();
          s.log(f ? (grid.getCellAddress(f.rowId, f.colId) ?? '?') : 'no focused cell');
        });
      }
      grid.on('noteChanged', (e) =>
        s.log(`noteChanged ${e.rowId}/${e.colId}: ${e.text ?? '(deleted)'}`),
      );
      grid.on('cellFormatChanged', (e) =>
        s.log(`cellFormatChanged ${e.changes.length} cells (${e.source})`),
      );
    }),
};

// ------------------------------------------------------------------ charts

const SALES: Row[] = MONTHS.map((month, i) => ({
  id: i + 1,
  month,
  north: 120 + ((i * 37) % 80),
  south: 90 + ((i * 53) % 90),
  east: 60 + ((i * 29) % 70),
  margin: Math.round((0.12 + ((i * 7) % 10) / 100) * 1000) / 1000,
}));

const CHART_TYPES = [
  'bar',
  'line',
  'area',
  'stackedBar',
  'percentBar',
  'stackedArea',
  'combo',
  'scatter',
  'pie',
] as const;

export const Charts: StoryObj<{ type: (typeof CHART_TYPES)[number]; secondAxis: boolean }> = {
  args: { type: 'combo', secondAxis: true },
  argTypes: { type: { control: 'select', options: [...CHART_TYPES] } },
  parameters: params(
    'Range charts: the story charts the whole table; select Month and some number columns, then "Chart selection" for a chart of your own. Every type is in the panel: bar, line, area, stacked, 100%, stacked area, combo, scatter, pie. With secondAxis, Margin goes on a second value axis at the right. Edit a number: the chart follows until closed. (The pivot chart is in Data › Group, tree & pivot.)',
    [
      { type: 'pie', secondAxis: false },
      { type: 'scatter', secondAxis: false },
    ],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>(
        {
          columns: [
            { field: 'month', header: 'Month', width: 90 },
            { field: 'north', header: 'North', type: 'number', width: 90 },
            { field: 'south', header: 'South', type: 'number', width: 90 },
            { field: 'east', header: 'East', type: 'number', width: 90 },
            {
              field: 'margin',
              header: 'Margin',
              type: 'number',
              width: 90,
              numberFormat: { style: 'percent' },
            },
          ],
          rowData: SALES.map((r) => ({ ...r })),
          getRowId: (r) => r.id,
          editable: true,
        },
        { height: 240 },
      );
      const box = document.createElement('div');
      box.style.height = '340px';
      s.root.appendChild(box);
      const chart = grid.openChart({
        type: args.type,
        types: [...CHART_TYPES],
        title: 'Sales by region',
        container: box,
        range: { startRow: 0, endRow: 11, startCol: 0, endCol: 4 },
        series: args.secondAxis ? { margin: { type: 'line', axis: 'secondary' } } : {},
      });
      s.onCleanup(() => chart?.close());
      s.button(bar, 'Chart selection', () => {
        const c = grid.openChart({ type: args.type === 'combo' ? 'bar' : args.type });
        if (c) s.onCleanup(() => c.close());
        else s.log('select some cells first');
      });
      s.button(bar, 'getChartData → log', () => s.log(JSON.stringify(grid.getChartData())));
    }),
};
