import type { Meta, StoryObj } from '@storybook/html-vite';
import type { ColumnDef } from 'gridnova';
import { delay, makeOrders, mount, params, type Row } from '../../support';

// The guide is dependent-options.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Editing/Dependent options & server lookups' };
export default meta;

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
const COUNTRIES = Object.keys(PORTS);

const ACCOUNTS = Array.from({ length: 500 }, (_, i) => ({
  value: i + 1,
  label: `${['Acme', 'Bolt', 'Cargo', 'Delta', 'Eagle', 'Fleet'][i % 6]} ${['Logistics', 'Shipping', 'Freight', 'Trading'][i % 4]} ${i + 1}`,
}));

const portColumns: ColumnDef<Row>[] = [
  { field: 'code', header: 'Order', width: 130, editable: false },
  { field: 'country', header: 'Country', width: 110, type: 'select', options: COUNTRIES },
  {
    field: 'port',
    header: 'Port',
    width: 160,
    type: 'select',
    options: (row) => PORTS[row.country] ?? [],
    dependsOn: ['country'],
    rules: [{ type: 'inOptions' }],
  },
];

const portRows = () =>
  makeOrders(40).map((r, i) => {
    const country = COUNTRIES[i % COUNTRIES.length]!;
    return { ...r, country, port: PORTS[country]![0]!.value };
  });

export const Basic: StoryObj = {
  parameters: params(
    "Port lists only the ports of the row's Country. Change a Country and its Port is marked until a port of that country is picked (dependsOn and the inOptions rule).",
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        columns: portColumns,
        rowData: portRows(),
        getRowId: (r) => r.id,
        editable: true,
      });
      grid.on('validationError', (e) => s.log(`validationError ${e.colId}: ${e.message}`));
    }),
};

export const Lookup: StoryObj = {
  name: 'Server lookup',
  parameters: params(
    'Account searches 500 accounts on a pretend server (400 ms) as you type: a spinner shows while it runs, arrows and Enter pick. Text that names no account keeps the old value.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: [
          { field: 'code', header: 'Order', width: 130, editable: false },
          {
            field: 'accountId',
            header: 'Account',
            width: 240,
            lookup: {
              minLength: 1,
              delay: 200,
              search: async (text, _row, { signal }) => {
                await delay(400, signal);
                s.log(`search "${text}"`);
                const t = text.toLowerCase();
                return ACCOUNTS.filter((a) => a.label.toLowerCase().includes(t)).slice(0, 20);
              },
              label: (id) => ACCOUNTS[Number(id) - 1]?.label,
            },
          },
          { field: 'qty', header: 'Qty', width: 90, type: 'number' },
        ],
        rowData: makeOrders(40).map((r, i) => ({ ...r, accountId: 1 + ((i * 37) % 500) })),
        getRowId: (r) => r.id,
        editable: true,
      });
    }),
};

export const InForm: StoryObj = {
  name: 'In the row form',
  parameters: params(
    "Edit in form… opens the focused row in the row form: picking a country lists that country's ports in the next field at once.",
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: portColumns,
        rowData: portRows(),
        getRowId: (r) => r.id,
        editable: true,
      });
      s.button(bar, 'Edit in form…', () => {
        const f = grid.getFocusedCell();
        void grid.openRowForm(f ? f.rowId : 1);
      });
    }),
};
