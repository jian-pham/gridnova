import type { Meta, StoryObj } from '@storybook/html-vite';
import type { ColumnDef, GridPlugin } from 'gridnova';
import { argsWith, controlsFor } from '../../docs/controls';
import { makeOrders, money, mount, orderColumns, params, type Row } from '../../support';

// The guide is column-definitions.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Columns/Column definitions' };
export default meta;

// the options of one column, as controls described from the core's comments
const tryControls = controlsFor('ColumnDef', ['field', 'header', 'width', 'editable'], {
  prefix: 'customer.',
  category: 'Customer column',
  args: { 'customer.field': 'customer', 'customer.header': 'Customer', 'customer.width': 180 },
});

export const TryIt: StoryObj = {
  name: 'Try it',
  ...tryControls,
  parameters: params(
    'Change the Customer column in Controls: the row property it shows (field), its header text, its width, and whether it can be edited (double-click a cell).',
    [{ 'customer.field': 'product', 'customer.editable': true }],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: [
          { field: 'code', header: 'Order', width: 120 },
          { field: 'customer', ...argsWith(args, 'customer.') },
          { field: 'qty', header: 'Qty', width: 80, type: 'number' },
          { field: 'price', header: 'Price', width: 110, type: 'number', numberFormat: money },
        ],
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
      });
    }),
};

export const Basic: StoryObj = {
  parameters: params(
    'Each column names the row property it shows (field), its header text and its width.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: [
          { field: 'code', header: 'Order', width: 120 },
          { field: 'customer', header: 'Customer', width: 180 },
          { field: 'region', header: 'Region', width: 100 },
          { field: 'qty', header: 'Qty', width: 80, type: 'number' },
        ],
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
      });
    }),
};

export const DefaultColumn: StoryObj = {
  name: 'Default column',
  parameters: params(
    'defaultColumn is merged under every column: here every column is 140 px wide and cannot be sorted, except Qty, which says otherwise.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        defaultColumn: { width: 140, sortable: false },
        columns: [
          { field: 'code', header: 'Order' },
          { field: 'customer', header: 'Customer' },
          { field: 'product', header: 'Product' },
          { field: 'qty', header: 'Qty', type: 'number', sortable: true },
        ],
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
      });
    }),
};

export const NestedFields: StoryObj = {
  name: 'Nested fields',
  parameters: params(
    'field takes a dot path: City and Country read address.city and address.country. Double-click a cell to edit it; the value is written back into the nested object.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const cities = [
        ['Hanoi', 'Vietnam'],
        ['Osaka', 'Japan'],
        ['Lyon', 'France'],
        ['Austin', 'USA'],
      ];
      const grid = s.grid<Row>({
        columns: [
          { field: 'customer', header: 'Customer', width: 180 },
          { field: 'address.city', header: 'City', width: 140 },
          { field: 'address.country', header: 'Country', width: 140 },
        ],
        rowData: makeOrders(40).map((r, i) => ({
          id: r.id,
          customer: r.customer,
          address: { city: cities[i % 4]![0], country: cities[i % 4]![1] },
        })),
        getRowId: (r) => r.id,
        editable: true,
      });
      grid.on('cellValueChanged', (e) =>
        s.log(`${e.colId} of row ${e.node.id}: ${JSON.stringify(e.node.data.address)}`),
      );
    }),
};

export const ValueGetter: StoryObj = {
  name: 'Computed values',
  parameters: params(
    'Total has no field: valueGetter computes qty × price for each row. It sorts, filters and exports like any column. Edit Qty or Price and Total follows.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: [
          { field: 'code', header: 'Order', width: 120 },
          { field: 'qty', header: 'Qty', width: 90, type: 'number', editable: true },
          {
            field: 'price',
            header: 'Price',
            width: 110,
            type: 'number',
            numberFormat: money,
            editable: true,
          },
          {
            colId: 'total',
            header: 'Total',
            width: 130,
            type: 'number',
            numberFormat: money,
            valueGetter: (r) => Math.round(r.qty * r.price * 100) / 100,
          },
        ],
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
      });
    }),
};

export const ValueSetter: StoryObj = {
  name: 'Custom stored values',
  parameters: params(
    'Name shows first and last name together (valueGetter); typing a new name splits it back into the two fields (valueSetter). The log shows the stored row.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const people = [
        ['An', 'Nguyen'],
        ['Binh', 'Tran'],
        ['Chi', 'Le'],
        ['Dung', 'Pham'],
      ];
      const grid = s.grid<Row>({
        columns: [
          {
            colId: 'name',
            header: 'Name (edit me)',
            width: 200,
            editable: true,
            valueGetter: (r) => `${r.first} ${r.last}`,
            valueSetter: (r, v) => {
              const [first = '', ...rest] = String(v ?? '')
                .trim()
                .split(/\s+/);
              r.first = first;
              r.last = rest.join(' ');
            },
          },
          { field: 'first', header: 'first', width: 120 },
          { field: 'last', header: 'last', width: 120 },
        ],
        rowData: people.map(([first, last], i) => ({ id: i + 1, first, last })),
        getRowId: (r) => r.id,
      });
      grid.on('cellValueChanged', (e) => s.log(`stored ${JSON.stringify(e.node.data)}`));
    }),
};

const moneyPreset: GridPlugin<Row> = {
  name: 'money-preset',
  init(grid) {
    grid.registerPreset('money', { type: 'number', numberFormat: money, width: 120 });
  },
};

export const Presets: StoryObj = {
  name: 'Column presets',
  parameters: params(
    "Price and Paid use preset: 'money', registered by a plugin: a partial column definition merged under the column's own properties.",
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        plugins: [moneyPreset],
        columns: [
          { field: 'code', header: 'Order', width: 120 },
          { field: 'customer', header: 'Customer', width: 170 },
          { field: 'price', header: 'Price', preset: 'money' },
          { field: 'paid', header: 'Paid', preset: 'money', width: 140 },
        ],
        rowData: makeOrders(100).map((r) => ({ ...r, paid: r.status === 'paid' ? r.price : 0 })),
        getRowId: (r) => r.id,
      });
    }),
};

export const SetColumns: StoryObj = {
  name: 'Changing columns',
  parameters: params(
    'setColumns replaces the definitions; getColumns lists the columns as they are now (shown ones in order, then hidden ones).',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const short: ColumnDef<Row>[] = orderColumns.slice(0, 4);
      const grid = s.grid<Row>({
        columns: short,
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
      });
      s.button(bar, 'Four columns', () => grid.setColumns(short));
      s.button(bar, 'All columns', () => grid.setColumns(orderColumns));
      s.button(bar, 'getColumns()', () =>
        s.log(
          grid
            .getColumns()
            .map((c) => `${c.colId}:${c.width}`)
            .join(', '),
        ),
      );
      grid.on('columnsChanged', (e) => s.log(`columnsChanged: ${e.columns.length} columns`));
    }),
};
