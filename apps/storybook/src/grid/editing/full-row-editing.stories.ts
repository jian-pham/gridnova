import type { Meta, StoryObj } from '@storybook/html-vite';
import type { ColumnDef } from 'gridnova';
import { controlsFor, gridArgs } from '../../docs/controls';
import { makeOrders, mount, orderColumns, params, type Row } from '../../support';

// The guide is full-row-editing.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Editing/Full-row editing' };
export default meta;

const columns: ColumnDef<Row>[] = orderColumns.map((c): ColumnDef<Row> => {
  if (!('field' in c)) return c;
  if (c.field === 'code') return { ...c, editable: false };
  if (c.field === 'customer') return { ...c, required: true };
  if (c.field === 'qty') return { ...c, rules: [{ type: 'min', value: 1 }] };
  return c;
});

// the options on this page, as controls described from the core's comments
const tryControls = controlsFor('GridOptions', ['editType', 'rowEditActions'], {
  args: { editType: 'row' },
});

export const TryIt: StoryObj = {
  name: 'Try it',
  ...tryControls,
  parameters: params(
    'Change the options in Controls, then press Enter on a row (or use its Edit button). Customer is required and Qty must be at least 1: an invalid row stays open.',
    [{ editType: 'cell', rowEditActions: true }],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        ...gridArgs(args),
        columns,
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
        editable: true,
      });
      grid.on('rowEditStart', (e) => s.log(`rowEditStart ${e.node.id}`));
      grid.on('rowEditStop', (e) =>
        s.log(`rowEditStop ${e.node.id} ${e.cancelled ? 'cancelled' : 'saved'}`),
      );
      grid.on('validationError', (e) => s.log(`validationError ${e.colId}: ${e.message}`));
    }),
};

export const Basic: StoryObj = {
  parameters: params(
    'Enter, F2, typing or a double click opens an editor in every editable cell of the row. Tab moves between them, Enter saves the row as one undo step, Escape cancels it.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        columns,
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
        editable: true,
        editType: 'row',
      });
      grid.on('rowEditStart', (e) => s.log(`rowEditStart ${e.node.id}`));
      grid.on('rowEditStop', (e) =>
        s.log(`rowEditStop ${e.node.id} ${e.cancelled ? 'cancelled' : 'saved'}`),
      );
      grid.on('cellValuesChanged', (e) =>
        s.log(`cellValuesChanged (${e.source}) ${e.changes.length} cell(s)`),
      );
    }),
};

export const Actions: StoryObj = {
  name: 'Edit, Save and Cancel buttons',
  parameters: params(
    'rowEditActions adds a column pinned right with an Edit button on each row, and Save / Cancel on the row being edited. Here editType stays cell: the buttons edit whole rows, the keys single cells.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        columns,
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
        editable: true,
        rowEditActions: true,
      });
      grid.on('rowEditStop', (e) =>
        s.log(`rowEditStop ${e.node.id} ${e.cancelled ? 'cancelled' : 'saved'}`),
      );
    }),
};

export const Invalid: StoryObj = {
  name: 'Invalid rows stay open',
  parameters: params(
    'Customer is required and Qty at least 1; rowValidator refuses a Price over 1500 for VIP orders. Saving an invalid row keeps it open and marks its editors.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        columns,
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
        editable: true,
        editType: 'row',
        rowEditActions: true,
        rowValidator: (r) =>
          r.vip && Number(r.price) > 1500 ? { price: 'VIP orders are at most 1500' } : undefined,
      });
      grid.on('validationError', (e) => s.log(`validationError ${e.colId}: ${e.message}`));
    }),
};

export const FromCode: StoryObj = {
  name: 'From code',
  parameters: params(
    'startRowEdit opens a row (here row 3, in Qty); stopRowEdit saves it, or cancels it with true. isRowEditing says whether a row is open.',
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
      s.button(bar, 'Edit row 3', () => s.log(`startRowEdit → ${grid.startRowEdit(3, 'qty')}`));
      s.button(bar, 'Save', () => s.log(`stopRowEdit → ${grid.stopRowEdit()}`));
      s.button(bar, 'Cancel', () => s.log(`stopRowEdit(true) → ${grid.stopRowEdit(true)}`));
      s.button(bar, 'isRowEditing?', () => s.log(`isRowEditing: ${grid.isRowEditing}`));
    }),
};
