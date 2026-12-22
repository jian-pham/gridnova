import type { Meta, StoryObj } from '@storybook/html-vite';
import { mount, params, type Row } from '../support';
import { ledger, ledgerColumns } from './sheet-data';

// The guide is freeze-panes.mdx; these are the demos it shows.
const meta: Meta = { title: 'Spreadsheet/Freeze panes' };
export default meta;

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
