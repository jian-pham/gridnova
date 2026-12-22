import type { Meta, StoryObj } from '@storybook/html-vite';
import { PivotCache, serverPivot, type DataSource, type DataSourceParams } from 'gridnova';
import { argsWith, controlsFor, gridArgs, mergeControls } from '../docs/controls';
import { fakeServer } from '../fake-server';
import { delay, mount, params, type Row } from '../support';
import { salesColumns, salesRows } from './pivot-data';

// The guide is pivot-server.mdx; these are the demos it shows.
const meta: Meta = { title: 'Pivot/Pivot on the server' };
export default meta;

/** A pretend server: pivot requests answered by serverPivot, others by the fake server. */
function pivotServer(
  rows: Row[],
  log: (p: DataSourceParams) => void,
  extra: Partial<DataSource<Row>> = {},
  cache?: PivotCache,
): DataSource<Row> {
  const plain = fakeServer(rows, { latency: 150 });
  return {
    ...extra,
    async getRows(p) {
      log(p);
      if (!p.pivot) return plain.getRows(p);
      await delay(150, p.signal);
      return serverPivot(rows, p, undefined, cache ? { cache } : {});
    },
  };
}

// the options on this page, as controls described from the core's comments
const tryControls = mergeControls(
  controlsFor('PivotSupport', ['showAs', 'calculate', 'drillDown'], {
    prefix: 'pivotSupport.',
    category: 'dataSource.pivotSupport',
    args: {
      'pivotSupport.showAs': true,
      'pivotSupport.calculate': true,
      'pivotSupport.drillDown': true,
    },
  }),
  controlsFor('GridOptions', ['pivotDrillDown'], { args: { pivotDrillDown: true } }),
);

export const TryIt: StoryObj = {
  name: 'Try it',
  ...tryControls,
  parameters: params(
    'Turn the pivotSupport flags off in Controls: the values the server does not work out leave the pivot (the share without showAs, the margin without calculate), and a double-click on a number opens nothing without drillDown. The log shows the values sent.',
    [
      {
        'pivotSupport.showAs': false,
        'pivotSupport.calculate': false,
        'pivotSupport.drillDown': false,
      },
    ],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const rows = salesRows(5000);
      const grid = s.grid<Row>({
        ...gridArgs(args),
        columns: salesColumns,
        getRowId: (r) => r.id,
        dataSource: pivotServer(
          rows,
          (p) =>
            s.log(
              p.pivotDrillDown
                ? `drill-down ${JSON.stringify(p.pivotDrillDown)}`
                : p.pivot
                  ? `values ${JSON.stringify(p.pivot.values)}`
                  : `rows ${p.startRow}–${p.endRow}`,
            ),
          { pivotSupport: argsWith(args, 'pivotSupport.') },
        ),
      });
      grid.setPivot({
        rows: ['region', 'city'],
        values: [
          'amount',
          { field: 'cost', hidden: true },
          { field: 'amount', showAs: 'percentOfParentRow', header: 'Share of region' },
          { id: 'margin', header: 'Margin', calculate: 'amount - cost' },
        ],
      });
    }),
};

export const Basic: StoryObj = {
  parameters: params(
    'With a dataSource, setPivot asks the server for the pivot. The log shows each request: params.pivot holds the setup, params.groupKeys the row group being opened.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const rows = salesRows(5000);
      const grid = s.grid<Row>({
        columns: salesColumns,
        getRowId: (r) => r.id,
        dataSource: pivotServer(rows, (p) =>
          s.log(
            p.pivot
              ? `pivot ${JSON.stringify(p.pivot)} groupKeys ${JSON.stringify(p.groupKeys)}`
              : `rows ${p.startRow}–${p.endRow}`,
          ),
        ),
      });
      grid.setPivot({ rows: ['region', 'city'], columns: ['product'], values: ['qty'] });
    }),
};

export const PivotSupport: StoryObj = {
  name: 'Shares, calculated values and drill-down',
  parameters: params(
    'pivotSupport says the server works out showAs, calculated values and drill-down, so the grid sends them. Double-click a number: the drill-down asks the server for its rows (logged).',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const rows = salesRows(5000);
      const grid = s.grid<Row>({
        columns: salesColumns,
        getRowId: (r) => r.id,
        pivotDrillDown: true,
        dataSource: pivotServer(
          rows,
          (p) =>
            s.log(
              p.pivotDrillDown
                ? `drill-down ${JSON.stringify(p.pivotDrillDown)}`
                : p.pivot
                  ? `values ${JSON.stringify(p.pivot.values)}`
                  : `rows ${p.startRow}–${p.endRow}`,
            ),
          { pivotSupport: { showAs: true, calculate: true, drillDown: true } },
        ),
      });
      grid.setPivot({
        rows: ['region', 'city'],
        values: [
          'amount',
          { field: 'cost', hidden: true },
          { field: 'amount', showAs: 'percentOfParentRow', header: 'Share of region' },
          { id: 'margin', header: 'Margin', calculate: 'amount - cost' },
        ],
      });
    }),
};

export const Cache: StoryObj = {
  name: 'Caching the pivot',
  parameters: params(
    'A PivotCache keeps the pivot of a query between requests: opening groups and scrolling cut it from the pivot already built. The log shows how many queries the cache holds.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const rows = salesRows(5000);
      const cache = new PivotCache({ size: 20 });
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: salesColumns,
        getRowId: (r) => r.id,
        dataSource: pivotServer(rows, () => undefined, {}, cache),
      });
      grid.setPivot({ rows: ['region', 'city'], columns: ['product'], values: ['amount'] });
      s.button(bar, 'Cache size → log', () => s.log(`cache.size = ${cache.size}`));
      s.button(bar, 'Clear the cache', () => {
        cache.clear();
        s.log('cache cleared');
      });
    }),
};
