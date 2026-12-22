import type { Meta, StoryObj } from '@storybook/html-vite';
import { controlsFor } from '../../docs/controls';
import { makeOrders, mount, orderColumns, params, type Row } from '../../support';

// The guide is cell-notes.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Rendering/Cell notes' };
export default meta;

const rows = makeOrders(100);

export const TryIt: StoryObj = {
  name: 'Try it',
  ...controlsFor('GridOptions', ['notes', 'tooltipDelay'], {
    args: { notes: true, tooltipDelay: 500 },
  }),
  parameters: params(
    'Change the options in Controls. With notes off the notes still show, but the cell menu and Shift+F2 no longer edit them. tooltipDelay is how long a hover waits before the note shows.',
    [{ notes: false }],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        ...args,
        columns: orderColumns,
        rowData: rows,
        getRowId: (r) => r.id,
        cellNotes: [
          { rowId: 1, colId: 'qty', text: 'Waiting for the supplier' },
          { rowId: 3, colId: 'customer', text: 'Call before delivery' },
        ],
      });
      grid.on('noteChanged', (e) =>
        s.log(`noteChanged ${e.rowId}/${e.colId} (${e.source}): ${e.text ?? 'deleted'}`),
      );
    }),
};

export const Basic: StoryObj = {
  parameters: params(
    'Cells with a note have a mark in the corner; hover one to read it. Right-click a cell (or press Shift+F2) to add, edit or delete a note.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: rows,
        getRowId: (r) => r.id,
        notes: true,
        cellNotes: [
          { rowId: 1, colId: 'qty', text: 'Waiting for the supplier' },
          { rowId: 3, colId: 'customer', text: 'Call before delivery' },
          { rowId: 4, colId: 'price', text: 'Price agreed by phone' },
        ],
      });
      grid.on('noteChanged', (e) =>
        s.log(`noteChanged ${e.rowId}/${e.colId} (${e.source}): ${e.text ?? 'deleted'}`),
      );
    }),
};

export const FromCode: StoryObj = {
  name: 'From code',
  parameters: params(
    'setNote sets or deletes a note, openNoteEditor opens the editor on a cell, getNotes lists them all. Notes are undone with Ctrl+Z like edits.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: rows,
        getRowId: (r) => r.id,
        notes: true,
      });
      s.button(bar, 'Note on order 2, Qty', () => grid.setNote(2, 'qty', 'Split into two parcels'));
      s.button(bar, 'Delete it', () => grid.setNote(2, 'qty', null));
      s.button(bar, 'Edit note on order 5, Price', () => grid.openNoteEditor(5, 'price'));
      s.button(bar, 'getNotes()', () => s.log(JSON.stringify(grid.getNotes())));
      grid.on('noteChanged', (e) =>
        s.log(`noteChanged ${e.rowId}/${e.colId}: ${e.text ?? 'deleted'}`),
      );
    }),
};

export const ReadOnly: StoryObj = {
  name: 'Read only',
  parameters: params(
    'Without notes: true, notes from cellNotes or setNote still show, but the user cannot add or change them: there is no cell menu entry and Shift+F2 does nothing.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: orderColumns,
        rowData: rows,
        getRowId: (r) => r.id,
        cellNotes: [
          { rowId: 1, colId: 'status', text: 'Paid by bank transfer' },
          { rowId: 2, colId: 'date', text: 'Moved from last week' },
        ],
      });
    }),
};
