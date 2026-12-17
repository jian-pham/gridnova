import type { Grid, PresenceUser } from 'gridnova';
import type { Row, Scope } from '../support';

export interface Person {
  id: string;
  name: string;
  color: string;
}

/** Sends a grid's edits and position on the channel, and applies what the others send. */
export function connect(s: Scope, grid: Grid<Row>, me: Person, channelName: string): void {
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
