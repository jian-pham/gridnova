import type { Meta, StoryObj } from '@storybook/html-vite';
import { makeOrders, mount, orderColumns, params, type Row } from '../../support';

// The guide is performance.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Advanced/Performance' };
export default meta;

const ms = (start: number) => `${Math.round(performance.now() - start)} ms`;

export const Basic: StoryObj = {
  name: 'A hundred thousand rows',
  parameters: params(
    '100,000 rows: only the rows and columns in view are in the page, so scrolling stays smooth. The buttons time a sort, a filter and grouping in this browser.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const rows = makeOrders(100_000);
      const start = performance.now();
      const grid = s.grid<Row>({ columns: orderColumns, rowData: rows, getRowId: (r) => r.id });
      s.log(`createGrid with ${rows.length.toLocaleString()} rows: ${ms(start)}`);
      const time = (label: string, fn: () => void) =>
        s.button(bar, label, () => {
          const t = performance.now();
          fn();
          s.log(`${label}: ${ms(t)}`);
        });
      time('Sort by customer', () => grid.setSortModel([{ colId: 'customer', dir: 'asc' }]));
      time('Sort by price ↓', () => grid.setSortModel([{ colId: 'price', dir: 'desc' }]));
      time('Filter qty > 10', () => grid.setFilterModel({ qty: { op: 'gt', value: 10 } }));
      time('Group by region', () => grid.setGroupBy(['region']));
      time('Reset', () => {
        grid.setGroupBy([]);
        grid.setFilterModel({});
        grid.setSortModel([]);
      });
    }),
};

export const Updates: StoryObj = {
  name: 'Frequent updates',
  parameters: params(
    'applyTransaction changes 20 prices of rows in view every 100 ms. Rows that only change values are drawn in place, without building their elements again; the footer totals follow.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const rows = makeOrders(10_000);
      const grid = s.grid<Row>({
        columns: orderColumns.map((c) =>
          'field' in c && c.field === 'price' ? { ...c, aggregate: 'avg' as const } : c,
        ),
        rowData: rows,
        getRowId: (r) => r.id,
        flashChanges: true,
      });
      // the prices as this "server" knows them, apart from the grid's rows
      const prices = new Map<number, number>(rows.slice(0, 30).map((r) => [r.id, r.price]));
      let tick = 0;
      s.every(100, () => {
        tick++;
        const update = Array.from({ length: 20 }, (_, i) => {
          const id = rows[(tick * 7 + i * 3) % 30]!.id as number;
          const price = Math.round(prices.get(id)! * (0.97 + ((tick + i) % 7) / 100) * 100) / 100;
          prices.set(id, price);
          return { id, price };
        });
        grid.applyTransaction({ update });
      });
    }),
};
