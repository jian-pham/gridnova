import type { Meta, StoryObj } from '@storybook/html-vite';
import type { ColumnDef, RowFormLayout } from 'gridnova';
import { argsWith, controlsFor, gridArgs, mergeControls } from '../../docs/controls';
import { requiredIcon, requiredIconControl } from '../../docs/requiredIcon';
import { delay, makeOrders, mount, orderColumns, params, type Row } from '../../support';

// The guide is row-form.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Editing/Row form' };
export default meta;

const columns: ColumnDef<Row>[] = orderColumns.map((c): ColumnDef<Row> => {
  if (!('field' in c)) return c;
  if (c.field === 'code') return { ...c, editable: false };
  if (c.field === 'customer') return { ...c, required: true };
  return c;
});

let nextId = 1000;

// the options on this page, as controls described from the core's comments
const tryControls = mergeControls(
  controlsFor('GridOptions', ['editType'], { args: { editType: 'form' } }),
  controlsFor('RowFormLayout', ['columns'], {
    prefix: 'form.',
    category: 'form (layout)',
    args: { 'form.columns': 2 },
  }),
  requiredIconControl,
);

export const TryIt: StoryObj = {
  name: 'Try it',
  ...tryControls,
  parameters: params(
    'Change the options in Controls, then press Enter on a row, or use Add in form. form.columns is the number of fields per line, 1 to 4; icons.required is the mark of Customer, which is required.',
    [{ editType: 'cell', 'form.columns': 4 }, { 'icons.required': 'SVG star' }],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        ...gridArgs(args),
        form: argsWith(args, 'form.') as RowFormLayout,
        icons: requiredIcon(args),
        columns,
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
        editable: true,
        statusColumn: true,
      });
      s.button(bar, '+ Add in form…', async () => {
        nextId++;
        const row = await grid.openRowForm(null, {
          initial: { id: nextId, code: `NEW-${nextId}`, qty: 1 },
        });
        s.log(row ? `added ${String(row.id)}` : 'add cancelled');
      });
      grid.on('rowFormSaved', (e) => s.log(`rowFormSaved ${e.node.id}${e.isNew ? ' (new)' : ''}`));
    }),
};

export const Basic: StoryObj = {
  parameters: params(
    'With editType: form, Enter, F2, typing or a double click opens the row in a dialog with a field per column. Save writes the changed fields as one undo step; Escape or Cancel discards them.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        columns,
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
        editable: true,
        editType: 'form',
      });
      grid.on('rowFormSaved', (e) => s.log(`rowFormSaved ${e.node.id}${e.isNew ? ' (new)' : ''}`));
      grid.on('rowFormClose', (e) => s.log(`rowFormClose ${e.row ? 'saved' : 'cancelled'}`));
    }),
};

export const FromCode: StoryObj = {
  name: 'Add and edit from code',
  parameters: params(
    'openRowForm(null, { initial }) adds a row; openRowForm(id, { focus, title }) edits one. Both resolve with the saved row, or null when cancelled. Here editType stays cell.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns,
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
        editable: true,
        statusColumn: true,
      });
      s.button(bar, '+ Add in form…', async () => {
        nextId++;
        const row = await grid.openRowForm(null, {
          initial: { id: nextId, code: `NEW-${nextId}`, qty: 1, region: 'North' },
        });
        s.log(row ? `added ${String(row.id)}` : 'add cancelled');
      });
      s.button(bar, 'Edit focused row…', async () => {
        const f = grid.getFocusedCell();
        const row = await grid.openRowForm(f ? f.rowId : 1, {
          focus: 'qty',
          title: 'Change the order',
        });
        s.log(row ? `saved ${String(row.id)}` : 'edit cancelled');
      });
    }),
};

export const Layout: StoryObj = {
  name: 'Layout and groups',
  parameters: params(
    'form sets the layout: three fields per line and groups with titles. Internal note is hidden in the grid and shows only in the form; Note takes two columns.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: [
          ...columns,
          { field: 'note', header: 'Note', width: 200, form: { span: 2, placeholder: 'Optional' } },
          {
            field: 'internalNote',
            header: 'Internal note',
            hidden: true,
            form: { span: 2, placeholder: 'Only in the form' },
          },
        ],
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
        editable: true,
        editType: 'form',
        form: {
          columns: 3,
          groups: [
            { title: 'Order', fields: ['customer', 'product', 'qty', 'price', 'status', 'vip'] },
            { title: 'Shipping', fields: ['region', 'date'] },
            { title: 'Notes', fields: ['note', 'internalNote'], columns: 1 },
          ],
        },
      });
    }),
};

export const Checks: StoryObj = {
  name: 'Editors and checks',
  parameters: params(
    "The form uses each column's own editor (Note: textarea) and checks the row before it closes: Customer is required, and Ref is checked on a pretend server (600 ms; refs starting with X are taken) while the form waits.",
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: [
          { field: 'code', header: 'Order', width: 120, editable: false },
          { field: 'customer', header: 'Customer', width: 160, required: true },
          {
            field: 'ref',
            header: 'Ref',
            width: 120,
            asyncValidator: async (value, _row, { signal }) => {
              await delay(600, signal);
              return String(value).toUpperCase().startsWith('X')
                ? `${String(value)} is taken`
                : true;
            },
          },
          {
            field: 'qty',
            header: 'Qty',
            width: 80,
            type: 'number',
            rules: [{ type: 'min', value: 1 }],
          },
          { field: 'note', header: 'Note', width: 220, editor: 'textarea', form: { span: 2 } },
        ],
        rowData: makeOrders(60).map((r) => ({ ...r, ref: `R${r.id}` })),
        getRowId: (r) => r.id,
        editable: true,
        editType: 'form',
      });
    }),
};
