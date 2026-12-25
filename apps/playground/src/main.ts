import {
  createGrid,
  exportWorkbook,
  registerModules,
  type ColumnDef,
  type Grid,
  type GridOptions,
  type GridPlugin,
  type PresenceUser,
} from 'gridnova';
import { chartsModule } from 'gridnova-charts';
import 'gridnova/style.css';
import 'gridnova-charts/style.css';
import './style.css';
import { customColumns, iconSets, makeRows } from './custom';
import { widgetsDemo } from './widgets';
import { fakeServer } from './server';
import { mountEventPanel } from './events';

registerModules(chartsModule);

type Row = Record<string, any>;

// ------------------------------------------------------------------ sample data

const pick = <T>(list: T[], i: number) => list[i % list.length];
const regions = ['North', 'South', 'East', 'West'];
const products = ['Laptop', 'Phone', 'Tablet', 'Monitor', 'Keyboard', 'Mouse', 'Headset'];
const owners = ['An', 'Bình', 'Chi', 'Dũng', 'Giang', 'Hà', 'Khoa', 'Linh', 'Minh', 'Nam'];
const statuses = [
  { value: 'new', label: 'New' },
  { value: 'paid', label: 'Paid' },
  { value: 'shipped', label: 'Shipped' },
  { value: 'cancelled', label: 'Cancelled' },
];

function makeOrders(n: number): Row[] {
  const rows: Row[] = [];
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 1; i <= n; i++) {
    const d = new Date(2026, Math.floor(rnd() * 12), 1 + Math.floor(rnd() * 28));
    rows.push({
      id: i,
      code: `SO-${String(i).padStart(6, '0')}`,
      customer: `${pick(owners, Math.floor(rnd() * 97))} ${pick(['Co.', 'Ltd', 'JSC', 'Group'], i)}`,
      region: pick(regions, Math.floor(rnd() * 4)),
      product: pick(products, Math.floor(rnd() * 7)),
      qty: 1 + Math.floor(rnd() * 20),
      price: Math.round(rnd() * 2000 * 100) / 100,
      date: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`,
      status: pick(statuses, Math.floor(rnd() * 4)).value,
      vip: rnd() > 0.8,
      note: '',
    });
  }
  return rows;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Twelve monthly sales figures for a sparkline, the same every time for one id. */
function monthlyTrend(id: number): number[] {
  let v = 20 + (id % 30);
  return MONTHS.map((_, m) => {
    v = Math.max(0, v + (((id * 31 + m * 17) % 21) - 9));
    return v;
  });
}

/** Lines of an order, for the master–detail demo. */
function orderLines(order: Row): Row[] {
  const count = 1 + (order.id % 4);
  return Array.from({ length: count }, (_, i) => ({
    id: i + 1,
    sku: `${pick(products, order.id + i)
      .toUpperCase()
      .slice(0, 3)}-${100 + ((order.id * 7 + i * 13) % 900)}`,
    product: pick(products, order.id + i),
    qty: 1 + ((order.id + i * 3) % 6),
    price: Math.round(((order.id * 37 + i * 101) % 1500) + 49),
  }));
}

const NOTES = [
  'Call before delivery.',
  'Deliver to the back entrance; the front door is closed on weekends. Ask for the warehouse manager and get a signature on the second copy of the invoice.',
  '',
  'Fragile: monitors packed separately.',
  'Customer asked for an itemised invoice in both English and Vietnamese, sent by email to the accounts team before the goods leave the warehouse.',
];

// ------------------------------------------------------------------ columns

const money: Intl.NumberFormatOptions = { minimumFractionDigits: 2, maximumFractionDigits: 2 };

const orderColumns: ColumnDef<Row>[] = [
  { field: 'code', header: 'Order', width: 120, pinned: 'left', editable: false, form: false },
  {
    header: 'Customer',
    children: [
      {
        field: 'customer',
        header: 'Name',
        width: 170,
        required: true,
        // a pretend server that takes a moment and knows one blocked name
        asyncValidator: (value, _row, { signal }) =>
          new Promise((resolve, reject) => {
            const timer = setTimeout(
              () =>
                resolve(
                  /^blocked$/i.test(String(value))
                    ? `${String(value)} is on the blocked list`
                    : true,
                ),
              600,
            );
            signal.addEventListener('abort', () => {
              clearTimeout(timer);
              reject(signal.reason);
            });
          }),
        form: { span: 2 },
        // the full name when the column is too narrow for it
        tooltip: 'overflow',
      },
      {
        field: 'region',
        header: 'Region',
        width: 100,
        type: 'select',
        options: regions,
        required: true,
      },
    ],
  },
  {
    header: 'Line',
    children: [
      {
        field: 'product',
        header: 'Product',
        width: 120,
        type: 'select',
        options: products,
        required: true,
      },
      {
        field: 'qty',
        header: 'Qty',
        width: 80,
        type: 'number',
        aggregate: 'sum',
        renderer: 'bar',
        required: true,
        rules: [
          { type: 'min', value: 1 },
          { type: 'max', value: 100 },
        ],
      },
      { field: 'price', header: 'Price', width: 110, preset: 'money', aggregate: 'avg' },
      {
        colId: 'amount',
        header: 'Amount',
        width: 130,
        preset: 'money',
        aggregate: 'sum',
        formula: 'ROUND(qty * price, 2)',
        headerTooltip: 'Formula: ROUND(qty * price, 2)',
        tooltip: (p) => `${p.row.qty} × ${p.row.price}`,
      },
    ],
  },
  { field: 'date', header: 'Date', width: 120, type: 'date' },
  {
    colId: 'trend',
    header: 'Trend (12 mo)',
    width: 130,
    // made up from the id, so 200 000 rows need no extra memory
    valueGetter: (r) => monthlyTrend(r.id),
    renderer: 'sparkline',
    sparkline: { type: 'area', labels: MONTHS },
    sortable: false,
    filter: false,
  },
  {
    field: 'status',
    header: 'Status',
    width: 120,
    type: 'select',
    options: statuses,
    cellClass: (p) => (p.value === 'cancelled' ? 'neg' : undefined),
  },
  { field: 'vip', header: 'VIP', width: 64, type: 'boolean' },
  {
    field: 'note',
    header: 'Note',
    flex: 1,
    minWidth: 160,
    form: { span: 2, placeholder: 'Optional' },
  },
];

const treeRows: Row[] = [
  {
    id: 1,
    name: 'Company',
    budget: null,
    children: [
      {
        id: 2,
        name: 'Engineering',
        budget: null,
        children: [
          { id: 3, name: 'Platform', budget: 420000 },
          { id: 4, name: 'Web', budget: 310000 },
          { id: 5, name: 'Mobile', budget: 280000 },
        ],
      },
      {
        id: 6,
        name: 'Sales',
        budget: null,
        children: [
          { id: 7, name: 'APAC', budget: 190000 },
          { id: 8, name: 'EMEA', budget: 220000 },
        ],
      },
      { id: 9, name: 'Finance', budget: 120000 },
    ],
  },
];

// ------------------------------------------------------------------ an example plugin

/** Presets, a renderer and a hook: everything a plugin can add. */
const ordersKit: GridPlugin<Row> = {
  name: 'orders-kit',
  init(grid) {
    grid.registerPreset('money', { type: 'number', numberFormat: money, width: 120 });
    grid.addHook('cell', (cell, p) => {
      if (p.column.colId === 'amount' && Number(p.value) > 20000) cell.classList.add('is-big');
    });
    // a cell menu in the grid's style, built from the same openMenu the header menu uses
    const off = grid.on('cellContextMenu', (e) => {
      e.event.preventDefault();
      grid.openMenu(
        [
          // copySelection copies the whole selected range (right click inside it keeps it)
          { label: 'Copy', hint: 'Ctrl+C', action: () => void grid.copySelection() },
          { label: 'Cut', hint: 'Ctrl+X', action: () => void grid.copySelection(true) },
          { label: 'Paste', hint: 'Ctrl+V', action: () => void grid.pasteFromClipboard() },
          'separator',
          { label: 'Edit row…', action: () => grid.openRowForm(e.node.id) },
          // this menu replaces the built-in one, so it offers the note itself
          {
            label: 'Note…',
            hint: 'Shift+F2',
            action: () => grid.openNoteEditor(e.node.id, e.column.colId),
          },
          'separator',
          {
            label: 'Delete row',
            className: 'pg-danger',
            action: () => grid.confirmDeleteRows([e.node.id]),
          },
        ],
        { x: e.event.clientX, y: e.event.clientY },
      );
      log(`context menu on ${e.column.colId} = ${JSON.stringify(e.value)}`);
    });
    return off;
  },
};

// ------------------------------------------------------------------ group header menu

/**
 * Right-click a group header ("Customer", "Line"): the built-in items (pin, autosize, hide,
 * columns) plus a few of our own, built from the group and its columns.
 */
const headerGroupMenu: GridOptions<Row>['headerGroupMenu'] = ({ group, columns, items }) => {
  const ids = columns.map((c) => c.colId);
  const [first, ...rest] = columns;
  const collapsed = rest.length > 0 && rest.every((c) => c.hidden);
  return [
    { id: 'info', label: `${group.header} · ${columns.length} columns`, disabled: true },
    'separator',
    {
      id: 'collapse',
      label: collapsed ? 'Expand group' : 'Collapse to first column',
      hint: collapsed ? `+${rest.length}` : `−${rest.length}`,
      disabled: !rest.length,
      action: () => {
        for (const c of rest) grid.setColumnVisible(c.colId, collapsed);
        if (!collapsed && first.hidden) grid.setColumnVisible(first.colId, true);
        log(`${collapsed ? 'expanded' : 'collapsed'} ${group.header}`);
      },
    },
    {
      id: 'exportGroup',
      label: 'Export group to CSV',
      action: () => grid.exportCsv({ columns: ids, fileName: `${group.header}.csv` }),
    },
    {
      id: 'copyHeaders',
      label: 'Copy column names',
      action: () => navigator.clipboard?.writeText(columns.map((c) => c.header).join('\t')),
    },
    'separator',
    ...items,
  ];
};

// ------------------------------------------------------------------ fake API

let serverId = 1_000_000;
async function fakeApi(rows: Row[]): Promise<{ updates: Array<{ rowId: string; values: Row }> }> {
  await new Promise((r) => setTimeout(r, 700));
  if (rows.some((r) => String(r.customer ?? '').toLowerCase() === 'error'))
    throw new Error('Server said no');
  // the server assigns real ids to new rows
  return {
    updates: rows
      .filter((r) => r._status === 'I')
      .map((r) => ({ rowId: String(r.id), values: { id: ++serverId, code: `SO-${serverId}` } })),
  };
}

// ------------------------------------------------------------------ demos

/** Adds `filterValues` (the options) to select columns, for a data source's filter popup. */
function withFilterValues(cols: ColumnDef<Row>[]): ColumnDef<Row>[] {
  return cols.map((c) =>
    c.children
      ? { ...c, children: withFilterValues(c.children) }
      : c.type === 'select' && Array.isArray(c.options)
        ? { ...c, filterValues: c.options.map((o) => (typeof o === 'object' ? o.value : o)) }
        : c,
  );
}

const demos: Record<string, () => GridOptions<Row>> = {
  // two people on the same rows: edits and positions travel over a BroadcastChannel
  collab: () => ({
    columns: orderColumns,
    rowData: makeOrders(200),
    getRowId: (r) => r.id,
    editable: true,
  }),
  events: () => ({
    columns: orderColumns,
    rowData: makeOrders(500),
    getRowId: (r) => r.id,
    editable: true,
    rowNumbers: true,
    statusColumn: true,
    checkboxColumn: true,
    filterRow: true,
    headerGroupMenu,
    onSave: (payload) => fakeApi(payload.rows),
  }),
  // Enter or the Edit button opens the whole row; Enter saves it as one undo step, Esc cancels
  rowedit: () => ({
    columns: orderColumns,
    rowData: makeOrders(1_000),
    getRowId: (r) => r.id,
    editable: true,
    editType: 'row',
    rowEditActions: true,
    statusColumn: true,
    rowValidator: (r) =>
      r.status === 'shipped' && !r.date ? { date: 'Shipped orders need a date' } : undefined,
    onSave: (payload) => fakeApi(payload.rows),
  }),
  // select badges, color fills, sliders, stars, switches, tags, data bars, sparklines
  widgets: widgetsDemo,
  custom: () => ({
    columns: customColumns,
    rowData: makeRows(),
    getRowId: (r) => r.id,
    rowNumbers: true,
    checkboxColumn: true,
    rowHeight: 40,
  }),
  orders: () => ({
    columns: orderColumns,
    rowData: makeOrders(100_000),
    getRowId: (r) => r.id,
    editable: true,
    rowNumbers: true,
    statusColumn: true,
    checkboxColumn: true,
    filterRow: true,
    locale: 'en-US',
    plugins: [ordersKit],
    headerGroupMenu,
    rowValidator: (r) =>
      r.status === 'shipped' && !r.date ? { date: 'Shipped orders need a date' } : undefined,
    onSave: (payload) => fakeApi(payload.rows),
  }),
  server: () => ({
    // select columns list their options in the filter popup: the grid does not hold every row
    columns: withFilterValues(orderColumns),
    // group by a column from its header menu: the server answers with one row per group
    getChildCount: (r) => r.__count,
    dataSource: fakeServer(
      makeOrders(200_000).map((r) => ({ ...r, amount: Math.round(r.qty * r.price * 100) / 100 })),
      {
        latency: 250,
        onRequest: (p, ms) =>
          log(
            `GET rows ${p.startRow}–${p.endRow}${p.sort.length ? ` sort ${p.sort.map((s) => `${s.colId} ${s.dir}`).join(', ')}` : ''}${Object.keys(p.filter).length ? ` filter ${Object.keys(p.filter).join(', ')}` : ''} · ${ms} ms`,
          ),
      },
    ),
    getRowId: (r) => r.id,
    editable: true,
    rowNumbers: true,
    statusColumn: true,
    checkboxColumn: true,
    filterRow: true,
    locale: 'en-US',
    plugins: [ordersKit],
    headerGroupMenu,
    onSave: (payload) => fakeApi(payload.rows),
  }),
  group: () => ({
    columns: orderColumns.map((c) => ({ ...c, pinned: undefined })),
    rowData: makeOrders(5_000),
    getRowId: (r) => r.id,
    groupBy: ['region', 'product'],
    groupDefaultExpanded: 1,
    // filters on aggregated columns keep or hide whole groups by their sum / average
    groupAggFiltering: true,
    editable: true,
    filterRow: true,
    plugins: [ordersKit],
    headerGroupMenu,
    onSave: (payload) => fakeApi(payload.rows),
  }),
  // pivot mode: change the rows, columns and values in the Pivot tab at the right
  pivot: () => ({
    columns: orderColumns.map((c) => ({ ...c, pinned: undefined })),
    rowData: makeOrders(20_000),
    getRowId: (r) => r.id,
    editable: true,
    pivot: {
      rows: ['region', 'customer'],
      columns: ['product'],
      values: ['amount'],
    },
    groupDefaultExpanded: 0,
  }),
  detail: () => ({
    columns: [
      // drag a row by its handle to reorder; the toggle opens the order's lines
      { field: 'code', header: 'Order', width: 150, rowDrag: true, editable: false },
      { field: 'customer', header: 'Customer', width: 160 },
      // type to filter the list
      {
        field: 'region',
        header: 'Region',
        width: 110,
        type: 'select',
        options: regions,
        editor: 'combo',
      },
      // long notes wrap and the row grows to fit them; Alt+Enter for a new line
      { field: 'note', header: 'Note', width: 320, autoHeight: true, editor: 'textarea' },
      { field: 'date', header: 'Date', width: 120, type: 'date' },
    ],
    rowData: makeOrders(300).map((r, i) => ({ ...r, note: NOTES[i % NOTES.length] })),
    // stays under the header while the rows scroll
    pinnedTopRowData: [
      { code: 'PINNED', customer: '300 orders', region: '', note: 'Pinned rows stay in view.' },
    ],
    getRowId: (r) => r.id,
    editable: true,
    statusColumn: true,
    detailHeight: 'auto',
    detailRenderer: ({ data }) => ({
      mount: (el) => {
        const lines = orderLines(data);
        const title = document.createElement('div');
        title.className = 'pg-detail-title';
        title.textContent = `${data.code} · ${lines.length} line(s)`;
        const box = document.createElement('div');
        box.style.height = `${36 + lines.length * 34 + 36}px`;
        el.append(title, box);
        const sub = createGrid<Row>(box, {
          columns: [
            { field: 'sku', header: 'SKU', width: 110 },
            { field: 'product', header: 'Product', width: 140 },
            { field: 'qty', header: 'Qty', width: 80, type: 'number', aggregate: 'sum' },
            { field: 'price', header: 'Price', width: 110, type: 'number', numberFormat: money },
            // type a formula such as =qty*price*0.9 into a Discount cell
            { field: 'discount', header: 'Discount', width: 110, type: 'number', formulas: true },
            {
              colId: 'total',
              header: 'Total',
              width: 120,
              type: 'number',
              numberFormat: money,
              formula: 'qty * price - discount',
            },
          ],
          rowData: lines,
          getRowId: (r) => r.id,
          editable: true,
          theme: theme(),
        });
        return () => sub.destroy();
      },
    }),
  }),
  // two grids: drag rows from the backlog (left) into the plan (right)
  transfer: () => ({
    columns: [
      { field: 'code', header: 'Order', width: 150, rowDrag: true, editable: false },
      { field: 'customer', header: 'Customer', width: 160 },
      { field: 'product', header: 'Product', width: 120 },
      { field: 'qty', header: 'Qty', width: 80, type: 'number' },
    ],
    rowData: makeOrders(40),
    getRowId: (r) => r.id,
    rowSelection: 'multiple',
    statusColumn: true,
  }),
  tree: () => ({
    columns: [
      // drag rows by the handle: above / below a row, or onto it to make it the parent
      { field: 'name', header: 'Unit', width: 280, tree: true, required: true, rowDrag: true },
      { field: 'budget', header: 'Budget', width: 160, type: 'number', aggregate: 'sum' },
    ],
    rowData: structuredClone(treeRows),
    getRowId: (r) => r.id,
    // parent rows add up the budgets below them (and cannot be edited there)
    treeData: { defaultExpanded: true, aggregateParents: true },
    editable: true,
    statusColumn: true,
    onSave: (payload) => fakeApi(payload.rows),
  }),
};

// ------------------------------------------------------------------ wiring

const host = document.getElementById('grid')!;
const logEl = document.getElementById('log')!;
const dirtyEl = document.getElementById('dirty')!;
function log(msg: string) {
  logEl.textContent = `${new Date().toLocaleTimeString()}  ${msg}\n${logEl.textContent}`.slice(
    0,
    5000,
  );
}

let grid: Grid<Row>;
let tempId = 0;
const theme = () =>
  [
    (document.getElementById('dark') as HTMLInputElement).checked && 'gn-theme-dark',
    (document.getElementById('striped') as HTMLInputElement).checked && 'gn-theme-striped',
  ]
    .filter(Boolean)
    .join(' ') || undefined;

// getChanges() walks every row: run it at most once per frame, not once per event
let dirtyFrame = 0;
function updateDirty() {
  if (dirtyFrame) return;
  dirtyFrame = requestAnimationFrame(() => {
    dirtyFrame = 0;
    countDirty();
  });
}

function countDirty() {
  const c = grid.getChanges();
  const n = c.added.length + c.changed.length + c.deleted.length;
  dirtyEl.hidden = !n;
  dirtyEl.textContent = `${n} unsaved`;
}

const iconSelect = document.getElementById('icons') as HTMLSelectElement;
for (const name of Object.keys(iconSets)) iconSelect.add(new Option(name, name));
const icons = () => iconSets[iconSelect.value];
iconSelect.addEventListener('change', () => grid.setOptions({ icons: icons() }));

// buttons inside cells (the "Actions" column of the custom demo)
host.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLElement>('.pg-link');
  if (btn) log(`open row ${btn.dataset.row}`);
});

let removePanel: (() => void) | null = null;

let current = 'orders';
const stateKey = (name: string) => `gridnova-playground-${name}`;

// "Live prices": random price moves on the rows in view; cells flash green or red
let liveTimer: ReturnType<typeof setInterval> | null = null;
function toggleLive(force?: boolean) {
  const on = force ?? !liveTimer;
  if (liveTimer) clearInterval(liveTimer);
  liveTimer = null;
  document.querySelector('[data-act="live"]')!.classList.toggle('on', on);
  if (!on) return;
  liveTimer = setInterval(() => {
    const rows = grid.getDisplayedRows().slice(0, 60);
    for (let i = 0; i < 6 && rows.length; i++) {
      const r = rows[Math.floor(Math.random() * rows.length)];
      if (typeof r.price !== 'number') continue;
      const next = Math.max(1, Math.round(r.price * (0.9 + Math.random() * 0.2) * 100) / 100);
      grid.setValue(r.id, 'price', next);
    }
  }, 500);
}

function load(name: string) {
  current = name;
  toggleLive(false);
  removePanel?.();
  removePanel = null;
  grid?.destroy();
  const t0 = performance.now();
  grid = createGrid<Row>(host, {
    ...demos[name](),
    theme: theme(),
    icons: icons(),
    pagination: (document.getElementById('paged') as HTMLInputElement).checked,
    pageSize: 50,
    rtl: (document.getElementById('rtl') as HTMLInputElement).checked,
    // row count, and count / sum / average of a selected range
    statusBar: { aggregates: ['count', 'sum', 'avg', 'min', 'max'] },
    // Filter builder… in the header menu and the side panel's filters panel
    filterBuilder: true,
    // Columns / Filters / Pivot tabs at the right edge (on the server demo the server pivots)
    sidePanel: {
      panels: ['columns', 'filters', 'pivot'],
      open: name === 'pivot' ? 'pivot' : undefined,
    },
    ariaLabel: name,
    // drag a header to the bar above it to group rows (not for tree data)
    groupPanel: name !== 'tree',
    // edited cells light up: green up, red down (try "Live prices")
    flashChanges: true,
    // column layout, sort, filters, grouping and open groups survive a page reload
    persistState: stateKey(name),
    // right-click a cell: notes and formats; Ctrl+B / I / U on the range
    notes: true,
    userFormatting: true,
  });
  (document.getElementById('quick') as HTMLInputElement).value = grid.getState().quickFilter ?? '';
  log(
    `${name}: ${grid.getDisplayedRowCount().toLocaleString()} rows in ${Math.round(performance.now() - t0)} ms`,
  );
  grid.on('cellValueChanged', (e) =>
    log(`${e.colId}: ${JSON.stringify(e.oldValue)} → ${JSON.stringify(e.newValue)} (${e.source})`),
  );
  grid.on('validationError', (e) => log(`invalid ${e.colId}: ${e.message}`));
  grid.on('noteChanged', (e) => log(`note ${e.rowId}/${e.colId}: ${JSON.stringify(e.text)}`));
  grid.on('cellFormatChanged', (e) => log(`formatted ${e.changes.length} cell(s) (${e.source})`));
  grid.on('rowsMoved', (e) => log(`moved ${e.nodes.length} row(s) ${e.position} ${e.target.id}`));
  grid.on('rowDetailToggled', (e) => log(`detail ${e.open ? 'opened' : 'closed'}: ${e.node.id}`));
  grid.on('saveEnd', ({ result }) =>
    log(
      result.ok
        ? `saved ${result.saved} row(s)`
        : `not saved (${result.reason}) ${result.error ?? ''}${
            result.errors.length
              ? JSON.stringify(
                  result.errors.map((e) => ({ row: e.rowId, col: e.colId, error: e.message })),
                )
              : ''
          }`,
    ),
  );
  for (const ev of [
    'cellValueChanged',
    'rowsAdded',
    'rowsDeleted',
    'rowsMoved',
    'historyChanged',
    'saveEnd',
  ] as const) {
    grid.on(ev, updateDirty);
  }
  updateDirty();
  if (!['custom', 'tree', 'detail', 'transfer'].includes(name))
    log('tip: right-click a group header (Customer, Line) for its menu');
  if (name === 'events') removePanel = mountEventPanel(grid, host.parentElement!);
  if (name === 'transfer') removePanel = mountPlanGrid(grid, host.parentElement!);
  if (name === 'collab') removePanel = mountCollab(grid, host.parentElement!);
  host.parentElement!.classList.toggle(
    'with-panel',
    name === 'events' || name === 'transfer' || name === 'collab',
  );
}

/**
 * The collaboration demo: a second grid for "Bob" next to "Ann"'s. Each side sends its edits
 * and its position on its own BroadcastChannel, so it works across tabs too.
 */
function mountCollab(ann: Grid<Row>, parent: HTMLElement): () => void {
  const box = document.createElement('div');
  box.className = 'pg-second';
  parent.appendChild(box);
  const bob = createGrid<Row>(box, {
    columns: orderColumns,
    rowData: makeOrders(200),
    getRowId: (r) => r.id,
    editable: true,
    theme: theme(),
  });
  const offs = [
    connect(ann, { id: 'ann', name: 'Ann', color: '#2563eb' }),
    connect(bob, { id: 'bob', name: 'Bob', color: '#db2777' }),
  ];
  log('collab: edit in either grid; the other one follows and shows where you are');
  return () => {
    offs.forEach((off) => off());
    bob.destroy();
    box.remove();
  };
}

/** Sends a grid's edits and position, and applies what the others send. */
function connect(g: Grid<Row>, me: { id: string; name: string; color: string }): () => void {
  const channel = new BroadcastChannel('gridnova-collab');
  const others = new Map<string, PresenceUser>();
  const sendPosition = (editing = false) => {
    const f = g.getFocusedCell();
    channel.postMessage({
      type: 'presence',
      user: { ...me, rowId: f?.rowId, colId: f?.colId, editing },
    });
  };
  channel.onmessage = ({ data }) => {
    if (data.type === 'cells') g.applyRemoteChanges(data.changes, { flash: true });
    if (data.type === 'presence') {
      others.set(data.user.id, data.user);
      g.setPresence([...others.values()]);
    }
    if (data.type === 'left') {
      others.delete(data.id);
      g.setPresence([...others.values()]);
    }
  };
  const offs = [
    // remote values arrive through applyRemoteChanges, which fires no cellValuesChanged: no echo
    g.on('cellValuesChanged', ({ changes }) =>
      channel.postMessage({
        type: 'cells',
        changes: changes.map((c) => ({ rowId: c.node.id, colId: c.colId, value: c.newValue })),
      }),
    ),
    g.on('focusChanged', () => sendPosition()),
    g.on('editStart', () => sendPosition(true)),
    g.on('editStop', () => sendPosition()),
  ];
  return () => {
    offs.forEach((off) => off());
    channel.postMessage({ type: 'left', id: me.id });
    channel.close();
  };
}

/** The transfer demo's second grid, while it is shown. */
let planGrid: Grid<Row> | null = null;

/** The second grid of the transfer demo: rows dragged from the first one land here. */
function mountPlanGrid(source: Grid<Row>, parent: HTMLElement): () => void {
  const box = document.createElement('div');
  box.className = 'pg-second';
  parent.appendChild(box);
  const plan = createGrid<Row>(box, {
    columns: [
      { field: 'code', header: 'Planned', width: 150, rowDrag: true, editable: false },
      { field: 'customer', header: 'Customer', width: 160 },
      { field: 'qty', header: 'Qty', width: 80, type: 'number', aggregate: 'sum' },
    ],
    rowData: [],
    getRowId: (r) => r.id,
    theme: theme(),
    statusColumn: true,
  });
  planGrid = plan;
  const offs = [
    source.addRowDropTarget(plan),
    // and back again
    plan.addRowDropTarget(source),
  ];
  plan.on('rowsAdded', (e) => log(`planned ${e.nodes.map((n) => n.data.code).join(', ')}`));
  return () => {
    offs.forEach((off) => off());
    planGrid = null;
    plan.destroy();
    box.remove();
  };
}

document
  .getElementById('demo')!
  .addEventListener('change', (e) => load((e.target as HTMLSelectElement).value));
// filter once typing pauses, not on every key
let quickTimer = 0;
document.getElementById('quick')!.addEventListener('input', (e) => {
  const value = (e.target as HTMLInputElement).value;
  clearTimeout(quickTimer);
  quickTimer = window.setTimeout(() => grid.setQuickFilter(value), 120);
});
for (const id of ['dark', 'striped']) {
  document.getElementById(id)!.addEventListener('change', () => {
    document.documentElement.classList.toggle(
      'dark',
      (document.getElementById('dark') as HTMLInputElement).checked,
    );
    grid.setOptions({ theme: theme() });
  });
}

document
  .getElementById('paged')!
  .addEventListener('change', (e) =>
    grid.setOptions({ pagination: (e.target as HTMLInputElement).checked }),
  );

// right to left is set when the grid is created: build it again
document.getElementById('rtl')!.addEventListener('change', () => load(current));

document.querySelector('.toolbar')!.addEventListener('click', async (e) => {
  const act = (e.target as HTMLElement).closest<HTMLElement>('[data-act]')?.dataset.act;
  switch (act) {
    case 'add': {
      const row = await grid.openRowForm(null, {
        initial: {
          id: `tmp-${++tempId}`,
          code: '(new)',
          qty: 1,
          price: 0,
          region: 'North',
          status: 'new',
          vip: false,
        },
      });
      if (row) log(`added ${JSON.stringify(row)}`);
      break;
    }
    case 'edit': {
      const f = grid.getFocusedCell();
      if (!f) return log('focus a row first');
      await grid.openRowForm(f.rowId);
      break;
    }
    case 'delete':
      await grid.confirmDeleteRows();
      break;
    case 'undo':
      grid.undo();
      break;
    case 'redo':
      grid.redo();
      break;
    case 'save':
      await grid.save();
      break;
    case 'revert':
      grid.revertChanges();
      break;
    case 'csv':
      grid.exportCsv({ fileName: 'gridnova' });
      break;
    case 'xlsx':
      // the transfer demo writes both grids, as two sheets of one file
      if (planGrid)
        exportWorkbook(
          [
            { grid, sheetName: 'Orders' },
            { grid: planGrid, sheetName: 'Plan' },
          ],
          { fileName: 'gridnova' },
        );
      else grid.exportExcel({ fileName: 'gridnova', sheetName: 'Data' });
      break;
    case 'find':
      grid.openFind();
      return;
    case 'filterBuilder':
      grid.openFilterBuilder();
      return;
    case 'import': {
      const result = await grid.openImportDialog();
      if (result) log(`imported: ${JSON.stringify(result)}`);
      break;
    }
    case 'pdf':
      // no `fonts`: Helvetica, so letters outside Latin-1 print as '?'
      grid.exportPdf({ fileName: 'gridnova', title: `gridnova · ${current}` });
      break;
    case 'print':
      await grid.print({ title: `gridnova · ${current}` });
      break;
    case 'chart':
      if (!grid.openChart()) log('select some cells to chart first');
      break;
    case 'live':
      toggleLive();
      break;
    case 'reset':
      localStorage.removeItem(stateKey(current));
      load(current);
      log('layout reset');
      break;
  }
  updateDirty();
  grid.focus();
});

load('orders');
(window as any).grid = () => grid;
