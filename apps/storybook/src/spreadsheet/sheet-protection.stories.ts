import type { Meta, StoryObj } from '@storybook/html-vite';
import type { Grid } from 'gridnova';
import { mount, params, type Row, type Scope } from '../support';
import { budget, budgetColumns } from './sheet-data';

// The guide is sheet-protection.mdx; these are the demos it shows.
const meta: Meta = { title: 'Spreadsheet/Sheet protection' };
export default meta;

/** The budget with its quarter cells unlocked (the totals row stays locked). */
function inputSheet(s: Scope): Grid<Row> {
  let next = 100;
  const grid = s.grid<Row>({
    columns: budgetColumns,
    rowData: budget(),
    getRowId: (r) => r.id,
    editable: true,
    enableRangeSelection: true,
    spreadsheet: { newRow: () => ({ id: next++ }) },
    userFormatting: true,
    // not protected yet, but "Locked" is in the format menu
    protection: false,
  });
  const cells = grid
    .getRowData()
    .filter((r) => r.item !== 'Total')
    .flatMap((r) => ['q1', 'q2', 'q3', 'q4'].map((colId) => ({ rowId: r.id, colId })));
  grid.setCellFormat(cells, { locked: false });
  grid.on('protectionBlocked', (e) =>
    s.log(`protectionBlocked: ${e.action} ${e.rowId}/${e.colId}`),
  );
  return grid;
}

export const Basic: StoryObj = {
  parameters: params(
    'The sheet is protected and only the quarter cells are unlocked: type into a quarter and it changes; type into Item, Total or the totals row and it is refused (logged). Sorting and filtering stay allowed.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const grid = inputSheet(s);
      grid.protectSheet({ allowSort: true, allowFilter: true });
    }),
};

export const ProtectUnprotect: StoryObj = {
  name: 'Protect and unprotect',
  parameters: params(
    'While the sheet is not protected, right-click a cell: Locked is in the format menu. Protect with or without a password; unprotecting with the wrong one returns false. The log shows protectionChanged.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = inputSheet(s);
      s.button(bar, 'Protect', () => grid.protectSheet({ allowSort: true }));
      s.button(bar, 'Protect with password "secret"', () =>
        grid.protectSheet({ password: 'secret' }),
      );
      s.button(bar, 'Unprotect', () => s.log(`unprotectSheet() → ${grid.unprotectSheet()}`));
      s.button(bar, 'Unprotect with "secret"', () =>
        s.log(`unprotectSheet("secret") → ${grid.unprotectSheet('secret')}`),
      );
      s.button(bar, 'getSheetProtection → log', () =>
        s.log(JSON.stringify(grid.getSheetProtection())),
      );
      grid.on('protectionChanged', (e) => s.log(`protectionChanged ${e.protected}`));
    }),
};

export const Allow: StoryObj = {
  name: 'What stays allowed',
  parameters: params(
    'allowFormatCells lets Ctrl+B / I / U and the format menu work on a protected sheet; allowInsertRows and allowDeleteRows keep the row items of the cell menu. Everything not allowed is refused.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const grid = inputSheet(s);
      grid.protectSheet({
        allowFormatCells: true,
        allowInsertRows: true,
        allowDeleteRows: true,
        allowSort: true,
      });
    }),
};
