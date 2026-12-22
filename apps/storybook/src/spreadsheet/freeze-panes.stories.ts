import type { Meta, StoryObj } from '@storybook/html-vite';
import { argsWith, controlsFor, gridArgs, mergeControls } from '../docs/controls';
import { mount, params, type Row } from '../support';
import { ledger, ledgerColumns } from './sheet-data';

// The guide is freeze-panes.mdx; these are the demos it shows.
const meta: Meta = { title: 'Spreadsheet/Freeze panes' };
export default meta;

// the options on this page, as controls described from the core's comments
const tryControls = mergeControls(
  controlsFor('FreezePanes', ['rows', 'columns'], {
    prefix: 'freeze.',
    category: 'freeze',
    args: { 'freeze.rows': 2, 'freeze.columns': 1 },
  }),
  controlsFor('GridOptions', ['spreadsheet'], { args: { spreadsheet: true } }),
);

export const TryIt: StoryObj = {
  name: 'Try it',
  ...tryControls,
  parameters: params(
    'Change the frozen rows and columns in Controls, then scroll down and right. In spreadsheet mode the cell menu (right-click) has Freeze panes and Unfreeze panes; the log shows freezeChanged.',
    [{ 'freeze.rows': 0, 'freeze.columns': 0, spreadsheet: false }],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        ...gridArgs(args),
        columns: ledgerColumns(),
        rowData: ledger(300),
        getRowId: (r) => r.id,
        editable: true,
        freeze: argsWith(args, 'freeze.'),
      });
      grid.on('freezeChanged', (e) => s.log(`freezeChanged ${JSON.stringify(e.freeze)}`));
    }),
};

export const Basic: StoryObj<{ rows: number; columns: number }> = {
  args: { rows: 2, columns: 1 },
  argTypes: {
    rows: { control: { type: 'range', min: 0, max: 10 } },
    columns: { control: { type: 'range', min: 0, max: 6 } },
  },
  parameters: params(
    'The first two rows stay under the header and the Account column stays at the left while the rest scroll. Scroll down and right. Change the counts in Controls.',
    [
      { rows: 0, columns: 0 },
      { rows: 5, columns: 3 },
    ],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: ledgerColumns(),
        rowData: ledger(300),
        getRowId: (r) => r.id,
        editable: true,
        spreadsheet: true,
        freeze: { rows: args.rows, columns: args.columns },
      });
    }),
};

export const AtCell: StoryObj = {
  name: 'Freeze at a cell',
  parameters: params(
    "Click a cell and press the button: the rows above it and the columns left of it freeze, as Excel's Freeze Panes. Right-click a cell for the same items. The log shows freezeChanged.",
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: ledgerColumns(),
        rowData: ledger(300),
        getRowId: (r) => r.id,
        editable: true,
        spreadsheet: true,
      });
      s.button(bar, 'Freeze at the focused cell', () => {
        const f = grid.getFocusedCell();
        if (!f) return s.log('click a cell first');
        grid.freezePanes({ rowIndex: f.rowIndex, colIndex: f.colIndex });
      });
      s.button(bar, 'Freeze 3 rows', () => grid.freezePanes({ rows: 3, columns: 0 }));
      s.button(bar, 'Unfreeze', () => grid.freezePanes(null));
      s.button(bar, 'getFreeze → log', () => s.log(JSON.stringify(grid.getFreeze())));
      grid.on('freezeChanged', (e) => s.log(`freezeChanged ${JSON.stringify(e.freeze)}`));
    }),
};
