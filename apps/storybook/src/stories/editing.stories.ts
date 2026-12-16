import type { Meta, StoryObj } from '@storybook/html-vite';
import type { ColumnDef, Grid, ValidationMode } from 'gridnova';
import {
  delay,
  describe,
  makeOrders,
  money,
  mount,
  PRODUCTS,
  REGIONS,
  STATUSES,
  type Row,
  type Scope,
} from '../support';

const editColumns: ColumnDef<Row>[] = [
  { field: 'code', header: 'Order', width: 120, editable: false },
  { field: 'customer', header: 'Customer', width: 160, required: true },
  { field: 'region', header: 'Region', width: 100, type: 'select', options: REGIONS },
  {
    field: 'product',
    header: 'Product',
    width: 120,
    type: 'select',
    options: PRODUCTS,
    editor: 'combo',
  },
  { field: 'qty', header: 'Qty', width: 80, type: 'number', aggregate: 'sum' },
  { field: 'price', header: 'Price', width: 110, type: 'number', numberFormat: money },
  { field: 'date', header: 'Date', width: 130, type: 'date' },
  { field: 'status', header: 'Status', width: 110, type: 'select', options: STATUSES },
  { field: 'vip', header: 'VIP', width: 70, type: 'boolean' },
  { field: 'note', header: 'Note', width: 200, editor: 'textarea', wrapText: true },
];

/**
 * Undo, redo, save and discard buttons and a dirty badge. Call before creating the grid, so the
 * bar sits above it, then pass the grid to the function it returns.
 */
function editToolbar(s: Scope): (grid: Grid<Row>) => void {
  const bar = s.toolbar();
  return (grid) => {
    s.button(bar, 'Undo', () => grid.undo());
    s.button(bar, 'Redo', () => grid.redo());
    s.button(bar, '+ Add row', () =>
      grid.addRows([{ id: Date.now(), code: 'NEW', qty: 1 }], { focus: true }),
    );
    s.button(bar, 'Delete selected', () => grid.deleteRows());
    s.button(bar, 'Save', async () => {
      const r = await grid.save();
      s.log(
        `save → ${JSON.stringify({ ok: r.ok, saved: r.saved, reason: r.reason, errors: r.errors })}`,
      );
    });
    s.button(bar, 'Discard', () => grid.revertChanges());
    const dirty = document.createElement('span');
    bar.appendChild(dirty);
    const update = () => {
      const c = grid.getChanges();
      dirty.textContent = grid.hasChanges()
        ? `${c.added.length} added · ${c.changed.length} changed · ${c.deleted.length} deleted`
        : 'no changes';
    };
    update();
    grid.on('historyChanged', update);
    grid.on('changesCommitted', update);
    grid.on('changesReverted', update);
  };
}

const meta: Meta = { title: 'Editing & validation' };
export default meta;

export const CellEditing: StoryObj<{ editType: 'cell' | 'row'; statusColumn: boolean }> = {
  name: 'Cell editing and change tracking',
  args: { editType: 'cell', statusColumn: true },
  argTypes: { editType: { control: 'inline-radio', options: ['cell', 'row'] } },
  parameters: describe(
    'Enter, F2, typing or a double click edits a cell. The status column shows I / U / D until Save (which here just logs the payload). Product uses the combo editor, Note the textarea editor (Alt+Enter for a new line).',
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const withToolbar = editToolbar(s);
      const onSave = async ({ rows }: { rows: Row[] }) => {
        await delay(300);
        s.log(
          `onSave ${rows.length} rows: ${rows.map((r) => `${r.code}:${r._status}`).join(', ')}`,
        );
        return {};
      };
      const grid = s.grid<Row>({
        columns: editColumns,
        rowData: makeOrders(300),
        getRowId: (r) => r.id,
        editable: true,
        editType: args.editType,
        statusColumn: args.statusColumn,
        checkboxColumn: true,
        onSave,
      });
      withToolbar(grid);
      grid.on('cellValuesChanged', (e) =>
        s.log(`cellValuesChanged (${e.source}) ${e.changes.length} cell(s)`),
      );
    }),
};

export const FullRowEditing: StoryObj<{ rowEditActions: boolean }> = {
  name: 'Full-row editing',
  args: { rowEditActions: true },
  parameters: describe(
    'editType: "row" opens editors in every editable cell of the row. Tab moves between them, Enter saves the row as one undo step, Escape cancels it. Qty must be 1–100 and End after Start, or the row stays open.',
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        columns: [
          { field: 'code', header: 'Order', width: 120, editable: false },
          { field: 'customer', header: 'Customer', width: 160, required: true },
          {
            field: 'qty',
            header: 'Qty',
            type: 'number',
            width: 80,
            rules: [
              { type: 'min', value: 1 },
              { type: 'max', value: 100 },
            ],
          },
          { field: 'start', header: 'Start', type: 'date', width: 130 },
          {
            field: 'end',
            header: 'End',
            type: 'date',
            width: 130,
            rules: [
              {
                type: 'compare',
                column: 'start',
                op: '>=',
                message: 'End must be on or after Start',
              },
            ],
          },
        ],
        rowData: makeOrders(100).map((r): Row => ({ ...r, start: r.date, end: r.date })),
        getRowId: (r) => r.id,
        editable: true,
        editType: 'row',
        rowEditActions: args.rowEditActions,
        statusColumn: true,
      });
      grid.on('rowEditStart', (e) => s.log(`rowEditStart ${e.node.id}`));
      grid.on('rowEditStop', (e) =>
        s.log(`rowEditStop ${e.node.id} ${e.cancelled ? 'cancelled' : 'saved'}`),
      );
      grid.on('validationError', (e) => s.log(`validationError ${e.colId}: ${e.message}`));
    }),
};

export const RowForm: StoryObj = {
  name: 'Row form',
  parameters: describe(
    'openRowForm opens a dialog for one row: Add opens it empty, Edit for the focused row. Required fields and rules are checked before it closes. Fields with form: { span: 2 } take a full line.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: editColumns.map((c) =>
          c.field === 'note' ? { ...c, form: { span: 2, placeholder: 'Optional' } } : c,
        ),
        rowData: makeOrders(50),
        getRowId: (r) => r.id,
        editable: true,
        statusColumn: true,
      });
      s.button(
        bar,
        '+ Add…',
        () => void grid.openRowForm(null, { initial: { id: Date.now(), code: 'NEW' } }),
      );
      s.button(bar, 'Edit focused…', () => {
        const f = grid.getFocusedCell();
        if (f) void grid.openRowForm(f.rowId);
        else s.log('click a row first');
      });
      grid.on('rowFormClose', (e) =>
        s.log(`rowFormClose ${e.row ? JSON.stringify(e.row) : 'cancelled'}`),
      );
    }),
};

interface ValidationArgs {
  validationMode: ValidationMode | 'unset';
  validateRowOnEdit: boolean;
}

export const ValidationRules: StoryObj<ValidationArgs> = {
  name: 'Validation: required, rules, dependsOn',
  args: { validationMode: 'unset', validateRowOnEdit: false },
  argTypes: {
    validationMode: { control: 'inline-radio', options: ['unset', 'blocking', 'highlight'] },
  },
  parameters: describe(
    'Customer is required; Qty must be an even number from 1 to 100; Code must be three capital letters; Discount may not exceed Price (compare rule) and is rechecked when Price changes; Max is rechecked through dependsOn. Try pasting bad values with each validationMode.',
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const withToolbar = editToolbar(s);
      const grid = s.grid<Row>({
        columns: [
          { field: 'customer', header: 'Customer', width: 150, required: true },
          {
            field: 'code',
            header: 'Code',
            width: 90,
            rules: [
              {
                type: 'pattern',
                value: /^[A-Z]{3}$/,
                message: '{column} must be three capital letters',
              },
            ],
          },
          {
            field: 'qty',
            header: 'Qty',
            type: 'number',
            width: 80,
            required: true,
            rules: [
              { type: 'min', value: 1 },
              { type: 'max', value: 100 },
              { type: 'custom', fn: (v) => Number(v) % 2 === 0, message: '{column} must be even' },
            ],
          },
          { field: 'price', header: 'Price', type: 'number', width: 100 },
          {
            field: 'discount',
            header: 'Discount',
            type: 'number',
            width: 100,
            rules: [{ type: 'compare', column: 'price', op: '<=' }],
          },
          {
            field: 'max',
            header: 'Max qty',
            type: 'number',
            width: 100,
            dependsOn: ['qty'],
            validator: (v, row) =>
              v == null || v >= row.qty ? true : 'Max qty must be at least Qty',
          },
        ],
        rowData: makeOrders(50).map((r): Row => ({
          ...r,
          code: 'ABC',
          qty: r.qty * 2,
          discount: 0,
          max: 100,
        })),
        getRowId: (r) => r.id,
        editable: true,
        statusColumn: true,
        validationMode: args.validationMode === 'unset' ? undefined : args.validationMode,
        validateRowOnEdit: args.validateRowOnEdit,
        rowValidator: (r) =>
          r.customer === r.code ? { code: 'Code may not equal the customer' } : undefined,
      });
      withToolbar(grid);
      grid.on('validationError', (e) =>
        s.log(`validationError ${e.colId}: ${e.message}${e.rejected ? ' (rejected)' : ''}`),
      );
    }),
};

export const AsyncValidation: StoryObj<{ latency: number; asyncValidationTimeout: number }> = {
  name: 'Validation: async check and save()',
  args: { latency: 800, asyncValidationTimeout: 3000 },
  argTypes: {
    latency: { control: { type: 'range', min: 0, max: 5000, step: 100 } },
    asyncValidationTimeout: { control: { type: 'range', min: 0, max: 5000, step: 500 } },
  },
  parameters: describe(
    'Code is checked by a pretend server: codes starting with "X" are taken. The cell shows a stripe while it waits; set latency above the timeout to see it time out. Save waits for running checks, refuses invalid rows (focusing the first one and showing its message), and the pretend server rejects customers named "error" with a server error.',
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const withToolbar = editToolbar(s);
      const grid = s.grid<Row>({
        columns: [
          { field: 'customer', header: 'Customer', width: 160, required: true },
          {
            field: 'code',
            header: 'Code (unique)',
            width: 130,
            required: true,
            asyncValidator: async (value, _row, { signal }) => {
              await delay(args.latency, signal);
              return String(value).toUpperCase().startsWith('X')
                ? `${value} is already used`
                : true;
            },
          },
          {
            field: 'qty',
            header: 'Qty',
            type: 'number',
            width: 80,
            rules: [{ type: 'min', value: 1 }],
          },
        ],
        rowData: makeOrders(30).map((r): Row => ({
          id: r.id,
          customer: r.customer,
          code: `C${r.id}`,
          qty: r.qty,
        })),
        getRowId: (r) => r.id,
        editable: true,
        statusColumn: true,
        asyncValidationTimeout: args.asyncValidationTimeout,
        onSave: async ({ rows }) => {
          await delay(400);
          const errors = rows
            .filter((r) => /error/i.test(String(r.customer)))
            .map((r) => ({
              rowId: String(r.id),
              colId: 'customer',
              message: 'The server refused this customer',
            }));
          return { errors };
        },
      });
      withToolbar(grid);
      grid.on('validationError', (e) => s.log(`validationError ${e.colId}: ${e.message}`));
      grid.on('saveStart', () => s.log('saveStart'));
    }),
};

const PORTS: Record<string, { value: string; label: string }[]> = {
  VN: [
    { value: 'HPH', label: 'Hai Phong' },
    { value: 'SGN', label: 'Ho Chi Minh' },
    { value: 'DAD', label: 'Da Nang' },
  ],
  SG: [{ value: 'SIN', label: 'Singapore' }],
  TH: [
    { value: 'BKK', label: 'Bangkok' },
    { value: 'LCH', label: 'Laem Chabang' },
  ],
};
const CUSTOMERS = Array.from({ length: 500 }, (_, i) => ({
  value: i + 1,
  label: `Customer ${String(i + 1).padStart(3, '0')}`,
}));

export const DependentOptions: StoryObj<{ lookupDelay: number }> = {
  name: 'Dependent options and server lookup',
  args: { lookupDelay: 400 },
  argTypes: { lookupDelay: { control: { type: 'range', min: 0, max: 2000, step: 100 } } },
  parameters: describe(
    "Port lists the ports of the row's country; change Country and a port that no longer fits is marked (inOptions + dependsOn). Customer searches a pretend server of 500 customers as you type (2+ characters).",
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        columns: [
          {
            field: 'country',
            header: 'Country',
            type: 'select',
            options: Object.keys(PORTS),
            width: 100,
          },
          {
            field: 'port',
            header: 'Port',
            type: 'select',
            width: 140,
            options: (row) => PORTS[row.country] ?? [],
            dependsOn: ['country'],
            rules: [{ type: 'inOptions' }],
          },
          {
            field: 'customerId',
            header: 'Customer (lookup)',
            width: 180,
            lookup: {
              minLength: 2,
              delay: 250,
              search: async (text, _row, { signal }) => {
                await delay(args.lookupDelay, signal);
                const t = text.toLowerCase();
                return CUSTOMERS.filter((c) => c.label.toLowerCase().includes(t)).slice(0, 20);
              },
              label: (id) => CUSTOMERS[Number(id) - 1]?.label,
            },
          },
        ],
        rowData: [
          { id: 1, country: 'VN', port: 'HPH', customerId: 12 },
          { id: 2, country: 'SG', port: 'SIN', customerId: 40 },
          { id: 3, country: 'TH', port: 'BKK', customerId: 101 },
          { id: 4, country: 'VN', port: 'SGN', customerId: 7 },
        ],
        getRowId: (r) => r.id,
        editable: true,
        statusColumn: true,
      });
      grid.on('validationError', (e) => s.log(`validationError ${e.colId}: ${e.message}`));
    }),
};

export const UndoClipboardFill: StoryObj<{ fillHandle: boolean; undoLimit: number }> = {
  name: 'Undo, clipboard and fill handle',
  args: { fillHandle: true, undoLimit: 100 },
  parameters: describe(
    'Select a range and Ctrl+C / Ctrl+V (TSV, works with Excel). Drag the small square on the range to copy it or continue a series (hold Ctrl to switch). Delete clears. Ctrl+Z / Ctrl+Y undo and redo each as one step.',
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const withToolbar = editToolbar(s);
      const grid = s.grid<Row>({
        columns: editColumns,
        rowData: makeOrders(200),
        getRowId: (r) => r.id,
        editable: true,
        statusColumn: true,
        fillHandle: args.fillHandle,
        undoLimit: args.undoLimit,
      });
      withToolbar(grid);
      grid.on('copy', (e) => s.log(`copy ${e.cut ? '(cut) ' : ''}${e.text.length} chars`));
      grid.on('paste', (e) => s.log(`paste ${e.changes.length} cells`));
      grid.on('fill', (e) => s.log(`fill ${e.changes.length} cells`));
    }),
};

export const FindAndReplace: StoryObj<{ findBar: boolean }> = {
  name: 'Find and replace',
  args: { findBar: true },
  parameters: describe(
    'Click the grid, then Ctrl+F to find or Ctrl+H to replace. Enter / Shift+Enter move between matches. The buttons use find() and replace() from code; replacements are one undo step.',
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: editColumns,
        rowData: makeOrders(500),
        getRowId: (r) => r.id,
        editable: true,
        findBar: args.findBar,
      });
      s.button(bar, 'Open find bar', () => grid.openFind('North'));
      s.button(bar, 'Open replace', () => grid.openFind('Laptop', { replace: true }));
      s.button(bar, 'find("tablet")', () => s.log(`${grid.find('tablet').length} matches`));
      s.button(bar, 'Replace all Phone → Smartphone', () => {
        grid.find('Phone', { wholeCell: true, matchCase: true });
        s.log(`${grid.replace('Smartphone', { all: true })} cells changed`);
      });
      s.button(bar, 'Undo', () => grid.undo());
    }),
};

export const EditEvents: StoryObj = {
  name: 'Cancelable edit events',
  parameters: describe(
    'beforeEdit cancels editing of shipped orders; beforeCellValueChange upper-cases Customer and drops negative quantities; beforeRowsDelete asks first. The log shows each event.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const withToolbar = editToolbar(s);
      const grid = s.grid<Row>({
        columns: editColumns,
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
        editable: true,
        statusColumn: true,
      });
      withToolbar(grid);
      grid.on('beforeEdit', (e) => {
        if (e.row.status === 'shipped') {
          e.cancel();
          s.log(`beforeEdit cancelled: ${e.row.code} is shipped`);
        }
      });
      grid.on('beforeCellValueChange', (e) => {
        for (const c of e.changes)
          if (c.colId === 'customer') c.newValue = String(c.newValue ?? '').toUpperCase();
        const before = e.changes.length;
        e.changes = e.changes.filter((c) => !(c.colId === 'qty' && Number(c.newValue) < 0));
        if (e.changes.length < before) s.log('beforeCellValueChange dropped a negative qty');
      });
      grid.on('beforeRowsDelete', (e) => {
        if (!window.confirm(`Delete ${e.nodes.length} rows?`)) e.cancel();
      });
    }),
};
