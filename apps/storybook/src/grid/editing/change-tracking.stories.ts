import type { Meta, StoryObj } from '@storybook/html-vite';
import type { ColumnDef, Grid } from 'gridnova';
import { controlsFor, gridArgs } from '../../docs/controls';
import {
  delay,
  makeOrders,
  mount,
  orderColumns,
  params,
  type Row,
  type Scope,
} from '../../support';

// The guide is change-tracking.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Editing/Change tracking & saving' };
export default meta;

const columns: ColumnDef<Row>[] = orderColumns.map((c) =>
  'field' in c && c.field === 'customer' ? { ...c, required: true } : c,
);

let nextId = 1000;
const newRow = (): Row => {
  nextId++;
  return { id: nextId, code: `NEW-${nextId}`, customer: '', qty: 1 };
};

/** Add and Delete buttons, and a line that counts the unsaved changes. */
function editButtons(s: Scope, bar: HTMLElement, grid: Grid<Row>): void {
  s.button(bar, '+ Add row', () => grid.addRows([newRow()], { focus: true }));
  s.button(bar, 'Delete selected', () => grid.deleteRows());
  const count = document.createElement('span');
  bar.appendChild(count);
  const update = () => {
    const c = grid.getChanges();
    count.textContent = grid.hasChanges()
      ? `${c.added.length} added · ${c.changed.length} changed · ${c.deleted.length} deleted`
      : 'no changes';
  };
  update();
  grid.on('historyChanged', update);
  grid.on('changesCommitted', update);
  grid.on('changesReverted', update);
}

// the options on this page, as controls described from the core's comments
const tryControls = controlsFor('GridOptions', ['statusColumn', 'hideDeletedRows'], {
  args: { statusColumn: true },
});

export const TryIt: StoryObj = {
  name: 'Try it',
  ...tryControls,
  parameters: params(
    'Change the options in Controls. Edit, add and delete rows, then Save (to a pretend server, 300 ms), Commit or Discard.',
    [{ statusColumn: false, hideDeletedRows: true }],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        ...gridArgs(args),
        columns,
        rowData: makeOrders(40),
        getRowId: (r) => r.id,
        editable: true,
        checkboxColumn: true,
        rowSelection: 'multiple',
        onSave: async ({ rows }) => {
          await delay(300);
          s.log(`onSave ${rows.map((r) => `${r.id}:${r._status}`).join(', ')}`);
        },
      });
      editButtons(s, bar, grid);
      s.button(bar, 'Save', async () => {
        const r = await grid.save();
        s.log(`save → ok: ${r.ok}${r.reason ? `, reason: ${r.reason}` : ''}`);
      });
      s.button(bar, 'Commit', () => grid.commitChanges());
      s.button(bar, 'Discard', () => grid.revertChanges());
    }),
};

export const Basic: StoryObj = {
  parameters: params(
    'The status column shows I for an added row, U for a changed one and D for a deleted one, until the changes are committed. Edit, add and delete, then Commit or Discard.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns,
        rowData: makeOrders(40),
        getRowId: (r) => r.id,
        editable: true,
        statusColumn: true,
        checkboxColumn: true,
        rowSelection: 'multiple',
      });
      editButtons(s, bar, grid);
      s.button(bar, 'Commit', () => grid.commitChanges());
      s.button(bar, 'Discard', () => grid.revertChanges());
    }),
};

export const ReadChanges: StoryObj = {
  name: 'Read the changes',
  parameters: params(
    'getChanges() gives the added, changed and deleted rows; getSaveData() one list with _status I / U / D, as a save handler gets it.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns,
        rowData: makeOrders(40),
        getRowId: (r) => r.id,
        editable: true,
        statusColumn: true,
        checkboxColumn: true,
        rowSelection: 'multiple',
      });
      editButtons(s, bar, grid);
      s.button(bar, 'getChanges()', () => {
        const c = grid.getChanges();
        s.log(
          `added ${c.added.map((r) => r.id).join(',') || '-'} · changed ${c.changed.map((r) => r.id).join(',') || '-'} · deleted ${c.deleted.map((r) => r.id).join(',') || '-'}`,
        );
      });
      s.button(bar, 'getSaveData()', () =>
        s.log(JSON.stringify(grid.getSaveData().map((r) => ({ id: r.id, _status: r._status })))),
      );
    }),
};

export const Save: StoryObj = {
  parameters: params(
    'Save validates (a blank Customer stops it), sends the changes to onSave and commits. The pretend server gives new rows a code and refuses customers named "error"; then the changes stay and the cell is marked.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns,
        rowData: makeOrders(40),
        getRowId: (r) => r.id,
        editable: true,
        statusColumn: true,
        checkboxColumn: true,
        rowSelection: 'multiple',
        onSave: async ({ rows }) => {
          await delay(500);
          s.log(`onSave ${rows.map((r) => `${r.id}:${r._status}`).join(', ')}`);
          return {
            updates: rows
              .filter((r) => r._status === 'I')
              .map((r) => ({ rowId: r.id, values: { code: `SO-${r.id}` } })),
            errors: rows
              .filter((r) => r._status !== 'D' && /error/i.test(String(r.customer)))
              .map((r) => ({
                rowId: r.id,
                colId: 'customer',
                message: 'The server refused this customer',
              })),
          };
        },
      });
      editButtons(s, bar, grid);
      s.button(bar, 'Save', async () => {
        const r = await grid.save();
        s.log(`save → ok: ${r.ok}, saved: ${r.saved}${r.reason ? `, reason: ${r.reason}` : ''}`);
      });
      s.button(bar, 'Discard', () => grid.revertChanges());
      grid.on('saveStart', () => s.log('saveStart'));
    }),
};

export const BeforeSave: StoryObj = {
  name: 'Refuse a save',
  parameters: params(
    'beforeSave sees the payload after validation. Here a save that deletes more than two rows is cancelled; save() then resolves with reason "cancelled".',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns,
        rowData: makeOrders(40),
        getRowId: (r) => r.id,
        editable: true,
        statusColumn: true,
        checkboxColumn: true,
        rowSelection: 'multiple',
        onSave: () => s.log('onSave'),
      });
      editButtons(s, bar, grid);
      s.button(bar, 'Save', async () => {
        const r = await grid.save();
        s.log(`save → ok: ${r.ok}${r.reason ? `, reason: ${r.reason}` : ''}`);
      });
      grid.on('beforeSave', (e) => {
        if (e.payload.deleted.length > 2) {
          e.cancel();
          s.log(`beforeSave cancelled: ${e.payload.deleted.length} deletions`);
        }
      });
    }),
};
