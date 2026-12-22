import type { Meta, StoryObj } from '@storybook/html-vite';
import { argsWith, controlsFor, gridArgs, mergeControls } from '../docs/controls';
import { mount, params, type Row } from '../support';
import { budget, budgetColumns } from './sheet-data';

// The guide is spreadsheet-mode.mdx; these are the demos it shows.
const meta: Meta = { title: 'Spreadsheet/Spreadsheet mode' };
export default meta;

// the options on this page, as controls described from the core's comments
const tryControls = mergeControls(
  controlsFor('GridOptions', ['editable'], { args: { editable: true } }),
  controlsFor(
    'SpreadsheetOptions',
    ['columnLetters', 'rowNumbers', 'nameBox', 'formulaBar', 'cellMenu'],
    {
      prefix: 'spreadsheet.',
      category: 'spreadsheet',
      args: {
        'spreadsheet.columnLetters': true,
        'spreadsheet.rowNumbers': true,
        'spreadsheet.nameBox': true,
        'spreadsheet.formulaBar': true,
        'spreadsheet.cellMenu': true,
      },
    },
  ),
);

export const TryIt: StoryObj = {
  name: 'Try it',
  ...tryControls,
  parameters: params(
    'Turn the parts of spreadsheet mode on and off in Controls. Right-click a cell for the insert and delete items (they need editable).',
    [
      {
        editable: false,
        'spreadsheet.columnLetters': false,
        'spreadsheet.nameBox': false,
        'spreadsheet.cellMenu': false,
      },
    ],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        ...gridArgs(args),
        columns: budgetColumns,
        rowData: budget(),
        getRowId: (r) => r.id,
        spreadsheet: argsWith(args, 'spreadsheet.'),
      });
    }),
};

export const Basic: StoryObj = {
  parameters: params(
    'Column letters over the headers, row numbers, a name box and a formula bar. Click a cell: the name box shows its address and the formula bar its formula. Type B7 or A1:C3 into the name box (Ctrl+G) and press Enter to go there.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: budgetColumns,
        rowData: budget(),
        getRowId: (r) => r.id,
        editable: true,
        spreadsheet: true,
      });
    }),
};

export const Parts: StoryObj<{
  columnLetters: boolean;
  rowNumbers: boolean;
  nameBox: boolean;
  formulaBar: boolean;
}> = {
  name: 'Pick the parts',
  args: { columnLetters: true, rowNumbers: true, nameBox: false, formulaBar: true },
  parameters: params('Each part of spreadsheet mode can be turned off. Pick them in Controls.', [
    { columnLetters: false, rowNumbers: false, nameBox: true, formulaBar: false },
  ]),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: budgetColumns,
        rowData: budget(),
        getRowId: (r) => r.id,
        editable: true,
        spreadsheet: { ...args },
      });
    }),
};

export const GoTo: StoryObj = {
  name: 'Addresses from code',
  parameters: params(
    'goToCell focuses a cell or selects a range by address; getCellAddress gives the address of a cell; getCellAt the cell of an address.',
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
      s.button(bar, 'Go to F7', () => s.log(`goToCell("F7") → ${grid.goToCell('F7')}`));
      s.button(bar, 'Select A1:C4', () => s.log(`goToCell("A1:C4") → ${grid.goToCell('A1:C4')}`));
      s.button(bar, 'Address of the focused cell', () => {
        const f = grid.getFocusedCell();
        s.log(f ? (grid.getCellAddress(f.rowId, f.colId) ?? '?') : 'click a cell first');
      });
    }),
};

export const InsertColumns: StoryObj = {
  name: 'Insert and delete columns',
  parameters: params(
    'Right-click a cell: Insert column left / right, Delete column. Formulas follow: insert a column left of C and Total becomes =SUM(B1:F1). The buttons do the same from code, at Q2. Ctrl+Z undoes each in one step.',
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
      s.button(bar, 'Insert column left of Q2', () =>
        s.log(`insertColumn → ${grid.insertColumn('q2', 'left')}`),
      );
      s.button(bar, 'Delete Q2', () => s.log(`removeColumn → ${grid.removeColumn('q2')}`));
      grid.on('columnInserted', (e) => s.log(`columnInserted ${e.colId} at ${e.index}`));
      grid.on('columnRemoved', (e) => s.log(`columnRemoved ${e.colId}`));
    }),
};

export const InsertRows: StoryObj = {
  name: 'Insert and delete rows',
  parameters: params(
    'Right-click a cell or a row number: Insert row above / below, Delete row, Hide row. References follow: insert a row below Rent and the totals row sums one row more. The buttons insert from code.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      let next = 100;
      const grid = s.grid<Row>({
        columns: budgetColumns,
        rowData: budget(),
        getRowId: (r) => r.id,
        editable: true,
        spreadsheet: { newRow: () => ({ id: next++ }) },
      });
      s.button(bar, 'Insert a row below row 1', () =>
        s.log(`insertRow → ${grid.insertRow(1, 'below')?.id ?? null}`),
      );
      s.button(bar, 'Insert 2 rows below row 3', () =>
        s.log(`insertRows → ${grid.insertRows(3, 'below', 2).length} rows`),
      );
    }),
};
