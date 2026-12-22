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

// the id keeps the story ids (and the e2e tests' URLs) from before the docs moved
const meta: Meta = { title: 'Showcase/Spreadsheet', id: 'spreadsheet', tags: ['autodocs'] };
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
      // one item is rich text: part of it bold and italic
      item:
        item === 'Software'
          ? { richText: [{ text: 'Soft' }, { text: 'ware', bold: true, italic: true }] }
          : item,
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
  pasteFormats: boolean;
  pasteMerges: boolean;
  conditionalFormats: boolean;
  sparkType: 'line' | 'area' | 'bar' | 'winloss';
  protection: boolean;
  links: boolean;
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
    pasteFormats: args.pasteFormats,
    // the sheet is protected after its input cells are unlocked (see the story's render)
    protection: args.protection ? false : undefined,
    pasteMerges: args.pasteMerges,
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
      { field: 'item', header: 'Item', width: 130, richText: true },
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
      ...(args.links
        ? [{ field: 'site', header: 'Site (link)', width: 230, renderer: 'link' as const }]
        : []),
    ],
    rowData: makeOrders(200).map((r, i): Row => ({
      ...r,
      note:
        i === 0
          ? '=UPPER(customer)'
          : i === 1
            ? '=qty / 0'
            : args.links && i === 2
              ? '=HYPERLINK("https://example.com/orders", "Order help")'
              : '',
      // the fourth address is not http, https or mailto: shown as text, never opened
      site:
        i === 3
          ? 'javascript:alert(1)'
          : i % 5 === 4
            ? `mailto:orders+${r.id}@example.com`
            : `https://example.com/orders/${r.id}`,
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
    pasteFormats: true,
    pasteMerges: true,
    conditionalFormats: true,
    sparkType: 'area',
    protection: false,
    links: false,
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
    pasteFormats: cat('Cells'),
    pasteMerges: cat('Cells'),
    conditionalFormats: cat('Cells', { if: { arg: 'sheet', eq: 'orders' } }),
    sparkType: cat('Cells', {
      control: 'inline-radio',
      options: ['line', 'area', 'bar', 'winloss'],
      if: { arg: 'sheet', eq: 'orders' },
    }),
    protection: cat('Protection', { if: { arg: 'sheet', eq: 'budget' } }),
    links: cat('Links', { if: { arg: 'sheet', eq: 'orders' } }),
  },
  parameters: params(
    'Formulas, cell references and spreadsheet chrome: column letters, row numbers, a name box and a formula bar. Cells with a note have a corner mark (hover); with notes, right-click a cell or Shift+F2 to add one. With userFormatting, Ctrl+B / I / U and the cell menu format the selection; the buttons call setCellFormat. Copy carries the formats as HTML (paste into Excel, Calc or Sheets); with pasteFormats a paste from them keeps bold, colors, borders and number formats. With links (orders sheet) the Site column links each order (a link renderer) and the third Note cell is a HYPERLINK formula: a click selects, Ctrl+click or Ctrl+Enter opens (beforeLinkOpen is logged); the javascript: address stays text. With protection (budget sheet) only the quarter cells can change: the others are locked, sort and filter are allowed, and Locked in the cell menu unlocks cells while the sheet is unprotected. In Item (richText) a paste keeps a word bold or red inside a cell; with pasteMerges merged cells stay merged. Software in the budget is rich text: edit it and the bold part stays bold. Pick a sheet in Controls.',
    [
      { sheet: 'orders', sparkType: 'winloss' },
      { protection: true },
      { sheet: 'orders', links: true },
      {
        sheet: 'functions',
        columnLetters: false,
        rowNumbers: false,
        nameBox: false,
        formulaBar: false,
        notes: false,
        userFormatting: false,
        pasteFormats: false,
        pasteMerges: false,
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
      if (args.protection && args.sheet === 'budget') {
        // the quarters are the input cells: unlocked, then the sheet is protected
        const cells = grid
          .getRowData()
          .flatMap((r) => ['q1', 'q2', 'q3', 'q4'].map((colId) => ({ rowId: r.id, colId })));
        grid.setCellFormat(cells, { locked: false });
        const protect = () => grid.protectSheet({ allowSort: true, allowFilter: true });
        protect();
        s.button(bar, 'Protect sheet', protect);
        s.button(bar, 'Unprotect sheet', () =>
          s.log(`unprotectSheet() → ${grid.unprotectSheet()}`),
        );
        grid.on('protectionBlocked', (e) =>
          s.log(`protectionBlocked: ${e.action} ${e.rowId}/${e.colId}`),
        );
      }
      grid.on('beforeLinkOpen', (e) => s.log(`beforeLinkOpen: ${e.rowId}/${e.colId} ${e.url}`));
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
  'doughnut',
  'histogram',
  'waterfall',
  'treemap',
  'heatmap',
  'radar',
  'boxPlot',
] as const;

export const Charts: StoryObj<{
  type: (typeof CHART_TYPES)[number];
  secondAxis: boolean;
  crossFilter: boolean;
  dataLabels: boolean;
}> = {
  args: { type: 'combo', secondAxis: true, crossFilter: true, dataLabels: false },
  argTypes: { type: { control: 'select', options: [...CHART_TYPES] } },
  parameters: params(
    'Range charts: the story charts the whole table; select Month and some number columns, then "Chart selection" for a chart of your own. Every type is in the panel: bar, line, area, stacked, 100%, stacked area, combo, scatter, pie, doughnut, histogram, waterfall, treemap, heatmap, radar, box plot. With secondAxis, Margin goes on a second value axis at the right. "Format" opens the format panel (series shown, colors, legend, data labels, axis titles and range); ⤓ downloads a PNG or SVG. With crossFilter, a click on a month\'s bar filters the grid to that month; a second click clears it. The plot is one Tab stop: the arrow keys move between the marks (Left / Right along a series, Up / Down across the series), each read out, and Enter filters as a click does. The export buttons put the chart into an Excel file or a PDF. Edit a number: the chart follows until closed. (The pivot chart is in Data › Group, tree & pivot.)',
    [
      { type: 'pie', secondAxis: false, crossFilter: true, dataLabels: true },
      { type: 'waterfall', secondAxis: false, crossFilter: false, dataLabels: true },
      { type: 'heatmap', secondAxis: false, crossFilter: true, dataLabels: false },
      { type: 'boxPlot', secondAxis: false, crossFilter: false, dataLabels: false },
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
        crossFilter: args.crossFilter,
        format: args.dataLabels ? { dataLabels: true } : {},
      });
      s.onCleanup(() => chart?.close());
      s.button(bar, 'Excel with the chart', () =>
        grid.exportExcel({ fileName: 'sales', charts: chart ? [chart] : [] }),
      );
      s.button(bar, 'PDF with the chart', () =>
        grid.exportPdf({ fileName: 'sales', title: 'Sales', charts: chart ? [chart] : [] }),
      );
      s.button(bar, 'Chart selection', () => {
        const c = grid.openChart({ type: args.type === 'combo' ? 'bar' : args.type });
        if (c) s.onCleanup(() => c.close());
        else s.log('select some cells first');
      });
      s.button(bar, 'getChartData → log', () => s.log(JSON.stringify(grid.getChartData())));
    }),
};

// ------------------------------------------------------------------ freeze, merge, workbook

/** A long sheet of numbers: enough rows and columns to scroll past frozen panes. */
function ledger(count: number): Row[] {
  return Array.from({ length: count }, (_, i) => {
    const n = i + 1;
    const row: Row = { id: n, account: `Account ${String(n).padStart(3, '0')}` };
    MONTHS.forEach((m, j) => (row[m.toLowerCase()] = 100 + ((n * 37 + j * 53) % 900)));
    row.total = `=SUM(B${n}:M${n})`;
    return row;
  });
}

const ledgerColumns = (): ColumnDef<Row>[] => [
  { field: 'account', header: 'Account', width: 130 },
  ...MONTHS.map((m): ColumnDef<Row> => ({
    field: m.toLowerCase(),
    header: m,
    type: 'number',
    width: 90,
    formulas: true,
  })),
  { field: 'total', header: 'Total', type: 'number', width: 110, formulas: true },
];

export const FreezePanes: StoryObj<{ rows: number; columns: number }> = {
  args: { rows: 2, columns: 1 },
  argTypes: {
    rows: { control: { type: 'range', min: 0, max: 10 } },
    columns: { control: { type: 'range', min: 0, max: 6 } },
  },
  parameters: params(
    'Freeze panes, as in Excel: the first rows stay under the header while the rest scroll, and the first data columns are pinned left. Scroll down and right. Right-click a cell and pick "Freeze panes" to freeze the rows above and the columns left of it, or "Unfreeze panes". Frozen rows are real rows: click, select, edit and drag a range across their edge.',
    [
      { rows: 0, columns: 0 },
      { rows: 5, columns: 3 },
    ],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: ledgerColumns(),
        rowData: ledger(300),
        getRowId: (r) => r.id,
        editable: true,
        enableRangeSelection: true,
        spreadsheet: true,
        freeze: { rows: args.rows, columns: args.columns },
      });
      s.button(bar, 'Freeze at the focused cell', () => {
        const f = grid.getFocusedCell();
        if (!f) return s.log('click a cell first');
        grid.freezePanes({ rowIndex: f.rowIndex, colIndex: f.colIndex });
      });
      s.button(bar, 'Unfreeze', () => grid.freezePanes(null));
      s.button(bar, 'Go to M250', () => grid.goToCell('M250'));
      grid.on('freezeChanged', (e) => s.log(`freezeChanged ${JSON.stringify(e.freeze)}`));
    }),
};

/** A report with titles and labels over several cells, as a sheet would merge them. */
function report(): Row[] {
  const rows: Row[] = [
    { id: 'title', label: 'Sales report 2026' },
    { id: 'head', label: 'Region', h1: 'First half', h3: 'Second half' },
  ];
  ['North', 'South', 'East', 'West'].forEach((region, i) => {
    const n = rows.length + 1;
    rows.push({
      id: region,
      label: region,
      h1: 400 + ((i * 130) % 300),
      h2: 300 + ((i * 170) % 250),
      h3: 450 + ((i * 90) % 280),
      h4: 380 + ((i * 210) % 260),
      total: `=SUM(B${n}:E${n})`,
    });
  });
  const first = 3;
  const last = rows.length;
  rows.push({
    id: 'sum',
    label: 'Total',
    h1: `=SUM(B${first}:B${last})`,
    h2: `=SUM(C${first}:C${last})`,
    h3: `=SUM(D${first}:D${last})`,
    h4: `=SUM(E${first}:E${last})`,
    total: `=SUM(F${first}:F${last})`,
  });
  return rows;
}

export const MergeCells: StoryObj<{ merged: boolean }> = {
  args: { merged: true },
  parameters: params(
    'Merged cells: the title runs over every column, each half-year heading over two. A merged box shows and edits the value of its top-left cell; the covered cells are read-only and copy blank. Select a range and right-click → "Merge cells", or a merged box → "Unmerge cells". Selections that touch a box grow to hold it. Excel export keeps the merges.',
    [{ merged: false }],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const num = (field: string, header: string): ColumnDef<Row> => ({
        field,
        header,
        type: 'number',
        width: 100,
        formulas: true,
      });
      const grid = s.grid<Row>({
        columns: [
          { field: 'label', header: 'Label', width: 140 },
          num('h1', 'Q1'),
          num('h2', 'Q2'),
          num('h3', 'Q3'),
          num('h4', 'Q4'),
          num('total', 'Total'),
        ],
        rowData: report(),
        getRowId: (r) => r.id,
        editable: true,
        enableRangeSelection: true,
        spreadsheet: true,
        mergeCells: args.merged
          ? [
              { rowId: 'title', colId: 'label', rowSpan: 1, colSpan: 6 },
              { rowId: 'head', colId: 'h1', rowSpan: 1, colSpan: 2 },
              { rowId: 'head', colId: 'h3', rowSpan: 1, colSpan: 2 },
              { rowId: 'North', colId: 'total', rowSpan: 2, colSpan: 1 },
            ]
          : undefined,
        cellFormats: [
          { rowId: 'title', colId: 'label', format: { bold: true, align: 'center' } },
          { rowId: 'head', colId: 'h1', format: { bold: true, align: 'center' } },
          { rowId: 'head', colId: 'h3', format: { bold: true, align: 'center' } },
        ],
      });
      s.button(bar, 'Merge selection', () => s.log(`mergeCells → ${grid.mergeCells()}`));
      s.button(bar, 'Unmerge selection', () => s.log(`unmergeCells → ${grid.unmergeCells()}`));
      s.button(bar, 'Merged areas → log', () => s.log(JSON.stringify(grid.getMergedCells())));
      s.button(bar, 'Export Excel', () => void grid.exportExcel({ fileName: 'merged' }));
      grid.on('mergedCellsChanged', (e) => s.log(`mergedCellsChanged ${e.merges.length} areas`));
    }),
};

export const Workbook: StoryObj<{ tabs: boolean; dateSerials: boolean }> = {
  args: { tabs: true, dateSerials: false },
  parameters: params(
    'A workbook: a grid per sheet with tabs under them. Orders reads the other sheet: Net is =C1*D1, Gross adds VAT from Rates!B1, and Discounted uses the workbook name Discount (Rates!$B$2). Edit a rate and switch back: Orders follows. Double-click a tab (or F2) to rename it; formulas follow the new name. The + tab adds a sheet. In Orders, right-click to insert or delete columns, and try =SEQUENCE(3) in an empty Note cell to see a spill. Copy a formula in one sheet and paste it in the other: its references move, as in Excel.',
    [{ tabs: false, dateSerials: true }],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const orders: Row[] = ['Laptop', 'Phone', 'Tablet', 'Monitor', 'Keyboard'].map(
        (product, i) => {
          const n = i + 1;
          return {
            id: n,
            product,
            date: new Date(2026, i, 10 + i),
            qty: 1 + ((i * 3) % 7),
            price: 120 + ((i * 260) % 900),
            net: `=C${n}*D${n}`,
            gross: `=E${n}*(1+Rates!B1)`,
            discounted: `=F${n}*(1-Discount)`,
            note: '',
          };
        },
      );
      const book = s.workbook({
        tabs: args.tabs,
        names: { Discount: 'Rates!$B$2' },
        newSheet: () => ({
          columns: [
            { field: 'col1', header: 'A', formulas: true, width: 120 },
            { field: 'col2', header: 'B', formulas: true, width: 120 },
          ],
          rowData: Array.from({ length: 20 }, () => ({})),
          editable: true,
          spreadsheet: true,
        }),
        sheets: [
          {
            name: 'Orders',
            options: {
              columns: [
                { field: 'product', header: 'Product', width: 120 },
                { field: 'date', header: 'Date', type: 'date', width: 110 },
                { field: 'qty', header: 'Qty', type: 'number', width: 70, formulas: true },
                { field: 'price', header: 'Price', type: 'number', width: 90, formulas: true },
                { field: 'net', header: 'Net', type: 'number', width: 100, formulas: true },
                { field: 'gross', header: 'Gross', type: 'number', width: 100, formulas: true },
                {
                  field: 'discounted',
                  header: 'Discounted',
                  type: 'number',
                  width: 110,
                  formulas: true,
                },
                { field: 'note', header: 'Note (type =…)', width: 160, formulas: true },
              ],
              rowData: orders,
              getRowId: (r: Row) => r.id,
              editable: true,
              enableRangeSelection: true,
              spreadsheet: true,
              dateSerials: args.dateSerials,
            },
          },
          {
            name: 'Rates',
            options: {
              columns: [
                { field: 'name', header: 'Name', width: 140 },
                { field: 'value', header: 'Value', type: 'number', width: 100, formulas: true },
              ],
              rowData: [
                { id: 1, name: 'VAT', value: 0.1 },
                { id: 2, name: 'Discount', value: 0.05 },
              ],
              getRowId: (r: Row) => r.id,
              editable: true,
              spreadsheet: true,
            },
          },
        ],
      });
      for (const name of ['Orders', 'Rates'])
        s.button(bar, `Show ${name}`, () => book.setActiveSheet(name));
      s.button(bar, 'Set VAT to 20%', () => {
        book.getSheet('Rates')!.setValue(1, 'value', 0.2);
        s.log('Rates!B1 = 0.2; Orders works its Gross column out again');
      });
      s.button(bar, 'Export workbook', () => void book.exportExcel('workbook'));
      book.on('sheetActivated', (e) => s.log(`sheetActivated ${e.name}`));
      book.on('sheetRenamed', (e) => s.log(`sheetRenamed ${e.from} → ${e.to}`));
      book.on('sheetAdded', (e) => s.log(`sheetAdded ${e.name}`));
    }),
};
