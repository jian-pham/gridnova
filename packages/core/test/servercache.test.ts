import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type DataSourceParams, type Grid, type GridOptions } from '../src';

interface Row {
  id: number;
  name: string;
  team: string;
  qty: number;
}

let host: HTMLElement;
let grid: Grid<Row>;
let table: Row[];
let asked: DataSourceParams[];
let hold: Array<() => void>;
let holding: boolean;

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

function make(options: Partial<GridOptions<Row>> = {}): Grid<Row> {
  table = Array.from({ length: 12 }, (_, i) => ({
    id: i + 1,
    name: `row ${i + 1}`,
    team: i % 2 ? 'B' : 'A',
    qty: i,
  }));
  asked = [];
  hold = [];
  holding = false;
  host = document.createElement('div');
  host.style.height = '600px';
  document.body.appendChild(host);
  return createGrid<Row>(host, {
    columns: [{ field: 'name' }, { field: 'team' }, { field: 'qty', type: 'number' }],
    getRowId: (r) => r.id,
    serverBlockSize: 5,
    dataSource: {
      async getRows(p) {
        asked.push(p);
        if (holding) await new Promise<void>((r) => hold.push(r));
        const rows = p.groupKeys.length
          ? table.filter((r) => r.team === p.groupKeys[0])
          : p.groupBy.length
            ? [...new Set(table.map((r) => r.team))].map((team) => ({ team }) as Row)
            : table;
        return { rows: rows.slice(p.startRow, p.endRow), rowCount: rows.length };
      },
    },
    ...options,
  });
}

afterEach(() => {
  grid?.destroy();
  host?.remove();
});

const ids = () =>
  Array.from({ length: grid.getDisplayedRowCount() }, (_, i) => grid.getNodeAt(i)!).map((n) =>
    n.loading ? '…' : n.group ? `[${n.group.key}]` : n.id,
  );

describe('server cache, refresh and transactions', () => {
  it('refreshServerRows({ purge: false }) keeps the rows on screen until they reload', async () => {
    grid = make();
    await tick(10);
    expect(ids().slice(0, 3)).toEqual(['1', '2', '3']);
    const before = asked.length;
    table[0].name = 'changed';
    holding = true;
    grid.refreshServerRows({ purge: false });
    await tick(10);
    // still the old rows while the answers are on their way
    expect(ids().slice(0, 3)).toEqual(['1', '2', '3']);
    expect(asked.length).toBeGreaterThan(before);
    holding = false;
    hold.forEach((r) => r());
    await tick(10);
    expect(grid.getNode(1)!.data.name).toBe('changed');
    // the default still purges: placeholders until the answers come
    holding = true;
    grid.refreshServerRows();
    await tick(0);
    expect(ids()[0]).toBe('…');
    holding = false;
    hold.forEach((r) => r());
    await tick(10);
    expect(ids()[0]).toBe('1');
  });

  it('refreshes one group level with route', async () => {
    grid = make({ groupBy: ['team'], groupDefaultExpanded: true });
    await tick(20);
    expect(ids()).toContain('[A]');
    const n = asked.length;
    expect(grid.refreshServerRows({ route: ['B'] })).toBe(true);
    await tick(20);
    const again = asked.slice(n);
    expect(again.length).toBeGreaterThan(0);
    expect(again.every((p) => p.groupKeys[0] === 'B')).toBe(true);
    expect(grid.refreshServerRows({ route: ['Z'] })).toBe(false);
  });

  it('applyServerTransaction removes and adds in the loaded blocks; rows move', async () => {
    grid = make();
    await tick(10);
    expect(ids()).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12']);
    const n = asked.length;
    table = table.filter((r) => r.id !== 2);
    const events: string[] = [];
    grid.on('transactionApplied', (e) =>
      events.push(`+${e.added.length} -${e.removed.length} ~${e.updated.length}`),
    );
    const res = grid.applyServerTransaction({ remove: [2], update: [{ id: 3, qty: 99 }] });
    expect(res.status).toBe('applied');
    expect(res.removed.map((x) => x.id)).toEqual(['2']);
    expect(ids()).toEqual(['1', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12']);
    expect(grid.getNode(3)!.data.qty).toBe(99);
    expect(grid.getNode(2)).toBeUndefined();
    // inserted in the middle, the rows after it move down into the next blocks
    const fresh = { id: 50, name: 'new', team: 'A', qty: 1 };
    table.splice(1, 0, fresh);
    const add = grid.applyServerTransaction({ add: [fresh], addIndex: 1 });
    expect(add.added.map((x) => x.id)).toEqual(['50']);
    expect(ids()).toEqual(['1', '50', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12']);
    expect(events).toEqual(['+0 -1 ~1', '+1 -0 ~0']);
    // nothing was loaded again
    await tick(10);
    expect(asked.length).toBe(n);
    // not the user's changes
    expect(grid.hasChanges()).toBe(false);
  });

  it('adds at the end by default and reports unknown ids', async () => {
    grid = make();
    await tick(10);
    const res = grid.applyServerTransaction({
      add: [{ id: 13, name: 'row 13', team: 'A', qty: 0 }],
      remove: [404],
    });
    expect(res.notFound).toEqual(['404']);
    expect(ids().at(-1)).toBe('13');
    expect(grid.getDisplayedRowCount()).toBe(13);
  });

  it('a level that has not loaded reports notLoaded', async () => {
    grid = make({ groupBy: ['team'] });
    await tick(10);
    const res = grid.applyServerTransaction({ route: ['A'], add: [table[0]] });
    expect(res.status).toBe('notLoaded');
    expect(res.added).toEqual([]);
  });

  it('keeps the blocks on screen even past serverMaxBlocks, so they do not reload forever', async () => {
    grid = make({ serverMaxBlocks: 1 });
    await tick(20);
    expect(ids()).not.toContain('…');
    expect(asked).toHaveLength(3); // one request per block, once
  });
});
