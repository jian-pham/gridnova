import type { Meta, StoryObj } from '@storybook/html-vite';
import type { CellFormatPatch } from 'gridnova';
import { controlsFor, gridArgs } from '../docs/controls';
import { mount, params, type Row } from '../support';
import { budget, budgetColumns } from './sheet-data';

// The guide is cell-formats.mdx; these are the demos it shows.
const meta: Meta = { title: 'Spreadsheet/Cell formats' };
export default meta;

// the options on this page, as controls described from the core's comments
const tryControls = controlsFor('GridOptions', ['userFormatting', 'pasteFormats'], {
  args: { userFormatting: true },
});

export const TryIt: StoryObj = {
  name: 'Try it',
  ...tryControls,
  parameters: params(
    'With userFormatting on, select cells and press Ctrl+B, Ctrl+I or Ctrl+U, or right-click for the format items. With pasteFormats on, a paste from Excel or another grid takes its formats. The log shows cellFormatChanged.',
    [{ userFormatting: false, pasteFormats: true }],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        ...gridArgs(args),
        columns: budgetColumns,
        rowData: budget(),
        getRowId: (r) => r.id,
        editable: true,
        enableRangeSelection: true,
        cellFormats: [{ rowId: 3, colId: 'q3', format: { color: '#dc2626', bold: true } }],
      });
      grid.on('cellFormatChanged', (e) =>
        s.log(`cellFormatChanged ${e.source}: ${e.changes.length} cell(s)`),
      );
    }),
};

export const Basic: StoryObj = {
  parameters: params(
    'Formats set on single cells with cellFormats: the totals row bold with a fill, one figure in red, the Total column centred.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: budgetColumns,
        rowData: budget(),
        getRowId: (r) => r.id,
        cellFormats: [
          ...['item', 'q1', 'q2', 'q3', 'q4', 'total'].map((colId) => ({
            rowId: 7,
            colId,
            format: { bold: true, background: '#fef9c3' },
          })),
          { rowId: 3, colId: 'q3', format: { color: '#dc2626', italic: true } },
          { rowId: 1, colId: 'total', format: { align: 'center' as const, underline: true } },
        ],
      });
    }),
};

export const UserFormatting: StoryObj = {
  name: 'User formatting',
  parameters: params(
    'With userFormatting, select cells and press Ctrl+B, Ctrl+I or Ctrl+U, or right-click for bold, italic, underline, text color, fill, alignment and clear formats. The log shows cellFormatChanged.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        columns: budgetColumns,
        rowData: budget(),
        getRowId: (r) => r.id,
        editable: true,
        enableRangeSelection: true,
        spreadsheet: true,
        userFormatting: true,
      });
      grid.on('cellFormatChanged', (e) =>
        s.log(`cellFormatChanged ${e.changes.length} cells (${e.source})`),
      );
    }),
};

export const NumberFormats: StoryObj = {
  name: 'Number formats, borders and fonts',
  parameters: params(
    "A cell numberFormat is an Excel format code that wins over the column's format. Borders are CSS borders; fontFamily and fontSize (in points) change the type.",
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: budgetColumns,
        rowData: budget(),
        getRowId: (r) => r.id,
        cellFormats: [
          { rowId: 1, colId: 'q1', format: { numberFormat: '#,##0.00' } },
          { rowId: 2, colId: 'q1', format: { numberFormat: '0.0E+00' } },
          { rowId: 3, colId: 'q1', format: { numberFormat: '0' } },
          {
            rowId: 7,
            colId: 'total',
            format: { borderTop: '1px solid #111', borderBottom: '3px double #111', bold: true },
          },
          { rowId: 1, colId: 'item', format: { fontFamily: 'Georgia', fontSize: 13 } },
          {
            rowId: 2,
            colId: 'item',
            format: { gradient: 'linear-gradient(90deg, #dbeafe 0%, #ffffff 100%)' },
          },
        ],
      });
    }),
};

export const FromCode: StoryObj = {
  name: 'From code',
  parameters: params(
    'Select some cells, then press a button: setCellFormat formats them. A value sets that part, null removes it; null for the whole format clears it. Each is one undo step (Ctrl+Z).',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: budgetColumns,
        rowData: budget(),
        getRowId: (r) => r.id,
        editable: true,
        enableRangeSelection: true,
      });
      const formats: Array<[string, CellFormatPatch | null]> = [
        ['Bold', { bold: true }],
        ['Not bold', { bold: null }],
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
      s.button(bar, 'getCellFormats → log', () => s.log(JSON.stringify(grid.getCellFormats())));
    }),
};
