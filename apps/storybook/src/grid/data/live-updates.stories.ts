import type { Meta, StoryObj } from '@storybook/html-vite';
import type { ColumnDef, ViewportSource } from 'gridnova';
import { controlsFor, gridArgs } from '../../docs/controls';
import { fakeServer } from '../../fake-server';
import { makeOrders, money, mount, orderColumns, params, seeded, type Row } from '../../support';

// The guide is live-updates.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Data/Live updates' };
export default meta;

const tickerColumns: ColumnDef<Row>[] = [
  { field: 'symbol', header: 'Symbol', width: 120 },
  { field: 'price', header: 'Price', width: 110, type: 'number', numberFormat: money },
  { field: 'change', header: 'Change', width: 100, type: 'number', numberFormat: money },
  { field: 'volume', header: 'Volume', width: 120, type: 'number', aggregate: 'sum' },
];

/** `n` instruments, the same every time. */
function instruments(n: number): Row[] {
  const rnd = seeded(11);
  return Array.from({ length: n }, (_, i) => ({
    id: i + 1,
    symbol: `T${String(i + 1).padStart(5, '0')}`,
    price: Math.round((20 + rnd() * 180) * 100) / 100,
    change: 0,
    volume: Math.floor(rnd() * 100000),
  }));
}

/**
 * A pretend price feed: while subscribed it pushes new prices for about a third of the rows in
 * view every `ms`. It keeps its own copy of each price: the grid's rows change only through push.
 */
function priceFeed(ms: number, log: (line: string) => void): ViewportSource<Row> {
  const rnd = seeded(5);
  const prices = new Map<string, number>();
  return {
    subscribe({ firstRow, lastRow, rowIds, rows }, push) {
      log(`subscribe rows ${firstRow}–${lastRow} (${rowIds.length} ids)`);
      const id = setInterval(() => {
        const picked = rows.filter(() => rnd() < 0.3);
        push(
          picked.map((r) => {
            const change = Math.round((rnd() - 0.5) * 200) / 100;
            const before = prices.get(String(r.id)) ?? (Number(r.price) || 100);
            const price = Math.max(1, Math.round((before + change) * 100) / 100);
            prices.set(String(r.id), price);
            return { id: r.id, price, change, volume: Number(r.volume ?? 0) + 10 };
          }),
        );
      }, ms);
      return () => clearInterval(id);
    },
  };
}

// the options on this page, as controls described from the core's comments
const tryControls = controlsFor(
  'GridOptions',
  ['viewportDebounce', 'flashChanges', 'flashDuration'],
  {
    args: { viewportDebounce: 100, flashChanges: true, flashDuration: 1000 },
  },
);

export const TryIt: StoryObj = {
  name: 'Try it',
  ...tryControls,
  parameters: params(
    'Change the options in Controls, then scroll: the log shows each new subscription once the rows in view have stayed the same for viewportDebounce ms.',
    [{ viewportDebounce: 600, flashChanges: false }],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        ...gridArgs(args),
        columns: tickerColumns,
        rowData: instruments(10000),
        getRowId: (r) => r.id,
        viewportSource: priceFeed(700, (line) => s.log(line)),
      });
    }),
};

export const Basic: StoryObj = {
  parameters: params(
    'viewportSource: the grid subscribes for the rows on screen and a pretend feed pushes new prices for those rows only. Scroll: the log shows each new subscription once the view settles.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: tickerColumns,
        rowData: instruments(10000),
        getRowId: (r) => r.id,
        flashChanges: true,
        viewportSource: priceFeed(700, (line) => s.log(line)),
      });
    }),
};

export const Debounce: StoryObj = {
  name: 'Waiting for the view to settle',
  parameters: params(
    'viewportDebounce: 600 subscribes only after the rows in view have stayed the same for 600 ms, so a fast scroll makes one subscription, not dozens.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: tickerColumns,
        rowData: instruments(10000),
        getRowId: (r) => r.id,
        flashChanges: true,
        viewportDebounce: 600,
        viewportSource: priceFeed(700, (line) => s.log(line)),
      });
    }),
};

export const WithDataSource: StoryObj = {
  name: 'With a data source',
  parameters: params(
    'viewportSource works with a dataSource too: the rows load in blocks, and pushes update the loaded rows in view.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: orderColumns,
        getRowId: (r) => r.id,
        flashChanges: true,
        dataSource: fakeServer(makeOrders(5000), { latency: 300 }),
        viewportSource: priceFeed(800, (line) => s.log(line)),
      });
    }),
};

export const RemoteChanges: StoryObj<{ live: boolean }> = {
  name: 'Cell values from elsewhere',
  args: { live: true },
  parameters: params(
    'applyRemoteChanges writes single cells by row id and column id, as values from another user or a feed of cell updates. Here a Qty changes every 600 ms; unknown rows are skipped.',
    [{ live: false }],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(200),
        getRowId: (r) => r.id,
        editable: true,
        flashChanges: true,
      });
      const rnd = seeded(9);
      s.button(bar, 'Write to an unknown row', () => {
        const r = grid.applyRemoteChanges([{ rowId: 99999, colId: 'qty', value: 1 }]);
        s.log(`updated ${r.updated.length}, conflicts ${r.conflicts}, skipped ${r.skipped.length}`);
      });
      if (!args.live) return;
      s.every(600, () => {
        const rowId = 1 + Math.floor(rnd() * 15);
        grid.applyRemoteChanges([{ rowId, colId: 'qty', value: 1 + Math.floor(rnd() * 20) }], {
          flash: true,
        });
      });
    }),
};
