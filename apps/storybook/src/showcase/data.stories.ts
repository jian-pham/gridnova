import type { Meta, StoryObj } from '@storybook/html-vite';
import {
  exportWorkbook,
  type ColumnDef,
  type Grid,
  type PivotConfig,
  type PivotShowAs,
} from 'gridnova';
import { graphqlSource, odataSource, restSource } from 'gridnova/adapters';
import { adapterServer } from '../demos/adapter-server';
import { fakeServer, fakeTreeServer, folderChildren, type FolderRow } from '../fake-server';
import {
  delay,
  makeOrders,
  makeTree,
  money,
  mount,
  orderColumns,
  params,
  PRODUCTS,
  REGIONS,
  seeded,
  STATUSES,
  type Row,
  type Scope,
  withoutFields,
} from '../support';

// the id keeps the story ids (and the e2e tests' URLs) from before the docs moved
const meta: Meta = { title: 'Showcase/Data', id: 'data', tags: ['autodocs'] };
export default meta;

const cat = (category: string, extra: Record<string, unknown> = {}) => ({
  table: { category },
  ...extra,
});

const columns: ColumnDef<Row>[] = [
  { field: 'code', header: 'Order', width: 120 },
  { field: 'customer', header: 'Customer', width: 160 },
  { field: 'region', header: 'Region', width: 100, type: 'select', options: REGIONS },
  { field: 'product', header: 'Product', width: 120, type: 'select', options: PRODUCTS },
  { field: 'qty', header: 'Qty', width: 80, type: 'number', aggregate: 'sum' },
  { field: 'price', header: 'Price', width: 110, type: 'number', numberFormat: money },
  { field: 'status', header: 'Status', width: 110, type: 'select', options: STATUSES },
];

// ------------------------------------------------------------------ group, tree & pivot

interface ShapeArgs {
  mode: 'group' | 'tree' | 'pivot';
  groupBy: string[];
  groupDefaultExpanded: boolean | number;
  groupPanel: boolean;
  groupTotalRow: 'top' | 'bottom';
  grandTotalRow: 'none' | 'top' | 'bottom' | 'pinnedBottom';
  groupAggFiltering: boolean;
  stickyGroupRows: boolean;
  aggregateParents: boolean;
  rowDrag: boolean;
  lazyChildren: boolean;
  latency: number;
  pivotRows: string[];
  pivotColumns: string[];
  rowTotals: boolean;
  grandTotals: boolean;
  pivotChart: 'off' | 'bar' | 'stackedBar' | 'line' | 'area' | 'pie';
  chartCrossFilter: boolean;
  showAs: (typeof SHOW_AS)[number];
  calculated: boolean;
  pivotDrillDown: boolean;
}

/** The story's "show as" choices; the differences compare with the previous item of the last row field. */
const SHOW_AS = [
  'value',
  'percentOfTotal',
  'percentOfRow',
  'percentOfColumn',
  'percentOfParentRow',
  'percentOfParentColumn',
  'runningTotal',
  'differenceFromPrevious',
  'percentDifferenceFromPrevious',
  'rank',
] as const;

function showAsOf(choice: ShapeArgs['showAs'], rows: string[]): PivotShowAs | undefined {
  if (choice === 'value') return undefined;
  if (choice === 'differenceFromPrevious' || choice === 'percentDifferenceFromPrevious')
    return {
      differenceFrom: rows[rows.length - 1],
      item: 'previous',
      percent: choice === 'percentDifferenceFromPrevious',
    };
  return choice;
}

const groupColumns: ColumnDef<Row>[] = [
  { field: 'code', header: 'Order', width: 130 },
  { field: 'customer', header: 'Customer', width: 160 },
  { field: 'region', header: 'Region', width: 100, type: 'select', options: REGIONS },
  { field: 'product', header: 'Product', width: 120, type: 'select', options: PRODUCTS },
  { field: 'month', header: 'Month', width: 80 },
  { field: 'date', header: 'Date', width: 110, type: 'date' },
  { field: 'qty', header: 'Qty', width: 80, type: 'number', aggregate: 'sum', editable: true },
  {
    field: 'price',
    header: 'Price (avg)',
    width: 110,
    type: 'number',
    numberFormat: money,
    aggregate: 'avg',
  },
  { field: 'status', header: 'Status', width: 110, type: 'select', options: STATUSES },
];

const folderColumns: ColumnDef<FolderRow>[] = [
  { field: 'name', header: 'Name', width: 280, tree: true },
  { field: 'kind', header: 'Kind', width: 90 },
  { field: 'size', header: 'Size (kB)', width: 110, type: 'number' },
];

function groupMode(s: Scope, args: ShapeArgs): void {
  s.note(
    'Grouped rows with totals (sum of Qty, average Price). Drag headers onto the group panel, drag chips to reorder, × to ungroup; Left / Right collapse and expand. groupTotalRow "bottom" puts each open group\'s totals in a footer row; grandTotalRow adds a grand total. With groupAggFiltering, ">400" under Qty keeps the groups whose total is above 400. Edit a Qty: the totals follow.',
  );
  const bar = s.toolbar();
  const grid = s.grid<Row>({
    columns: groupColumns,
    rowData: makeOrders(2000),
    getRowId: (r) => r.id,
    groupBy: args.groupBy,
    groupDefaultExpanded: args.groupDefaultExpanded,
    groupPanel: args.groupPanel || undefined,
    groupTotalRow: args.groupTotalRow === 'bottom' ? 'bottom' : undefined,
    grandTotalRow: args.grandTotalRow === 'none' ? undefined : args.grandTotalRow,
    filterRow: true,
    groupAggFiltering: args.groupAggFiltering || undefined,
    stickyGroupRows: args.stickyGroupRows || undefined,
    animateRows: true,
  });
  s.button(bar, 'Expand all', () => grid.expandAll());
  s.button(bar, 'Collapse all', () => grid.collapseAll());
  grid.on('groupByChanged', () => s.log(`groupBy ${JSON.stringify(grid.getGroupBy())}`));
}

function treeMode(s: Scope, args: ShapeArgs): void {
  const bar = s.toolbar();
  if (args.lazyChildren) {
    s.note(
      'treeData.getChildren loads a folder\'s children when it opens; isParent says which rows have a toggle. "Folder B" fails the first time: its error row has a Retry button.',
    );
    const failed = new Set<string>();
    const grid = s.grid<FolderRow>({
      columns: folderColumns,
      rowData: folderChildren(null),
      getRowId: (r) => r.id,
      stickyGroupRows: args.stickyGroupRows || undefined,
      treeData: {
        isParent: (r) => r.hasChildren,
        getChildren: async (parent, { signal }) => {
          await delay(args.latency, signal);
          if (parent.id === 'Folder B' && !failed.has(parent.id)) {
            failed.add(parent.id);
            throw new Error('Server unavailable');
          }
          return folderChildren(parent.id);
        },
      },
    });
    s.button(bar, 'Refresh Folder A', () => grid.refreshChildren('Folder A'));
    grid.on('childrenLoaded', (e) => s.log(`childrenLoaded ${e.node.id}: ${e.children.length}`));
    grid.on('childrenLoadError', (e) => s.log(`childrenLoadError ${e.node.id}`));
    return;
  }
  s.note(
    'Nested rows from children arrays. With aggregateParents each parent shows the sum of the leaves under it; edit a leaf budget and the parents follow. Drag a row by its handle: drop on the middle of a row to move it inside; Ctrl+Z undoes.',
  );
  const grid = s.grid<Row>({
    columns: [
      { field: 'name', header: 'Team', width: 240, tree: true, rowDrag: args.rowDrag || undefined },
      {
        field: 'budget',
        header: 'Budget',
        type: 'number',
        width: 140,
        aggregate: 'sum',
        numberFormat: { style: 'currency', currency: 'USD', maximumFractionDigits: 0 },
      },
    ],
    rowData: makeTree(),
    getRowId: (r) => r.id,
    editable: true,
    stickyGroupRows: args.stickyGroupRows || undefined,
    treeData: { defaultExpanded: true, aggregateParents: args.aggregateParents || undefined },
  });
  s.button(bar, 'Move Finance into Sales', () => grid.moveRows([9], 6, 'inside'));
  s.button(bar, 'Undo', () => grid.undo());
  grid.on('rowsMoved', (e) =>
    s.log(`rowsMoved ${e.nodes.map((n) => n.id).join(',')} ${e.position} ${e.target.id}`),
  );
}

function pivotMode(s: Scope, args: ShapeArgs): void {
  s.note(
    "Pivot mode: one row per region, one column per product, the sum of Qty and the average Price in each cell. Edit the setup in the side panel's Pivot tab. pivotChart charts it: pivot rows are the categories, its columns the series; with chartCrossFilter a click (or Enter on a mark reached with the arrow keys) filters the pivot on every row field of the category. Fields like date:quarter group the dates by an interval; showAs shows Qty as a share (of the total, row, column or parent), a running total, the difference from the previous item of the last row field, or a rank; calculated adds Revenue = Qty × Avg price; with pivotDrillDown a double-click on a number lists the orders behind it.",
  );
  const bar = s.toolbar();
  const rows = args.pivotRows.length ? args.pivotRows : ['region'];
  const showAs = showAsOf(args.showAs, rows);
  const values: PivotConfig<Row>['values'] = [
    {
      field: 'qty',
      ...(showAs ? { showAs } : {}),
    },
    { field: 'price', id: 'price', aggregate: 'avg', header: 'Avg price' },
  ];
  if (args.calculated)
    values.push(
      { field: 'qty', id: 'units', hidden: true },
      {
        id: 'revenue',
        header: 'Revenue',
        calculate: (v) => (v.units ?? 0) * (v.price ?? 0),
        numberFormat: { maximumFractionDigits: 0 },
      },
    );
  const config: PivotConfig<Row> = {
    rows,
    columns: args.pivotColumns,
    values,
    rowTotals: args.rowTotals,
    grandTotals: args.grandTotals,
  };
  const grid = s.grid<Row>(
    {
      columns: groupColumns,
      rowData: makeOrders(3000),
      getRowId: (r) => r.id,
      pivot: config,
      pivotDrillDown: args.pivotDrillDown || undefined,
      sidePanel: { panels: ['columns', 'pivot'] },
    },
    { height: args.pivotChart === 'off' ? 420 : 300 },
  );
  s.button(bar, 'Pivot off', () => grid.setPivot(null));
  s.button(bar, 'Pivot on', () => grid.setPivot(config));
  s.button(bar, 'Month × region', () =>
    grid.setPivot({ ...config, rows: ['month'], columns: ['region'] }),
  );
  s.button(bar, 'computePivot → log', () => {
    const p = grid.computePivot(config);
    s.log(`computePivot: ${p.columns.length} columns, ${p.rows.length} rows`);
  });
  if (args.pivotChart !== 'off') {
    const box = document.createElement('div');
    box.style.height = '320px';
    s.root.appendChild(box);
    const chart = grid.openPivotChart({
      type: args.pivotChart,
      container: box,
      title: 'Qty',
      crossFilter: args.chartCrossFilter,
    });
    s.onCleanup(() => chart?.close());
  }
}

export const GroupTreePivot: StoryObj<ShapeArgs> = {
  name: 'Group, tree & pivot',
  args: {
    mode: 'group',
    groupBy: ['region', 'product'],
    groupDefaultExpanded: 1,
    groupPanel: true,
    groupTotalRow: 'top',
    grandTotalRow: 'none',
    groupAggFiltering: false,
    stickyGroupRows: false,
    aggregateParents: true,
    rowDrag: true,
    lazyChildren: false,
    latency: 600,
    pivotRows: ['region'],
    pivotColumns: ['product'],
    rowTotals: true,
    grandTotals: true,
    pivotChart: 'off',
    chartCrossFilter: true,
    showAs: 'value',
    calculated: false,
    pivotDrillDown: true,
  },
  argTypes: {
    mode: { control: 'inline-radio', options: ['group', 'tree', 'pivot'] },
    groupBy: cat('Group', {
      control: 'inline-check',
      options: ['region', 'product', 'status', 'month', 'date:year', 'date:month'],
      if: { arg: 'mode', eq: 'group' },
    }),
    groupDefaultExpanded: cat('Group', {
      control: 'inline-radio',
      options: [false, 1, 2, true],
      if: { arg: 'mode', eq: 'group' },
    }),
    groupPanel: cat('Group', { if: { arg: 'mode', eq: 'group' } }),
    groupTotalRow: cat('Group', {
      control: 'inline-radio',
      options: ['top', 'bottom'],
      if: { arg: 'mode', eq: 'group' },
    }),
    grandTotalRow: cat('Group', {
      control: 'inline-radio',
      options: ['none', 'top', 'bottom', 'pinnedBottom'],
      if: { arg: 'mode', eq: 'group' },
    }),
    groupAggFiltering: cat('Group', { if: { arg: 'mode', eq: 'group' } }),
    stickyGroupRows: cat('Group', { if: { arg: 'mode', neq: 'pivot' } }),
    aggregateParents: cat('Tree', { if: { arg: 'mode', eq: 'tree' } }),
    rowDrag: cat('Tree', { if: { arg: 'mode', eq: 'tree' } }),
    lazyChildren: cat('Tree', { if: { arg: 'mode', eq: 'tree' } }),
    latency: cat('Tree', {
      control: { type: 'range', min: 0, max: 3000, step: 100 },
      if: { arg: 'lazyChildren' },
    }),
    pivotRows: cat('Pivot', {
      control: 'inline-check',
      options: ['region', 'status', 'month', 'date:year', 'date:quarter'],
      if: { arg: 'mode', eq: 'pivot' },
    }),
    pivotColumns: cat('Pivot', {
      control: 'inline-check',
      options: ['product', 'status', 'month', 'date:quarterOfYear', 'date:year'],
      if: { arg: 'mode', eq: 'pivot' },
    }),
    rowTotals: cat('Pivot', { if: { arg: 'mode', eq: 'pivot' } }),
    grandTotals: cat('Pivot', { if: { arg: 'mode', eq: 'pivot' } }),
    pivotChart: cat('Pivot', {
      control: 'inline-radio',
      options: ['off', 'bar', 'stackedBar', 'line', 'area', 'pie'],
      if: { arg: 'mode', eq: 'pivot' },
    }),
    chartCrossFilter: cat('Pivot', { if: { arg: 'mode', eq: 'pivot' } }),
    showAs: cat('Pivot', {
      control: 'select',
      options: SHOW_AS,
      if: { arg: 'mode', eq: 'pivot' },
    }),
    calculated: cat('Pivot', { if: { arg: 'mode', eq: 'pivot' } }),
    pivotDrillDown: cat('Pivot', { if: { arg: 'mode', eq: 'pivot' } }),
  },
  parameters: params(
    'Pick a mode in Controls: grouped rows with totals, tree data (nested, lazy loaded, drag to move), or a pivot table with an optional chart. The other controls follow the mode.',
    [
      {
        groupTotalRow: 'bottom',
        grandTotalRow: 'pinnedBottom',
        groupAggFiltering: true,
        stickyGroupRows: true,
      },
      { mode: 'tree' },
      { mode: 'tree', lazyChildren: true, latency: 0, stickyGroupRows: true },
      { mode: 'pivot' },
      { mode: 'pivot', pivotChart: 'stackedBar', pivotColumns: [] },
      { mode: 'pivot', pivotChart: 'bar', pivotRows: ['region', 'status'], pivotColumns: [] },
      {
        mode: 'pivot',
        pivotRows: ['date:year', 'date:quarter'],
        pivotColumns: ['date:quarterOfYear'],
        showAs: 'percentOfRow',
        calculated: true,
      },
      {
        mode: 'pivot',
        pivotRows: ['date:year'],
        pivotColumns: ['region'],
        showAs: 'percentDifferenceFromPrevious',
      },
      { mode: 'group', groupBy: ['date:year', 'date:month'] },
    ],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      if (args.mode === 'tree') treeMode(s, args);
      else if (args.mode === 'pivot') pivotMode(s, args);
      else groupMode(s, args);
    }),
};

// ------------------------------------------------------------------ server data

interface ServerArgs {
  source: 'blocks' | 'pages' | 'tree';
  rowCount: number;
  latency: number;
  serverMaxBlocks: number;
}

export const ServerData: StoryObj<ServerArgs> = {
  name: 'Server data',
  args: { source: 'blocks', rowCount: 100000, latency: 400, serverMaxBlocks: 6 },
  argTypes: {
    source: {
      control: {
        type: 'inline-radio',
        labels: { blocks: 'infinite scroll', pages: 'pages', tree: 'tree (parentId)' },
      },
      options: ['blocks', 'pages', 'tree'],
    },
    rowCount: {
      control: 'select',
      options: [1000, 100000, 500000],
      if: { arg: 'source', neq: 'tree' },
    },
    latency: { control: { type: 'range', min: 0, max: 3000, step: 100 } },
    serverMaxBlocks: { if: { arg: 'source', neq: 'tree' } },
  },
  parameters: params(
    'rowData is replaced by a dataSource: a pretend server that filters, sorts and slices the table after a delay; the log shows each request. Scroll fast to see placeholder rows load in blocks of 50, cached up to serverMaxBlocks. "Refresh" purges, "Refresh, keep rows" keeps the rows on screen until the answers come. The Server buttons change the table, then tell the grid with applyServerTransaction: the loaded rows move without a reload. Source "tree" asks for each open folder\'s children with parentId.',
    [
      { source: 'pages', rowCount: 1000, latency: 0 },
      { source: 'tree', latency: 0 },
    ],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      if (args.source === 'tree') {
        const grid = s.grid<FolderRow>({
          columns: folderColumns,
          getRowId: (r) => r.id,
          treeData: { isParent: (r) => r.hasChildren },
          dataSource: fakeTreeServer({
            latency: args.latency,
            onRequest: (p) =>
              s.log(`getRows parentId=${p.parentId ?? '(top)'} ${p.startRow}-${p.endRow}`),
          }),
        });
        grid.on('rowsLoadError', (e) => s.log(`rowsLoadError ${e.parentId ?? ''}`));
        return;
      }
      const bar = s.toolbar();
      const table = makeOrders(args.rowCount);
      let next = table.length + 1;
      const grid = s.grid<Row>({
        columns: columns.map((c) => (c.field === 'region' ? { ...c, filterValues: REGIONS } : c)),
        getRowId: (r) => r.id,
        serverBlockSize: 50,
        serverMaxBlocks: args.serverMaxBlocks,
        flashChanges: true,
        filterRow: true,
        editable: true,
        statusColumn: true,
        pagination: args.source === 'pages' || undefined,
        dataSource: fakeServer(table, {
          latency: args.latency,
          onRequest: (p) =>
            s.log(
              `getRows ${p.startRow}–${p.endRow} sort=${JSON.stringify(p.sort)} filter=${JSON.stringify(p.filter)} q="${p.quickFilter}"`,
            ),
        }),
      });
      s.button(bar, 'Refresh', () => grid.refreshServerRows());
      s.button(bar, 'Refresh, keep rows', () => grid.refreshServerRows({ purge: false }));
      s.button(bar, 'Server: add on top', () => {
        const row = { ...makeOrders(1)[0], id: next, code: `SO-NEW-${next++}` };
        table.unshift(row);
        const r = grid.applyServerTransaction({ add: [row], addIndex: 0 }, { flash: true });
        s.log(`applyServerTransaction added ${r.added.length}`);
      });
      s.button(bar, 'Server: remove row 2', () => {
        const [gone] = table.splice(1, 1);
        if (!gone) return;
        const r = grid.applyServerTransaction({ remove: [gone.id] });
        s.log(`applyServerTransaction removed ${r.removed.length}`);
      });
      s.button(bar, 'Server: qty +1 on top 3', () => {
        const update = table.slice(0, 3).map((r) => ({ id: r.id, qty: ++r.qty }));
        grid.applyServerTransaction({ update }, { flash: true });
      });
      grid.on('rowsLoadError', (e) => s.log(`rowsLoadError ${String(e.error)}`));
    }),
};

// ------------------------------------------------------------------ data adapters

interface AdapterArgs {
  protocol: 'odata' | 'rest' | 'graphql';
  batch: boolean;
  grouped: boolean;
  latency: number;
  maxQty: number;
}

const GQL_ORDERS = `query Orders($offset: Int, $limit: Int, $sort: [Sort!], $filter: JSON, $search: String, $groupBy: String, $aggregates: [Aggregate!]) {
  orders(offset: $offset, limit: $limit, sort: $sort, filter: $filter, search: $search, groupBy: $groupBy, aggregates: $aggregates) { nodes totalCount }
}`;

export const DataAdapters: StoryObj<AdapterArgs> = {
  name: 'Data adapters',
  args: { protocol: 'odata', batch: false, grouped: false, latency: 300, maxQty: 100 },
  argTypes: {
    protocol: {
      control: {
        type: 'inline-radio',
        labels: { odata: 'OData v4', rest: 'REST', graphql: 'GraphQL' },
      },
      options: ['odata', 'rest', 'graphql'],
    },
    batch: { if: { arg: 'protocol', eq: 'odata' } },
    latency: { control: { type: 'range', min: 0, max: 2000, step: 100 } },
    maxQty: { control: { type: 'number', min: 1 } },
  },
  parameters: params(
    'gridnova/adapters: odataSource, restSource and graphqlSource make the dataSource and the save handler from a URL. A pretend server in the page answers their requests (the log shows each one: the sort, filters, filter builder, quick filter, paging and group rows as OData $filter / $apply, REST query parameters or GraphQL variables). Edit cells, add or delete rows, then Save: a Qty above maxQty is refused by the server and its message lands on the cell. With batch, OData sends one atomic $batch, so nothing is saved while one row is refused.',
    [
      { protocol: 'rest', latency: 0 },
      { protocol: 'graphql', latency: 0, grouped: true },
      { protocol: 'odata', batch: true, grouped: true, latency: 0 },
    ],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const table = makeOrders(2000);
      const fetch = adapterServer(table, {
        latency: args.latency,
        maxQty: args.maxQty,
        log: (line) => s.log(line),
      });
      const cols = withoutFields(orderColumns, 'vip');
      // the date column holds days: an Edm.Date on the OData side
      const shared = {
        columns: cols,
        fields: { date: { type: 'date' as const } },
        fetch,
        quickFilterFields: ['code', 'customer'],
        keyFromServer: true,
      };
      const source =
        args.protocol === 'odata'
          ? odataSource<Row>({ ...shared, url: '/odata/Orders', batch: args.batch || undefined })
          : args.protocol === 'rest'
            ? restSource<Row>({ ...shared, url: '/api/orders' })
            : graphqlSource<Row>({
                ...shared,
                url: '/graphql',
                query: GQL_ORDERS,
                mutations: {
                  insert: 'mutation($input: OrderInput!) { addOrder(input: $input) { id } }',
                  update:
                    'mutation($key: ID!, $input: OrderInput!) { updateOrder(id: $key, input: $input) { id } }',
                  delete: 'mutation($key: ID!) { deleteOrder(id: $key) }',
                },
              });
      let nextNew = -1;
      const grid = s.grid<Row>({
        columns: cols,
        getRowId: (r) => r.id,
        dataSource: source,
        onSave: source.save,
        serverBlockSize: 50,
        editable: true,
        statusColumn: true,
        filterRow: true,
        filterBuilder: true,
        groupBy: args.grouped ? ['region'] : undefined,
        getChildCount: args.grouped ? (g) => g.__count : undefined,
      });
      if (args.protocol !== 'graphql') {
        // the region list of the filter popup, from the server
        source
          .getFilterValues('region')
          .then((values) => {
            s.log(`getFilterValues('region') → ${JSON.stringify(values)}`);
            grid.setColumns(
              cols.map((c) => (c.field === 'region' ? { ...c, filterValues: values } : c)),
            );
          })
          .catch((e) => s.log(`getFilterValues failed: ${String(e)}`));
      }
      s.button(bar, 'Save', async () => {
        const r = await grid.save();
        s.log(
          r.ok
            ? `saved ${r.saved} row(s)`
            : `not saved (${r.reason}): ${r.errors.map((e) => `${e.rowId} ${e.colId ?? ''} ${e.message}`).join('; ')}`,
        );
      });
      s.button(bar, 'Add row', () =>
        grid.addRows([
          { id: nextNew--, code: 'SO-NEW', customer: 'New Co.', region: 'North', qty: 1, price: 0 },
        ]),
      );
      s.button(bar, 'Delete selected', () => grid.deleteRows());
      s.button(bar, 'Revert', () => grid.revertChanges());
      s.button(bar, 'Filter builder…', () => grid.openFilterBuilder());
      grid.on('rowsLoadError', (e) => s.log(`rowsLoadError ${String(e.error)}`));
    }),
};

// ------------------------------------------------------------------ live updates

interface LiveArgs {
  feed: 'transactions' | 'viewport';
  live: boolean;
  tickMs: number;
  flashDuration: number;
  dragToPlan: boolean;
  copy: boolean;
}

function viewportFeed(s: Scope, args: LiveArgs): void {
  s.note(
    'viewportSource: the grid subscribes for the rows on screen and a pretend price feed pushes new prices for those rows only. Scroll: the log shows each new subscription.',
  );
  const rnd = seeded(11);
  const rows = Array.from({ length: 10000 }, (_, i) => ({
    id: i + 1,
    symbol: `T${String(i + 1).padStart(5, '0')}`,
    price: Math.round((20 + rnd() * 180) * 100) / 100,
    change: 0,
    volume: Math.floor(rnd() * 100000),
  }));
  const feed = new Map<number, number>();
  s.grid<Row>({
    columns: [
      { field: 'symbol', header: 'Symbol', width: 120 },
      { field: 'price', header: 'Price', width: 110, type: 'number', numberFormat: money },
      { field: 'change', header: 'Change', width: 100, type: 'number', numberFormat: money },
      { field: 'volume', header: 'Volume', width: 120, type: 'number', aggregate: 'sum' },
    ],
    rowData: rows,
    getRowId: (r) => r.id,
    flashChanges: true,
    flashDuration: args.flashDuration,
    viewportSource: {
      subscribe({ firstRow, lastRow, rows: inView }, push) {
        s.log(`subscribe rows ${firstRow}–${lastRow} (${inView.length})`);
        if (!args.live) return () => {};
        const id = setInterval(() => {
          const picked = inView.filter(() => rnd() < 0.3);
          push(
            // the feed's own copy of each price: the grid's rows change only through push
            picked.map((r) => {
              const change = Math.round((rnd() - 0.5) * 200) / 100;
              const before = feed.get(r.id) ?? r.price;
              const price = Math.max(1, Math.round((before + change) * 100) / 100);
              feed.set(r.id, price);
              return { id: r.id, price, change, volume: r.volume + 10 };
            }),
          );
        }, args.tickMs);
        return () => clearInterval(id);
      },
    },
  });
}

function transactionFeed(s: Scope, args: LiveArgs): void {
  s.note(
    'applyTransaction applies data pushed by a server without marking rows as changed; flashChanges lights cells up green or red. Edit a Qty first, then "Server updates qty": the cell keeps your value and is marked as a conflict (its tooltip shows the server\'s). "Reload" shows the loading overlay.',
  );
  const bar = s.toolbar();
  const cols = args.dragToPlan ? s.columns() : undefined;
  const live: ColumnDef<Row>[] = columns.map((c) =>
    args.dragToPlan && c.field === 'code' ? { ...c, rowDrag: true, width: 140 } : c,
  );
  const grid = s.grid<Row>(
    {
      columns: live,
      rowData: makeOrders(100),
      getRowId: (r) => r.id,
      editable: true,
      statusColumn: true,
      flashChanges: true,
      flashDuration: args.flashDuration,
    },
    { parent: cols },
  );
  if (cols) {
    s.note(
      'dragToPlan: drag orders by their handle to Plan and back. They move (struck through on the source until saved), or are copied with copy.',
    );
    const plan = s.grid<Row>(
      { columns: live, rowData: [], getRowId: (r) => r.id, statusColumn: true },
      { parent: cols },
    );
    s.onCleanup(grid.addRowDropTarget(plan, { copy: args.copy }));
    s.onCleanup(plan.addRowDropTarget(grid, { copy: args.copy }));
    plan.on('rowsAdded', (e) => s.log(`plan: added ${e.nodes.map((n) => n.data.code).join(', ')}`));
  }

  const rnd = seeded(3);
  if (args.live)
    s.every(args.tickMs, () => {
      const update = Array.from({ length: 6 }, () => {
        const id = 1 + Math.floor(rnd() * 20);
        const price = Number(grid.getValue(id, 'price')) || 100;
        return { id, price: Math.round(price * (0.95 + rnd() * 0.1) * 100) / 100 };
      });
      grid.applyTransaction({ update });
    });

  let next = 1000;
  const report = (
    label: string,
    r: { added: unknown[]; updated: unknown[]; removed: unknown[]; notFound: unknown[] },
  ) =>
    s.log(
      `${label}: added ${r.added.length}, updated ${r.updated.length}, removed ${r.removed.length}, not found ${r.notFound.length}`,
    );
  s.button(bar, 'Server adds a row', () =>
    report(
      'add',
      grid.applyTransaction(
        {
          add: [
            { id: next, code: `SO-${next++}`, customer: 'Pushed Co.', region: 'North', qty: 3 },
          ],
          addIndex: 0,
        },
        { flash: true },
      ),
    ),
  );
  s.button(bar, 'Server updates qty of rows 1–5', () =>
    report(
      'update',
      grid.applyTransaction(
        { update: [1, 2, 3, 4, 5].map((id) => ({ id, qty: 1 + Math.floor(rnd() * 50) })) },
        { flash: true },
      ),
    ),
  );
  s.button(bar, 'Server removes row 6', () =>
    report('remove', grid.applyTransaction({ remove: [6] })),
  );
  s.button(bar, 'Update unknown id', () =>
    report('update', grid.applyTransaction({ update: [{ id: 99999, qty: 1 }] })),
  );
  s.button(bar, 'Flash Qty of rows 1–3', () =>
    grid.flashCells({ rows: [1, 2, 3], columns: ['qty'] }),
  );
  let alive = true;
  s.onCleanup(() => (alive = false));
  s.button(bar, 'Reload (loading overlay)', async () => {
    grid.setLoading('Refreshing prices…');
    await delay(1500);
    if (!alive) return;
    grid.setRowData(makeOrders(100));
    grid.setLoading(false);
  });
  grid.on('cellConflict', (e) =>
    s.log(
      `cellConflict row ${e.node.id} ${e.colId}: yours ${e.localValue}, server ${e.serverValue}`,
    ),
  );
}

export const LiveUpdates: StoryObj<LiveArgs> = {
  name: 'Live updates',
  args: {
    feed: 'transactions',
    live: true,
    tickMs: 700,
    flashDuration: 1000,
    dragToPlan: false,
    copy: false,
  },
  argTypes: {
    feed: { control: 'inline-radio', options: ['transactions', 'viewport'] },
    tickMs: { control: { type: 'range', min: 50, max: 2000, step: 50 } },
    flashDuration: { control: { type: 'range', min: 200, max: 3000, step: 100 } },
    dragToPlan: { if: { arg: 'feed', eq: 'transactions' } },
    copy: { if: { arg: 'dragToPlan' } },
  },
  parameters: params(
    'Data that changes while you look: server pushes through applyTransaction, or a viewport feed that only sends the rows on screen. Prices of the first rows tick while live is on.',
    [{ feed: 'viewport' }, { live: false, dragToPlan: true, copy: true }],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      if (args.feed === 'viewport') viewportFeed(s, args);
      else transactionFeed(s, args);
    }),
};

// ------------------------------------------------------------------ import, export & state

interface FilesArgs {
  grouped: boolean;
  onlySelected: boolean;
  orientation: 'portrait' | 'landscape';
  importMode: 'append' | 'replace' | 'update';
  persistState: boolean;
}

const exportColumns: ColumnDef<Row>[] = [
  { field: 'code', header: 'Order', width: 120 },
  {
    header: 'Customer',
    children: [
      { field: 'customer', header: 'Name', width: 160 },
      { field: 'region', header: 'Region', width: 100, type: 'select', options: REGIONS },
    ],
  },
  { field: 'product', header: 'Product', width: 120, type: 'select', options: PRODUCTS },
  { field: 'qty', header: 'Qty', width: 80, type: 'number', aggregate: 'sum' },
  { field: 'price', header: 'Price', width: 110, type: 'number', numberFormat: money },
  { field: 'date', header: 'Date', width: 120, type: 'date' },
  { field: 'status', header: 'Status', width: 110, type: 'select', options: STATUSES },
];

export const ImportExportState: StoryObj<FilesArgs> = {
  name: 'Import, export & state',
  args: {
    grouped: true,
    onlySelected: false,
    orientation: 'landscape',
    importMode: 'update',
    persistState: false,
  },
  argTypes: {
    grouped: cat('Export'),
    onlySelected: cat('Export'),
    orientation: cat('Export', { control: 'inline-radio', options: ['portrait', 'landscape'] }),
    importMode: cat('Import', {
      control: 'inline-radio',
      options: ['append', 'replace', 'update'],
    }),
    persistState: cat('State'),
  },
  parameters: params(
    'Export: each button downloads a file (or opens the print dialog) of the displayed rows: header groups, group rows, totals, number and date formats, notes and cell formats in Excel, page numbers in Word. Select cells and turn on onlySelected to export just those; "Workbook" writes one .xlsx with two sheets. Import: "Import file…" opens a CSV, TSV or .xlsx file, headers matched to columns; in update mode rows with the same Order code change, others are added, as tracked changes. State: sort, filter, resize or group, then "Save layout" keeps getState() and "Restore" applies it; persistState also keeps it in localStorage across reloads.',
    [{ grouped: false, onlySelected: true, importMode: 'append', persistState: true }],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid: Grid<Row> = s.grid<Row>({
        columns: exportColumns,
        rowData: makeOrders(300),
        getRowId: (r) => r.id,
        groupBy: args.grouped ? ['region'] : [],
        groupDefaultExpanded: true,
        groupPanel: true,
        filterRow: true,
        editable: true,
        statusColumn: true,
        persistState: args.persistState ? 'storybook-orders' : undefined,
        cellNotes: [{ rowId: 1, colId: 'qty', text: 'Exported as an Excel note' }],
        cellFormats: [{ rowId: 1, colId: 'price', format: { bold: true, background: '#fef9c3' } }],
      });
      const opts = { onlySelected: args.onlySelected, fileName: 'orders' };
      s.button(bar, 'CSV', () => grid.exportCsv(opts));
      s.button(bar, 'Excel', () => grid.exportExcel({ ...opts, sheetName: 'Orders' }));
      s.button(bar, 'PDF', () =>
        grid.exportPdf({ ...opts, title: 'Orders', orientation: args.orientation }),
      );
      s.button(bar, 'Word', () =>
        grid.exportWord({ ...opts, title: 'Orders', orientation: args.orientation }),
      );
      s.button(
        bar,
        'Print',
        () =>
          void grid.print({
            title: 'Orders',
            orientation: args.orientation,
            onlySelected: args.onlySelected,
          }),
      );
      s.button(bar, 'Workbook', () =>
        exportWorkbook(
          [
            { grid, sheetName: 'Orders' },
            { grid, sheetName: 'Quantities', options: { columns: ['code', 'product', 'qty'] } },
          ],
          { fileName: 'orders-workbook' },
        ),
      );
      s.button(bar, 'Preview CSV', () =>
        s.log(grid.getCsv({ ...opts, formatted: true }).slice(0, 400)),
      );

      const importOpts = { mode: args.importMode, key: 'code' } as const;
      s.button(bar, 'Import file…', async () => {
        const result = await grid.openImportDialog(importOpts);
        s.log(result ? `imported ${JSON.stringify(result)}` : 'no file');
      });
      s.button(bar, 'Import sample', () => {
        const result = grid.importRows(
          [
            ['Order', 'Name', 'Qty', 'Status'],
            ['SO-000001', 'Changed by import', '99', 'Paid'],
            ['SO-900001', 'New from import', '5', 'New'],
          ],
          importOpts,
        );
        s.log(
          `importRows → added ${result.added}, updated ${result.updated}, skipped ${result.skipped}`,
        );
      });
      s.button(bar, 'Discard', () => grid.revertChanges());

      let saved = grid.getState();
      s.button(bar, 'Save layout', () => {
        saved = grid.getState();
        s.log(`saved ${JSON.stringify(saved).slice(0, 200)}…`);
      });
      s.button(bar, 'Restore layout', () => grid.setState(saved));
      s.button(bar, 'Forget stored layout', () => localStorage.removeItem('storybook-orders'));
    }),
};
