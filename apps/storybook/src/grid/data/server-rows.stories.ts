import type { Meta, StoryObj } from '@storybook/html-vite';
import type { DataSource, DataSourceParams } from 'gridnova';
import { controlsFor, gridArgs } from '../../docs/controls';
import { fakeServer } from '../../fake-server';
import { delay, makeOrders, mount, orderColumns, params, REGIONS, type Row } from '../../support';

// The guide is server-rows.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Data/Server rows' };
export default meta;

const describeRequest = (p: DataSourceParams) =>
  `getRows ${p.startRow}–${p.endRow} sort=${JSON.stringify(p.sort)} filter=${JSON.stringify(p.filter)}`;

// the options on this page, as controls described from the core's comments
const tryControls = controlsFor(
  'GridOptions',
  ['serverBlockSize', 'serverMaxBlocks', 'serverMaxRequests'],
  { args: { serverBlockSize: 100, serverMaxBlocks: 100, serverMaxRequests: 2 } },
);

export const TryIt: StoryObj = {
  name: 'Try it',
  ...tryControls,
  parameters: params(
    'Change the options in Controls, then scroll fast: the log shows each request. A small cache (serverMaxBlocks) makes blocks scrolled past load again when they come back.',
    [{ serverBlockSize: 20, serverMaxBlocks: 2, serverMaxRequests: 1 }],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        ...gridArgs(args),
        columns: orderColumns,
        getRowId: (r) => r.id,
        dataSource: fakeServer(makeOrders(100000), {
          latency: 400,
          onRequest: (p) => s.log(`getRows ${p.startRow}–${p.endRow}`),
        }),
      });
    }),
};

export const Basic: StoryObj = {
  parameters: params(
    'rowData is replaced by a dataSource: a pretend server with 100,000 orders that filters, sorts and slices after a delay. Scroll fast: placeholder rows load in blocks. The footer shows the totals the server sends.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: orderColumns.map((c) =>
          'field' in c && c.field === 'region' ? { ...c, filterValues: REGIONS } : c,
        ),
        getRowId: (r) => r.id,
        filterRow: true,
        dataSource: fakeServer(makeOrders(100000), {
          latency: 400,
          onRequest: (p) => s.log(describeRequest(p)),
        }),
      });
    }),
};

export const CacheAndRefresh: StoryObj = {
  name: 'Cache and refresh',
  parameters: params(
    'Blocks of 50 rows, at most 4 kept: scroll away and back and the oldest blocks load again. "Refresh" clears the rows; "Refresh, keep rows" keeps them on screen until the answers come.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: orderColumns,
        getRowId: (r) => r.id,
        serverBlockSize: 50,
        serverMaxBlocks: 4,
        dataSource: fakeServer(makeOrders(5000), {
          latency: 400,
          onRequest: (p) => s.log(`getRows ${p.startRow}–${p.endRow}`),
        }),
      });
      s.button(bar, 'Refresh', () => grid.refreshServerRows());
      s.button(bar, 'Refresh, keep rows', () => grid.refreshServerRows({ purge: false }));
    }),
};

export const ServerTransactions: StoryObj = {
  name: 'Server transactions',
  parameters: params(
    "The buttons change the server's table, then tell the grid with applyServerTransaction: the loaded rows move without a reload, and changed cells flash.",
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const table = makeOrders(1000);
      let next = table.length + 1;
      const grid = s.grid<Row>({
        columns: orderColumns,
        getRowId: (r) => r.id,
        flashChanges: true,
        dataSource: fakeServer(table, { latency: 200 }),
      });
      s.button(bar, 'Add on top', () => {
        const row = { ...makeOrders(1)[0], id: next, code: `SO-NEW-${next++}` };
        table.unshift(row);
        const r = grid.applyServerTransaction({ add: [row], addIndex: 0 }, { flash: true });
        s.log(`${r.status}: added ${r.added.length}`);
      });
      s.button(bar, 'Remove row 2', () => {
        const [gone] = table.splice(1, 1);
        if (!gone) return;
        const r = grid.applyServerTransaction({ remove: [gone.id] });
        s.log(`${r.status}: removed ${r.removed.length}`);
      });
      s.button(bar, 'Qty +1 on top 3', () => {
        const update = table.slice(0, 3).map((r) => ({ id: r.id, qty: ++r.qty }));
        const r = grid.applyServerTransaction({ update }, { flash: true });
        s.log(`${r.status}: updated ${r.updated.length}`);
      });
    }),
};

/**
 * A pretend server that groups: while `groupKeys` is shorter than `groupBy` it answers one row
 * per group (the key, the sum of qty and the row count), then the orders of the open group.
 * Filters are left out at group levels to keep it short.
 */
function groupingServer(table: Row[], log: (line: string) => void): DataSource<Row> {
  return {
    async getRows(p) {
      log(`getRows groupBy=${JSON.stringify(p.groupBy)} groupKeys=${JSON.stringify(p.groupKeys)}`);
      const level = p.groupKeys.length;
      if (level >= p.groupBy.length) {
        const keys = p.groupKeys;
        const inGroup = table.filter((r) => keys.every((k, i) => r[p.groupBy[i]!] === k));
        return fakeServer(inGroup, { latency: 300 }).getRows(p);
      }
      await delay(300, p.signal);
      const col = p.groupBy[level]!;
      const groups = new Map<unknown, Row>();
      for (const r of table) {
        if (!p.groupKeys.every((k, i) => r[p.groupBy[i]!] === k)) continue;
        let g = groups.get(r[col]);
        if (!g) groups.set(r[col], (g = { [col]: r[col], qty: 0, count: 0 }));
        g.qty += r.qty;
        g.count++;
      }
      const list = [...groups.values()].sort((a, b) =>
        String(a[col]).localeCompare(String(b[col])),
      );
      // the footer totals come with the top level
      const totals = level ? undefined : { qty: list.reduce((t, g) => t + g.qty, 0) };
      return { rows: list.slice(p.startRow, p.endRow), rowCount: list.length, totals };
    },
  };
}

export const GroupingOnTheServer: StoryObj = {
  name: 'Grouping on the server',
  parameters: params(
    'With groupBy, each request names the level it wants (groupKeys): the server answers group rows with their totals, then the rows of an open group. getChildCount shows the count next to each label.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: orderColumns,
        getRowId: (r) => r.id,
        groupBy: ['region', 'product'],
        getChildCount: (g) => g.count,
        dataSource: groupingServer(makeOrders(5000), (line) => s.log(line)),
      });
    }),
};

export const LoadErrors: StoryObj = {
  name: 'Load errors',
  parameters: params(
    'The first request fails: its rows stay placeholders, a "Could not load rows" chip shows and rowsLoadError fires. "Try again" calls refreshServerRows.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const server = fakeServer(makeOrders(1000), { latency: 300 });
      let calls = 0;
      const grid = s.grid<Row>({
        columns: orderColumns,
        getRowId: (r) => r.id,
        dataSource: {
          async getRows(p) {
            if (++calls === 1) {
              await delay(300, p.signal);
              throw new Error('503 Service Unavailable');
            }
            return server.getRows(p);
          },
        },
      });
      s.button(bar, 'Try again', () => grid.refreshServerRows());
      grid.on('rowsLoadError', (e) =>
        s.log(`rowsLoadError ${e.startRow}–${e.endRow}: ${String(e.error)}`),
      );
      grid.on('rowsLoaded', (e) => s.log(`rowsLoaded ${e.startRow}–${e.endRow} of ${e.rowCount}`));
    }),
};
