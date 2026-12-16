import type { Meta, StoryObj } from '@storybook/html-vite';
import type { ColumnDef, Grid, PresenceUser } from 'gridnova';
import {
  describe,
  makeOrders,
  money,
  mount,
  PRODUCTS,
  REGIONS,
  type Row,
  type Scope,
} from '../support';

const columns: ColumnDef<Row>[] = [
  { field: 'code', header: 'Order', width: 110, editable: false },
  { field: 'customer', header: 'Customer', width: 150 },
  { field: 'region', header: 'Region', width: 90, type: 'select', options: REGIONS },
  { field: 'product', header: 'Product', width: 110, type: 'select', options: PRODUCTS },
  { field: 'qty', header: 'Qty', width: 70, type: 'number', aggregate: 'sum' },
  { field: 'price', header: 'Price', width: 100, type: 'number', numberFormat: money },
];

interface Person {
  id: string;
  name: string;
  color: string;
}

/** Sends a grid's edits and position on the channel, and applies what the others send. */
function connect(s: Scope, grid: Grid<Row>, me: Person, channelName: string): void {
  const channel = new BroadcastChannel(channelName);
  const others = new Map<string, PresenceUser>();
  const sendPosition = (editing = false) => {
    const f = grid.getFocusedCell();
    channel.postMessage({
      type: 'presence',
      user: { ...me, rowId: f?.rowId, colId: f?.colId, editing },
    });
  };
  channel.onmessage = ({ data }) => {
    if (data.type === 'cells') {
      const r = grid.applyRemoteChanges(data.changes, { flash: true });
      if (r.conflicts) s.log(`${me.name}: ${r.conflicts} conflict(s) with unsaved edits`);
    }
    if (data.type === 'presence') {
      others.set(data.user.id, data.user);
      grid.setPresence([...others.values()]);
    }
    if (data.type === 'left') {
      others.delete(data.id);
      grid.setPresence([...others.values()]);
    }
  };
  const offs = [
    // remote values arrive through applyRemoteChanges, which fires no cellValuesChanged: no echo
    grid.on('cellValuesChanged', ({ changes }) => {
      channel.postMessage({
        type: 'cells',
        changes: changes.map((c) => ({ rowId: c.node.id, colId: c.colId, value: c.newValue })),
      });
      s.log(`${me.name} sent ${changes.length} change(s)`);
    }),
    grid.on('focusChanged', () => sendPosition()),
    grid.on('editStart', () => sendPosition(true)),
    grid.on('editStop', () => sendPosition()),
  ];
  s.onCleanup(() => {
    offs.forEach((off) => off());
    channel.postMessage({ type: 'left', id: me.id });
    channel.close();
  });
}

const meta: Meta = { title: 'Collaboration' };
export default meta;

export const TwoPeople: StoryObj<{ channel: string }> = {
  name: 'Two grids synced with presence',
  args: { channel: 'gridnova-storybook-collab' },
  parameters: describe(
    'Ann (left) and Bob (right) edit the same rows. Each grid sends its edits and its focused cell over a BroadcastChannel; the other applies them with applyRemoteChanges and shows the person with setPresence. Edit a cell in one grid and leave it unsaved, then change the same cell in the other: it is marked as a conflict. Open this story in a second browser tab to sync across tabs.',
  ),
  render: (args, ctx) =>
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
      connect(s, ann, { id: 'ann', name: 'Ann', color: '#2563eb' }, args.channel);
      connect(s, bob, { id: 'bob', name: 'Bob', color: '#db2777' }, args.channel);
    }),
};

export const PresenceOnly: StoryObj = {
  name: 'Presence from code',
  parameters: describe(
    'setPresence draws other people on cells (outline and name, dashed while editing) or whole rows (no colId). The buttons move "Chi" around; [] clears.',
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
      });
      s.button(bar, 'Clear', () => grid.setPresence([]));
      s.button(bar, 'Restore', () => grid.setPresence(users));
    }),
};
