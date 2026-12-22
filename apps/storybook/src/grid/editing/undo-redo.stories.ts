import type { Meta, StoryObj } from '@storybook/html-vite';
import type { ColumnDef } from 'gridnova';
import { controlsFor, gridArgs } from '../../docs/controls';
import { makeOrders, mount, orderColumns, params, type Row } from '../../support';

// The guide is undo-redo.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Editing/Undo & redo' };
export default meta;

const columns: ColumnDef<Row>[] = orderColumns.map((c) =>
  'field' in c && c.field === 'code' ? { ...c, editable: false } : c,
);

// the options on this page, as controls described from the core's comments
const tryControls = controlsFor('GridOptions', ['undoLimit', 'editType'], {
  args: { undoLimit: 3 },
});

export const TryIt: StoryObj = {
  name: 'Try it',
  ...tryControls,
  parameters: params(
    'Change the options in Controls, then make a few edits and undo them: only undoLimit steps are kept. With editType row or form, a whole saved row is one step.',
    [{ undoLimit: 100, editType: 'row' }],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        ...gridArgs(args),
        columns,
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
        editable: true,
        toolbar: ['undo', 'redo'],
      });
      grid.on('historyChanged', (e) =>
        s.log(`historyChanged canUndo: ${e.canUndo}, canRedo: ${e.canRedo}`),
      );
    }),
};

export const Basic: StoryObj = {
  parameters: params(
    'Edit, paste, fill or delete, then Ctrl+Z to undo and Ctrl+Y (or Ctrl+Shift+Z) to redo. The buttons are enabled from canUndo and canRedo, which historyChanged reports.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns,
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
        editable: true,
      });
      const undo = s.button(bar, 'Undo', () => grid.undo());
      const redo = s.button(bar, 'Redo', () => grid.redo());
      const update = () => {
        undo.disabled = !grid.canUndo;
        redo.disabled = !grid.canRedo;
      };
      update();
      grid.on('historyChanged', (e) => {
        update();
        s.log(`historyChanged canUndo: ${e.canUndo}, canRedo: ${e.canRedo}`);
      });
      grid.on('cellValuesChanged', (e) => {
        if (e.source === 'undo' || e.source === 'redo')
          s.log(`${e.source}: ${e.changes.length} cell(s)`);
      });
    }),
};

export const Toolbar: StoryObj = {
  name: 'In the toolbar',
  parameters: params(
    "The toolbar's undo and redo items, disabled when there is nothing to undo or redo.",
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns,
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
        editable: true,
        toolbar: ['undo', 'redo', 'spacer', 'search'],
      });
    }),
};

export const Limit: StoryObj = {
  name: 'Undo limit',
  parameters: params('undoLimit: 3 keeps only the last three steps.'),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns,
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
        editable: true,
        undoLimit: 3,
      });
      let n = 0;
      s.button(bar, 'Set qty of row 1', () => grid.setValue(1, 'qty', ++n));
      s.button(bar, 'Undo', () => grid.undo());
      grid.on('historyChanged', (e) => s.log(`canUndo: ${e.canUndo}`));
    }),
};
