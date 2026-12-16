import type { Meta, StoryObj } from '@storybook/html-vite';
import type { ColumnDef } from 'gridnova';
import { fakeServer, fakeTreeServer, folderChildren, type FolderRow } from '../fake-server';
import {
  delay,
  describe,
  makeOrders,
  makeTree,
  money,
  mount,
  PRODUCTS,
  REGIONS,
  seeded,
  STATUSES,
  type Row,
} from '../support';

const columns: ColumnDef<Row>[] = [
  { field: 'code', header: 'Order', width: 120 },
  { field: 'customer', header: 'Customer', width: 160 },
  { field: 'region', header: 'Region', width: 100, type: 'select', options: REGIONS },
  { field: 'product', header: 'Product', width: 120, type: 'select', options: PRODUCTS },
  { field: 'qty', header: 'Qty', width: 80, type: 'number', aggregate: 'sum' },
  { field: 'price', header: 'Price', width: 110, type: 'number', numberFormat: money },
  { field: 'status', header: 'Status', width: 110, type: 'select', options: STATUSES },
];

const meta: Meta = { title: 'Data' };
export default meta;

export const ServerSide: StoryObj<{ rowCount: number; latency: number; pagination: boolean }> = {
  name: 'Server-side data',
  args: { rowCount: 100000, latency: 400, pagination: false },
  argTypes: {
    rowCount: { control: { type: 'select' }, options: [1000, 100000, 500000] },
    latency: { control: { type: 'range', min: 0, max: 3000, step: 100 } },
  },
  parameters: describe(
    'rowData is replaced by a dataSource: a pretend server that filters, sorts and slices the table after a delay. Scroll fast to see placeholder rows load in blocks; sort or filter and the request log shows what the grid sends. Edits stay on loaded rows.',
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const table = makeOrders(args.rowCount);
      const grid = s.grid<Row>({
        columns: columns.map((c) => (c.field === 'region' ? { ...c, filterValues: REGIONS } : c)),
        getRowId: (r) => r.id,
        dataSource: fakeServer(table, {
          latency: args.latency,
          onRequest: (p) =>
            s.log(
              `getRows ${p.startRow}–${p.endRow} sort=${JSON.stringify(p.sort)} filter=${JSON.stringify(p.filter)} q="${p.quickFilter}"`,
            ),
        }),
        filterRow: true,
        editable: true,
        statusColumn: true,
        pagination: args.pagination,
      });
      s.button(bar, 'Refresh', () => grid.refreshServerRows());
      grid.on('rowsLoadError', (e) => s.log(`rowsLoadError ${String(e.error)}`));
    }),
};

export const ServerCache: StoryObj<{ latency: number; serverMaxBlocks: number }> = {
  name: 'Server cache, refresh and transactions',
  args: { latency: 800, serverMaxBlocks: 6 },
  argTypes: { latency: { control: { type: 'range', min: 0, max: 3000, step: 100 } } },
  parameters: describe(
    'Blocks of 50 rows are cached (serverMaxBlocks, least recently seen dropped first). "Refresh" purges and shows placeholders; "Refresh, keep rows" keeps the rows on screen until the new answers come. The server buttons change the table, then tell the grid with applyServerTransaction: the loaded rows move without a reload (watch the request log stay quiet).',
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const table = makeOrders(5000);
      let next = table.length + 1;
      const grid = s.grid<Row>({
        columns,
        getRowId: (r) => r.id,
        serverBlockSize: 50,
        serverMaxBlocks: args.serverMaxBlocks,
        flashChanges: true,
        dataSource: fakeServer(table, {
          latency: args.latency,
          onRequest: (p) => s.log(`getRows ${p.startRow}–${p.endRow}`),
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
    }),
};

export const LiveViewport: StoryObj<{ tickMs: number; rows: number }> = {
  name: 'Live viewport data',
  args: { tickMs: 250, rows: 10000 },
  argTypes: { tickMs: { control: { type: 'range', min: 50, max: 2000, step: 50 } } },
  parameters: describe(
    'viewportSource: the grid subscribes for the rows on screen and a pretend price feed pushes new prices for those rows only. Scroll: the log shows each new subscription and the feed never sends values for rows out of view. Prices flash green or red.',
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const rnd = seeded(11);
      const rows = Array.from({ length: args.rows }, (_, i) => ({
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
        viewportSource: {
          subscribe({ firstRow, lastRow, rows: inView }, push) {
            s.log(`subscribe rows ${firstRow}–${lastRow} (${inView.length})`);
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
    }),
};

const folderColumns: ColumnDef<FolderRow>[] = [
  { field: 'name', header: 'Name', width: 280, tree: true },
  { field: 'kind', header: 'Kind', width: 90 },
  { field: 'size', header: 'Size (kB)', width: 110, type: 'number' },
];

export const LazyTreeChildren: StoryObj<{ latency: number }> = {
  name: 'Lazy tree children',
  args: { latency: 600 },
  parameters: describe(
    'treeData.getChildren loads a folder\'s children when it opens; isParent says which rows have a toggle. A loading row shows meanwhile. "Folder B" fails the first time: its error row has a Retry button (Enter works too). "Refresh Folder A" calls refreshChildren.',
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const failed = new Set<string>();
      const grid = s.grid<FolderRow>({
        columns: folderColumns,
        rowData: folderChildren(null),
        getRowId: (r) => r.id,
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
    }),
};

export const ServerTree: StoryObj<{ latency: number }> = {
  name: 'Server tree (parentId)',
  args: { latency: 400 },
  parameters: describe(
    'A dataSource with treeData.isParent: each open folder asks the server for its children with parentId (see the log). Sort a column: every open level loads again and stays open.',
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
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
    }),
};

export const Transactions: StoryObj<{ flash: boolean }> = {
  args: { flash: true },
  parameters: describe(
    'applyTransaction applies data pushed by a server without marking rows as changed. Edit a Qty cell first, then "Server updates qty" to see the conflict mark (the cell keeps your value, its tooltip shows the server\'s).',
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns,
        rowData: makeOrders(30),
        getRowId: (r) => r.id,
        editable: true,
        statusColumn: true,
      });
      let next = 1000;
      const rnd = seeded(11);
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
            { flash: args.flash },
          ),
        ),
      );
      s.button(bar, 'Server updates qty of rows 1–5', () =>
        report(
          'update',
          grid.applyTransaction(
            { update: [1, 2, 3, 4, 5].map((id) => ({ id, qty: 1 + Math.floor(rnd() * 50) })) },
            { flash: args.flash },
          ),
        ),
      );
      s.button(bar, 'Server removes row 6', () =>
        report('remove', grid.applyTransaction({ remove: [6] })),
      );
      s.button(bar, 'Update unknown id', () =>
        report('update', grid.applyTransaction({ update: [{ id: 99999, qty: 1 }] })),
      );
      grid.on('cellConflict', (e) =>
        s.log(
          `cellConflict row ${e.node.id} ${e.colId}: yours ${e.localValue}, server ${e.serverValue}`,
        ),
      );
    }),
};

export const LoadingOverlay: StoryObj<{ loadingText: string }> = {
  name: 'Loading overlay',
  args: { loadingText: '' },
  parameters: describe(
    'The grid starts with loading: true and no rows; rows arrive after 1.5 s. "Reload" shows the overlay with its own text while new rows are fetched. The header stays usable.',
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({ columns, rowData: [], getRowId: (r) => r.id, loading: true });
      let alive = true;
      s.onCleanup(() => (alive = false));
      const load = async (text: string | true) => {
        grid.setLoading(text);
        await delay(1500);
        if (!alive) return;
        grid.setRowData(makeOrders(200));
        grid.setLoading(false);
      };
      void load(true);
      s.button(bar, 'Reload', () => void load(args.loadingText || 'Refreshing prices…'));
    }),
};

export const CellFlash: StoryObj<{ flashDuration: number; live: boolean }> = {
  name: 'Cell flash and live prices',
  args: { flashDuration: 1000, live: true },
  argTypes: { flashDuration: { control: { type: 'range', min: 200, max: 3000, step: 100 } } },
  parameters: describe(
    'flashChanges: true lights cells up when their value changes: green when a number went up, red when it went down. Prices of the first rows change every 700 ms while "live" is on; flashCells flashes on demand.',
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns,
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
        editable: true,
        flashChanges: true,
        flashDuration: args.flashDuration,
      });
      const rnd = seeded(3);
      if (args.live)
        s.every(700, () => {
          const update = Array.from({ length: 6 }, () => {
            const id = 1 + Math.floor(rnd() * 20);
            const price = Number(grid.getValue(id, 'price')) || 100;
            return { id, price: Math.round(price * (0.95 + rnd() * 0.1) * 100) / 100 };
          });
          grid.applyTransaction({ update });
        });
      s.button(bar, 'Flash Qty of rows 1–3', () =>
        grid.flashCells({ rows: [1, 2, 3], columns: ['qty'] }),
      );
    }),
};

export const RowDrag: StoryObj = {
  name: 'Row drag (tree)',
  parameters: describe(
    'Drag a row by its handle: a line shows where it goes; drop on the middle of a row to move it inside. Ctrl+Z undoes a move. moveRows does the same from code.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: [
          { field: 'name', header: 'Team', width: 240, tree: true, rowDrag: true },
          { field: 'budget', header: 'Budget', type: 'number', width: 140, aggregate: 'sum' },
        ],
        rowData: makeTree(),
        getRowId: (r) => r.id,
        treeData: { defaultExpanded: true },
      });
      s.button(bar, 'Move Finance into Sales', () => grid.moveRows([9], 6, 'inside'));
      s.button(bar, 'Undo', () => grid.undo());
      grid.on('rowsMoved', (e) =>
        s.log(`rowsMoved ${e.nodes.map((n) => n.id).join(',')} ${e.position} ${e.target.id}`),
      );
    }),
};

export const DragBetweenGrids: StoryObj<{ copy: boolean }> = {
  name: 'Drag rows between grids',
  args: { copy: false },
  parameters: describe(
    'Drag orders by their handle from Backlog to Plan and back. They move (struck through on the source until saved), or are copied with copy: true.',
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const cols = s.columns();
      const drag: ColumnDef<Row>[] = [
        { field: 'code', header: 'Order', width: 140, rowDrag: true, editable: false },
        { field: 'customer', header: 'Customer', width: 150 },
        { field: 'qty', header: 'Qty', type: 'number', width: 70, aggregate: 'sum' },
      ];
      const backlog = s.grid<Row>(
        { columns: drag, rowData: makeOrders(30), getRowId: (r) => r.id, statusColumn: true },
        { parent: cols, height: 380 },
      );
      const plan = s.grid<Row>(
        { columns: drag, rowData: [], getRowId: (r) => r.id, statusColumn: true },
        { parent: cols, height: 380 },
      );
      s.onCleanup(backlog.addRowDropTarget(plan, { copy: args.copy }));
      s.onCleanup(plan.addRowDropTarget(backlog, { copy: args.copy }));
      plan.on('rowsAdded', (e) =>
        s.log(`plan: added ${e.nodes.map((n) => n.data.code).join(', ')}`),
      );
      backlog.on('rowsAdded', (e) =>
        s.log(`backlog: added ${e.nodes.map((n) => n.data.code).join(', ')}`),
      );
    }),
};

export const Import: StoryObj<{ mode: 'append' | 'replace' | 'update' }> = {
  name: 'Import CSV / Excel',
  args: { mode: 'update' },
  argTypes: { mode: { control: 'inline-radio', options: ['append', 'replace', 'update'] } },
  parameters: describe(
    '"Import file…" opens a CSV, TSV or .xlsx file; headers are matched to columns and values converted to the column types. "Import sample" calls importRows with a small table. In update mode rows with the same Order code are changed, others added; imported rows are tracked changes.',
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns,
        rowData: makeOrders(10),
        getRowId: (r) => r.id,
        editable: true,
        statusColumn: true,
      });
      const opts = { mode: args.mode, key: 'code' } as const;
      s.button(bar, 'Import file…', async () => {
        const result = await grid.openImportDialog(opts);
        s.log(result ? `imported ${JSON.stringify(result)}` : 'no file');
      });
      s.button(bar, 'Import sample', () => {
        const result = grid.importRows(
          [
            ['Order', 'Customer', 'Qty', 'Status'],
            ['SO-000001', 'Changed by import', '99', 'Paid'],
            ['SO-900001', 'New from import', '5', 'New'],
          ],
          opts,
        );
        s.log(
          `importRows → added ${result.added}, updated ${result.updated}, skipped ${result.skipped}`,
        );
      });
      s.button(bar, 'Discard', () => grid.revertChanges());
    }),
};

export const SavedState: StoryObj = {
  name: 'Saving the state',
  parameters: describe(
    'Sort, filter, resize, hide or group, then "Save layout" keeps getState() and "Restore" applies it with setState. persistState: "storybook-orders" also keeps it in localStorage across reloads.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns,
        rowData: makeOrders(300),
        getRowId: (r) => r.id,
        filterRow: true,
        groupPanel: true,
        persistState: 'storybook-orders',
      });
      let saved = grid.getState();
      s.button(bar, 'Save layout', () => {
        saved = grid.getState();
        s.log(`saved ${JSON.stringify(saved).slice(0, 200)}…`);
      });
      s.button(bar, 'Restore', () => grid.setState(saved));
      s.button(bar, 'Forget stored layout', () => localStorage.removeItem('storybook-orders'));
    }),
};
