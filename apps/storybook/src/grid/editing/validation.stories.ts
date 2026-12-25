import type { Meta, StoryObj } from '@storybook/html-vite';
import type { ColumnDef, ValidationMode } from 'gridnova';
import { argsWith, controlsFor, gridArgs, mergeControls } from '../../docs/controls';
import { delay, makeOrders, money, mount, params, type Row } from '../../support';

// The guide is validation.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Editing/Validation' };
export default meta;

const rows = () =>
  makeOrders(60).map((r) => ({ ...r, qty: r.qty * 2, discount: 0, max: 100, due: r.date }));

const columns: ColumnDef<Row>[] = [
  { field: 'code', header: 'Order', width: 120, editable: false },
  { field: 'customer', header: 'Customer', width: 160, required: true },
  {
    field: 'qty',
    header: 'Qty',
    width: 90,
    type: 'number',
    required: true,
    rules: [
      { type: 'min', value: 1 },
      { type: 'max', value: 100 },
      { type: 'custom', fn: (v) => Number(v) % 2 === 0, message: '{column} must be even' },
    ],
  },
  { field: 'price', header: 'Price', width: 110, type: 'number', numberFormat: money },
];

// the options on this page, as controls described from the core's comments
const tryControls = mergeControls(
  controlsFor('GridOptions', ['validationMode', 'validateRowOnEdit', 'shakeOnRefusal']),
  controlsFor('ColumnDef', ['required'], {
    prefix: 'customer.',
    category: 'Customer column',
    args: { 'customer.required': true },
  }),
);
// `ValidationMode` is an alias, which controlsFor cannot list: name its values here (unset
// is the default, which no value of the type stands for)
tryControls.argTypes.validationMode = {
  ...tryControls.argTypes.validationMode,
  control: { type: 'select' },
  options: ['unset', 'blocking', 'highlight'],
};
tryControls.args.validationMode = 'unset';

export const TryIt: StoryObj = {
  name: 'Try it',
  ...tryControls,
  parameters: params(
    'Change the options in Controls, then type a wrong value or paste one: Qty must be an even number from 1 to 100, and rowValidator refuses a customer named TEST (checked on each edit only with validateRowOnEdit). The log shows validationError and whether the value was rejected.',
    [
      { validationMode: 'blocking', validateRowOnEdit: true, 'customer.required': false },
      { validationMode: 'highlight' },
    ],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        ...gridArgs(args),
        validationMode:
          args.validationMode === 'unset' ? undefined : (args.validationMode as ValidationMode),
        columns: columns.map((c) =>
          'field' in c && c.field === 'customer'
            ? { ...c, required: false, ...argsWith(args, 'customer.') }
            : c,
        ),
        rowData: rows(),
        getRowId: (r) => r.id,
        editable: true,
        rowValidator: (r) =>
          /^test$/i.test(String(r.customer)) ? { customer: 'TEST is not a customer' } : undefined,
      });
      grid.on('validationError', (e) =>
        s.log(`validationError ${e.colId}: ${e.message}${e.rejected ? ' (rejected)' : ''}`),
      );
    }),
};

export const Basic: StoryObj = {
  parameters: params(
    'Customer is required; Qty is required and must be an even number from 1 to 100. Type a wrong value: the editor stays open and shows why.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        columns,
        rowData: rows(),
        getRowId: (r) => r.id,
        editable: true,
      });
      grid.on('validationError', (e) =>
        s.log(`validationError ${e.colId}: ${e.message}${e.rejected ? ' (rejected)' : ''}`),
      );
    }),
};

export const CrossField: StoryObj = {
  name: 'Rules across columns',
  parameters: params(
    'Discount must be at most Price (a compare rule). Delivery by must be on or after Date. Max qty must be at least Qty: a validator that reads the row, rechecked when Qty changes (dependsOn).',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: [
          { field: 'code', header: 'Order', width: 120, editable: false },
          { field: 'price', header: 'Price', width: 110, type: 'number', numberFormat: money },
          {
            field: 'discount',
            header: 'Discount',
            width: 100,
            type: 'number',
            rules: [{ type: 'compare', column: 'price', op: '<=' }],
          },
          { field: 'qty', header: 'Qty', width: 80, type: 'number' },
          {
            field: 'max',
            header: 'Max qty',
            width: 100,
            type: 'number',
            dependsOn: ['qty'],
            validator: (v, row) =>
              v == null || Number(v) >= Number(row.qty) ? true : 'Max qty must be at least Qty',
          },
          { field: 'date', header: 'Date', width: 130, type: 'date' },
          {
            field: 'due',
            header: 'Delivery by',
            width: 130,
            type: 'date',
            rules: [
              {
                type: 'compare',
                column: 'date',
                op: '>=',
                message: 'Delivery by must be on or after Date',
              },
            ],
          },
        ],
        rowData: rows(),
        getRowId: (r) => r.id,
        editable: true,
      });
    }),
};

interface ModeArgs {
  validationMode: ValidationMode | 'unset';
}

export const Mode: StoryObj<ModeArgs> = {
  name: 'Blocking or highlight',
  args: { validationMode: 'highlight' },
  argTypes: {
    validationMode: { control: 'inline-radio', options: ['unset', 'blocking', 'highlight'] },
  },
  parameters: params(
    'validationMode sets what a failing value does, for typing, paste, fill and setValue alike: blocking does not write it, highlight writes it and marks the cell. Try the button, which writes qty = 3 into row 1.',
    [{ validationMode: 'blocking' }, { validationMode: 'unset' }],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns,
        rowData: rows(),
        getRowId: (r) => r.id,
        editable: true,
        validationMode: args.validationMode === 'unset' ? undefined : args.validationMode,
      });
      s.button(bar, 'setValue(1, qty, 3)', () => grid.setValue(1, 'qty', 3));
      grid.on('validationError', (e) =>
        s.log(
          `validationError ${e.colId}: ${e.message}${e.rejected ? ' (rejected)' : ' (written)'}`,
        ),
      );
    }),
};

export const RowCheck: StoryObj = {
  name: 'Row check and validate()',
  parameters: params(
    'rowValidator refuses customers named TEST. validateRowOnEdit runs it after every change; Validate all checks every row and goes to the first invalid cell.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns,
        rowData: rows().map((r, i) => (i === 4 ? { ...r, customer: 'TEST', qty: 3 } : r)),
        getRowId: (r) => r.id,
        editable: true,
        validateRowOnEdit: true,
        rowValidator: (r) =>
          String(r.customer).trim().toUpperCase() === 'TEST'
            ? { customer: 'Test customers cannot be saved' }
            : undefined,
      });
      s.button(bar, 'Validate all', () => {
        const errors = grid.validate();
        s.log(
          `validate → ${errors.length} error(s): ${errors.map((e) => `${e.rowId}.${e.colId}`).join(', ')}`,
        );
      });
      s.button(bar, 'Validate changed rows', () =>
        s.log(
          `validate({ onlyChanged }) → ${grid.validate({ onlyChanged: true }).length} error(s)`,
        ),
      );
    }),
};

export const Refused: StoryObj = {
  name: 'Refused actions',
  parameters: params(
    'Type a Qty that is odd or above 100, or press Save, which the server refuses: the grid shakes. shake() does it for an action your own code refuses. With shakeOnRefusal: false only shake() does.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns,
        rowData: rows(),
        getRowId: (r) => r.id,
        editable: true,
      });
      s.button(bar, 'Save', async () => {
        const row = grid.getRowData()[1];
        grid.setValue(row.id, 'price', row.price + 1);
        const result = await grid.save(async () => {
          await delay(300);
          return { errors: [{ rowId: row.id, colId: 'price', message: 'The price is fixed' }] };
        });
        s.log(`save → ok: ${result.ok}, reason: ${result.reason}`);
      });
      s.button(bar, 'shake()', () => grid.shake());
      s.button(bar, 'on', () => grid.setOptions({ shakeOnRefusal: true }));
      s.button(bar, 'off', () => grid.setOptions({ shakeOnRefusal: false }));
    }),
};

export const Async: StoryObj = {
  name: 'Asynchronous check',
  parameters: params(
    'Ref must be unique: a pretend server (800 ms) says that refs starting with X are taken. The cell shows a moving stripe while it waits. A check longer than 3 s is aborted (asyncValidationTimeout); type a ref starting with "slow" to see it.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: [
          { field: 'code', header: 'Order', width: 120, editable: false },
          {
            field: 'ref',
            header: 'Ref (unique)',
            width: 150,
            required: true,
            asyncValidator: async (value, _row, { signal }) => {
              const text = String(value);
              await delay(text.toLowerCase().startsWith('slow') ? 10_000 : 800, signal);
              return text.toUpperCase().startsWith('X') ? `${text} is already used` : true;
            },
          },
          { field: 'customer', header: 'Customer', width: 160 },
        ],
        rowData: makeOrders(40).map((r) => ({ ...r, ref: `R${r.id}` })),
        getRowId: (r) => r.id,
        editable: true,
        asyncValidationTimeout: 3000,
      });
      s.button(bar, 'validateAsync()', async () => {
        const errors = await grid.validateAsync();
        s.log(`validateAsync → ${errors.length} error(s)`);
      });
      grid.on('validationError', (e) => s.log(`validationError ${e.colId}: ${e.message}`));
    }),
};
