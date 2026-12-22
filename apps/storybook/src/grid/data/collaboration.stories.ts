import type { Meta, StoryObj } from '@storybook/html-vite';
import type { ColumnDef, PresenceUser } from 'gridnova';
import { connect } from '../../demos/collaboration';
import { makeOrders, money, mount, params, PRODUCTS, REGIONS, type Row } from '../../support';

// The guide is collaboration.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Data/Collaboration' };
export default meta;

const columns: ColumnDef<Row>[] = [
  { field: 'code', header: 'Order', width: 110, editable: false },
  { field: 'customer', header: 'Customer', width: 150 },
  { field: 'region', header: 'Region', width: 90, type: 'select', options: REGIONS },
  { field: 'product', header: 'Product', width: 110, type: 'select', options: PRODUCTS },
  { field: 'qty', header: 'Qty', width: 70, type: 'number', aggregate: 'sum' },
  { field: 'price', header: 'Price', width: 100, type: 'number', numberFormat: money },
];

export const Basic: StoryObj = {
  name: 'Two people',
  parameters: params(
    'Ann (left) and Bob (right) edit the same rows. Each grid sends its edits and focused cell over a BroadcastChannel; the other applies them with applyRemoteChanges and shows the person with setPresence. Leave an edit unsaved in one grid and change the same cell in the other: it is marked as a conflict. Open the story in a second tab to sync across tabs.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const cols = s.columns();
      const make = () =>
        s.grid<Row>(
          {
            columns,
            rowData: makeOrders(200),
            getRowId: (r) => r.id,
            editable: true,
            statusColumn: true,
          },
          { parent: cols, height: 400 },
        );
      const ann = make();
      const bob = make();
      const channel = 'gridnova-storybook-data-collaboration';
      connect(s, ann, { id: 'ann', name: 'Ann', color: '#2563eb' }, channel);
      connect(s, bob, { id: 'bob', name: 'Bob', color: '#db2777' }, channel);
    }),
};

export const Presence: StoryObj = {
  name: 'Presence from code',
  parameters: params(
    'setPresence draws people on cells (dashed while editing) or on whole rows (without colId). Without color, one is picked from the id.',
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
      const users: PresenceUser[] = [
        { id: 'chi', name: 'Chi', rowId: 2, colId: 'qty' },
        { id: 'dung', name: 'Dung', color: '#16a34a', rowId: 4, colId: 'customer', editing: true },
        { id: 'ha', name: 'Ha', color: '#ea580c', rowId: 6 },
      ];
      grid.setPresence(users);
      let row = 2;
      s.button(bar, 'Move Chi down', () => {
        row = (row % 20) + 1;
        users[0] = { ...users[0]!, rowId: row };
        grid.setPresence(users);
        s.log(
          `getPresence → ${grid
            .getPresence()
            .map((u) => `${u.name}@${u.rowId}`)
            .join(', ')}`,
        );
      });
      s.button(bar, 'Clear', () => grid.setPresence([]));
      s.button(bar, 'Restore', () => grid.setPresence(users));
    }),
};
