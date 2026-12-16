import type { Meta, StoryObj } from '@storybook/html-vite';
import type { Grid } from 'gridnova';
import { describe, mount, type Row } from '../support';

const meta: Meta = { title: 'Sheet' };
export default meta;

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

export const CellReferences: StoryObj = {
  name: 'Cell references (A1)',
  parameters: describe(
    'Columns are lettered A, B, C… in definition order and rows numbered from 1 in data order. Total is =SUM(B1:E1); the last row sums the columns; Note uses IF, AVERAGE with $ absolutes, TEXT and COUNTA. Edit a quarter and every formula that reads it follows. Sorting does not change what a formula reads.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const quarter = (field: string, header: string) => ({
        field,
        header,
        type: 'number' as const,
        width: 100,
        formulas: true,
        numberFormat: { maximumFractionDigits: 0 },
      });
      const grid = s.grid<Row>({
        columns: [
          { field: 'item', header: 'A · Item', width: 130 },
          quarter('q1', 'B · Q1'),
          quarter('q2', 'C · Q2'),
          quarter('q3', 'D · Q3'),
          quarter('q4', 'E · Q4'),
          { ...quarter('total', 'F · Total'), width: 120 },
          { field: 'note', header: 'G · Note', width: 220, formulas: true },
          {
            colId: 'share',
            header: 'H · Share',
            type: 'number',
            width: 100,
            formula: 'IF(ROW() <= 6, ROUND(total / SUM(F1:F6) * 100, 1), "")',
          },
        ],
        rowData: budget(),
        getRowId: (r) => r.id,
        editable: true,
        rowNumbers: true,
      });
      grid.on('cellValuesChanged', (e) =>
        s.log(
          e.changes
            .map((c) => `${c.colId} ${String(c.oldValue)} → ${String(c.newValue)}`)
            .join(', '),
        ),
      );
    }),
};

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

export const FunctionGallery: StoryObj = {
  name: 'Function gallery',
  parameters: describe(
    'About 200 spreadsheet functions are built in. The top four rows (A–C) are the data the formulas in column E read; each Formula cell is editable: change it and see the result.',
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
          { field: 'what', header: 'D · What', width: 190 },
          { field: 'formula', header: 'E · Formula (edit me)', width: 420 },
          {
            colId: 'result',
            header: 'F · Result',
            width: 200,
            // works out the formula text of its row
            valueGetter: (row) => grid?.evaluateFormula(String(row.formula), row) ?? null,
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
        getRowId: (r) => r.id,
        editable: true,
      });
      grid.refreshCells();
      grid.on('cellValuesChanged', () => grid?.refreshCells());
    }),
};

export const SpreadsheetMode: StoryObj<{
  columnLetters: boolean;
  rowNumbers: boolean;
  nameBox: boolean;
  formulaBar: boolean;
}> = {
  name: 'Spreadsheet mode',
  args: { columnLetters: true, rowNumbers: true, nameBox: true, formulaBar: true },
  parameters: describe(
    'spreadsheet: true adds column letters, row numbers, a name box and a formula bar. Click a cell: the name box shows its address and the formula bar its raw value or formula; edit there and press Enter. Type B7 or A1:C3 into the name box (Ctrl+G) and press Enter to go there. Click a letter to select the column.',
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const cell = (field: string, header: string) => ({
        field,
        header,
        type: 'number' as const,
        width: 100,
        formulas: true,
        numberFormat: { maximumFractionDigits: 0 },
      });
      const grid = s.grid<Row>({
        columns: [
          { field: 'item', header: 'Item', width: 130 },
          cell('q1', 'Q1'),
          cell('q2', 'Q2'),
          cell('q3', 'Q3'),
          cell('q4', 'Q4'),
          { ...cell('total', 'Total'), width: 120 },
          { field: 'note', header: 'Note', width: 220, formulas: true },
        ],
        rowData: budget(),
        getRowId: (r) => r.id,
        editable: true,
        spreadsheet: { ...args },
      });
      grid.goToCell('F1');
      s.button(bar, 'Go to E7', () => s.log(`goToCell("E7") → ${grid.goToCell('E7')}`));
      s.button(bar, 'Address of focus', () => {
        const f = grid.getFocusedCell();
        s.log(f ? `${grid.getCellAddress(f.rowId, f.colId)}` : 'no focused cell');
      });
    }),
};
