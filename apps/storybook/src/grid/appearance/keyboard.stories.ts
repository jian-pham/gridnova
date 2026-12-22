import type { Meta, StoryObj } from '@storybook/html-vite';
import { DEFAULT_KEY_BINDINGS } from 'gridnova';
import { makeOrders, mount, orderColumns, params, type Row } from '../../support';

// The guide is keyboard.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Appearance/Keyboard' };
export default meta;

export const Basic: StoryObj = {
  parameters: params(
    'Click a cell, then use the arrows, Tab, Home / End, PageUp / PageDown and Ctrl + arrows to move; Shift + arrows extends the range; Enter or typing edits; Ctrl+C / Ctrl+V copy and paste; Ctrl+Z undoes; Ctrl+F finds.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(200),
        getRowId: (r) => r.id,
        editable: true,
      });
    }),
};

export const Header: StoryObj = {
  name: 'Header keyboard',
  parameters: params(
    'Up on the first row moves into the header. There: Left / Right move, Enter sorts, Alt+Down opens the filter popup, Alt+Right / Alt+Left widen and narrow the column, Shift+F10 opens the header menu, Escape goes back to the rows. Resizes are logged.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(200),
        getRowId: (r) => r.id,
      });
      grid.on('columnResized', (e) => s.log(`columnResized ${e.colId} → ${e.width}px`));
    }),
};

export const Remap: StoryObj = {
  name: "Moving the grid's keys",
  parameters: params(
    'keyBindings moves find to Ctrl+Shift+F (Ctrl+F is left to the browser), lets only Delete clear (not Backspace) and turns paste off.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(200),
        getRowId: (r) => r.id,
        editable: true,
        keyBindings: {
          find: 'Mod+Shift+F',
          clear: ['Delete'],
          paste: null,
        },
      });
      s.log(`defaults: ${JSON.stringify(DEFAULT_KEY_BINDINGS).slice(0, 200)}…`);
    }),
};

export const Shortcuts: StoryObj = {
  name: 'Shortcuts of your own',
  parameters: params(
    'registerShortcut adds actions: Ctrl+S "saves" (also while a cell editor is open), F9 logs the focused cell. Returning false leaves a key to the grid.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(200),
        getRowId: (r) => r.id,
        editable: true,
      });
      s.onCleanup(
        grid.registerShortcut(
          'Mod+S',
          () => {
            if (grid.isEditing && !grid.stopEditing()) return;
            s.log(`Ctrl+S: ${grid.getChanges().changed.length} changed rows`);
            grid.commitChanges();
          },
          { inEditors: true },
        ),
      );
      s.onCleanup(
        grid.registerShortcut('F9', () => s.log(`F9 on ${JSON.stringify(grid.getFocusedCell())}`)),
      );
    }),
};

export const CellKeyDown: StoryObj = {
  name: 'Reacting to any key',
  parameters: params(
    'cellKeyDown runs before the grid handles a key. Here Enter on the Customer column is replaced: it logs the customer instead of editing; e.event.preventDefault() stops the grid.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(200),
        getRowId: (r) => r.id,
        editable: true,
      });
      grid.on('cellKeyDown', (e) => {
        if (e.event.key === 'Enter' && e.column.colId === 'customer') {
          e.event.preventDefault();
          s.log(`Enter on ${String(e.value)}`);
        }
      });
    }),
};
