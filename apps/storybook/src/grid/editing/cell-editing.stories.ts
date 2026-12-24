import type { Meta, StoryObj } from '@storybook/html-vite';
import type { ColumnDef } from 'gridnova';
import { argsWith, controlsFor, gridArgs, mergeControls } from '../../docs/controls';
import { requiredIcon, requiredIconControl } from '../../docs/requiredIcon';
import { makeOrders, mount, orderColumns, params, type Row } from '../../support';

// The guide is cell-editing.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Editing/Cell editing' };
export default meta;

/** The order columns with the order code read-only. */
const columns: ColumnDef<Row>[] = orderColumns.map((c) =>
  'field' in c && c.field === 'code' ? { ...c, editable: false } : c,
);

// the options on this page, as controls described from the core's comments
const tryControls = controlsFor(
  'GridOptions',
  ['editable', 'editType', 'newRowPosition', 'hideDeletedRows'],
  { args: { editable: true } },
);

export const TryIt: StoryObj = {
  name: 'Try it',
  ...tryControls,
  parameters: params(
    'Change the options in Controls. Edit a cell, add a row under the focused one, tick rows and delete them: the log shows the events.',
    [
      { editType: 'row', newRowPosition: 'top', hideDeletedRows: true },
      { editType: 'form', newRowPosition: 'bottom' },
    ],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        ...gridArgs(args),
        columns,
        rowData: makeOrders(60),
        getRowId: (r) => r.id,
        checkboxColumn: true,
        rowSelection: 'multiple',
        statusColumn: true,
      });
      let next = 1000;
      s.button(bar, '+ Add row', () => {
        next++;
        grid.addRows([{ id: next, code: `NEW-${next}`, qty: 1 }], { focus: true });
      });
      s.button(bar, 'Delete selected', () => grid.deleteRows());
      s.button(bar, 'Restore all', () => grid.restoreRows(grid.getChanges().deleted));
      grid.on('cellValuesChanged', (e) =>
        s.log(`cellValuesChanged (${e.source}) ${e.changes.map((c) => c.colId).join(', ')}`),
      );
      grid.on('rowsAdded', (e) => s.log(`rowsAdded ${e.nodes.map((n) => n.id).join(', ')}`));
      grid.on('rowsDeleted', (e) => s.log(`rowsDeleted ${e.nodes.length}`));
    }),
};

export const Basic: StoryObj = {
  parameters: params(
    'Enter, F2, typing or a double click opens the editor. Enter saves and moves down, Tab saves and moves right, Escape cancels. Order is read-only.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        columns,
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
        editable: true,
      });
      grid.on('cellValueChanged', (e) =>
        s.log(
          `cellValueChanged ${e.colId}: ${JSON.stringify(e.oldValue)} → ${JSON.stringify(e.newValue)} (${e.source})`,
        ),
      );
    }),
};

export const PerCell: StoryObj = {
  name: 'Editable per cell',
  parameters: params(
    'Only Qty and Status are editable, and Qty only on orders that are not shipped: editable can be a function of the cell.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: orderColumns.map((c): ColumnDef<Row> => {
          if (!('field' in c)) return c;
          if (c.field === 'qty') return { ...c, editable: (p) => p.row.status !== 'shipped' };
          if (c.field === 'status') return { ...c, editable: true };
          return c;
        }),
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
      });
    }),
};

// which columns are required, their mark and the way to edit, as controls
const requiredControls = mergeControls(
  requiredIconControl,
  controlsFor('ColumnDef', ['required'], {
    prefix: 'customer.',
    category: 'Customer column',
    args: { 'customer.required': true },
  }),
  controlsFor('ColumnDef', ['required'], {
    prefix: 'qty.',
    category: 'Qty column',
    args: { 'qty.required': true },
  }),
  controlsFor('GridOptions', ['editType'], { args: { editType: 'cell' } }),
);

export const Required: StoryObj = {
  name: 'Required columns',
  ...requiredControls,
  parameters: params(
    'Customer and Qty are required: their headers carry a mark. Clear one of them and press Enter: the editor stays open and says why. Add row puts in an empty row, Check all marks what is missing in it. In Controls, choose the required columns, the mark, and editType form to see the mark in the row form.',
    [{ 'qty.required': false, 'icons.required': 'SVG star' }, { editType: 'form' }],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        ...gridArgs(args),
        columns: columns.map((c) =>
          'field' in c && (c.field === 'customer' || c.field === 'qty')
            ? { ...c, ...argsWith(args, `${c.field}.`) }
            : c,
        ),
        rowData: makeOrders(50),
        getRowId: (r) => r.id,
        editable: true,
        newRowPosition: 'top',
        icons: requiredIcon(args),
      });
      let next = 1000;
      s.button(bar, '+ Add row', () => {
        next++;
        grid.addRows([{ id: next, code: `NEW-${next}` }], { focus: true });
      });
      s.button(bar, 'Check all', () => s.log(`${grid.validate().length} value(s) missing`));
      grid.on('validationError', (e) => s.log(`validationError ${e.colId}: ${e.message}`));
    }),
};

export const Events: StoryObj = {
  name: 'Cancel or change an edit',
  parameters: params(
    'beforeEdit refuses to edit shipped orders. beforeCellValueChange upper-cases Customer and drops a negative Qty. The log shows what happened.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        columns,
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
        editable: true,
      });
      grid.on('beforeEdit', (e) => {
        if (e.row.status === 'shipped') {
          e.cancel();
          s.log(`beforeEdit cancelled: ${String(e.row.code)} is shipped`);
        }
      });
      grid.on('beforeCellValueChange', (e) => {
        for (const c of e.changes)
          if (c.colId === 'customer') c.newValue = String(c.newValue ?? '').toUpperCase();
        const before = e.changes.length;
        e.changes = e.changes.filter((c) => !(c.colId === 'qty' && Number(c.newValue) < 0));
        if (e.changes.length < before) s.log('beforeCellValueChange dropped a negative qty');
      });
      grid.on('cellValuesChanged', (e) =>
        s.log(`cellValuesChanged (${e.source}) ${e.changes.length} cell(s)`),
      );
    }),
};

export const AddDelete: StoryObj = {
  name: 'Add and delete rows',
  parameters: params(
    'Add puts a new row under the focused one and focuses it. Delete marks the ticked rows deleted (struck through); Restore brings them back. New rows that were never saved go away at once.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns,
        rowData: makeOrders(30),
        getRowId: (r) => r.id,
        editable: true,
        checkboxColumn: true,
        rowSelection: 'multiple',
        statusColumn: true,
      });
      let next = 1000;
      s.button(bar, '+ Add row', () => {
        next++;
        grid.addRows([{ id: next, code: `NEW-${next}`, qty: 1 }], { focus: true });
      });
      s.button(bar, 'Delete selected', () => s.log(`deleted ${grid.deleteRows().length} row(s)`));
      s.button(bar, 'Restore all', () => grid.restoreRows(grid.getChanges().deleted));
      grid.on('rowsAdded', (e) => s.log(`rowsAdded ${e.nodes.map((n) => n.id).join(', ')}`));
      grid.on('rowsDeleted', (e) => s.log(`rowsDeleted ${e.nodes.length}`));
    }),
};

export const FromCode: StoryObj = {
  name: 'From code',
  parameters: params(
    'startEditing opens an editor on a cell; setValue and updateRow write values as an edit would (they can be undone).',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns,
        rowData: makeOrders(50),
        getRowId: (r) => r.id,
        editable: true,
      });
      s.button(bar, 'Edit row 1, Customer', () => grid.startEditing(0, 1));
      s.button(bar, 'Set qty of row 2 to 99', () => grid.setValue(2, 'qty', 99));
      s.button(bar, 'Update row 3', () =>
        grid.updateRow(3, { customer: 'Updated Co.', vip: true }),
      );
      s.button(bar, 'Undo', () => grid.undo());
      grid.on('cellValuesChanged', (e) =>
        s.log(`cellValuesChanged (${e.source}) ${e.changes.map((c) => c.colId).join(', ')}`),
      );
    }),
};
