import type { PresenceUser, RowNode } from '../types';
import type { GridCore } from '../core/GridCore';

/** Colors for people who bring none: distinct from each other and from the grid's own marks. */
const PALETTE = [
  '#2563eb',
  '#db2777',
  '#059669',
  '#7c3aed',
  '#ea580c',
  '#0891b2',
  '#65a30d',
  '#c026d3',
];

/**
 * Where other people are in the grid (`setPresence`). The grid only draws it: the app sends
 * its own position and receives the others' over its own channel.
 */
export class PresenceService<T> {
  private users: PresenceUser[] = [];
  private cells = new Map<string, PresenceUser[]>();
  private rows = new Map<string, PresenceUser[]>();

  constructor(private readonly g: GridCore<T>) {}

  get all(): PresenceUser[] {
    return this.users;
  }

  set(users: PresenceUser[]): void {
    const before = this.touchedRows();
    this.users = users.map((u) => ({ ...u, color: u.color ?? colorOf(u.id) }));
    this.cells.clear();
    this.rows.clear();
    for (const u of this.users) {
      if (u.rowId === undefined || u.rowId === null) continue;
      const rowId = String(u.rowId);
      const map = u.colId ? this.cells : this.rows;
      const key = u.colId ? cellKey(rowId, u.colId) : rowId;
      const list = map.get(key);
      if (list) list.push(u);
      else map.set(key, [u]);
    }
    // redraw the rows people left and the rows they are on now
    const nodes = new Set<RowNode<T>>();
    for (const id of [...before, ...this.touchedRows()]) {
      const node = this.g.rows.get(id);
      if (node) nodes.add(node);
    }
    if (nodes.size) this.g.renderer.invalidateRows(nodes);
  }

  /** People on this cell. */
  at(node: RowNode<T>, colId: string): PresenceUser[] {
    return this.cells.get(cellKey(node.id, colId)) ?? [];
  }

  /** People on this row without a cell. */
  onRow(node: RowNode<T>): PresenceUser[] {
    return this.rows.get(node.id) ?? [];
  }

  private touchedRows(): string[] {
    return this.users
      .filter((u) => u.rowId !== undefined && u.rowId !== null)
      .map((u) => String(u.rowId));
  }
}

function cellKey(rowId: string, colId: string): string {
  return `${rowId}\u0000${colId}`;
}

/** The same id always gets the same color. */
export function colorOf(id: string): string {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
  return PALETTE[Math.abs(h) % PALETTE.length];
}
