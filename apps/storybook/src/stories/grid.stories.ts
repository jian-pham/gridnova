import type { Meta, StoryObj } from '@storybook/html-vite';
import {
  createGrid,
  type ColumnDef,
  type Density,
  type GridOptions,
  type MenuItem,
} from 'gridnova';
import {
  makeOrders,
  money,
  MONTHS,
  mount,
  orderColumns,
  orderLines,
  params,
  PRODUCTS,
  REGIONS,
  seeded,
  STATUSES,
  type Row,
  type Scope,
} from '../support';

const meta: Meta = { title: 'Grid' };
export default meta;

/** An argType in a Controls section. */
const cat = (category: string, extra: Record<string, unknown> = {}) => ({
  table: { category },
  ...extra,
});

// ------------------------------------------------------------------ playground

interface PlaygroundArgs {
  rowCount: number;
  rowSelection: 'none' | 'single' | 'multiple';
  checkboxColumn: boolean;
  rowNumbers: boolean;
  rowHeight: number;
  density: Density;
  pinnedRows: boolean;
  animateRows: boolean;
  pagination: boolean;
  pageSize: number;
  pinnedColumns: boolean;
  columnGroups: 'off' | 'groups' | 'collapsible';
  wrapHeaders: boolean;
  tooltips: boolean;
  filterRow: boolean;
  filterMenu: boolean;
  filterBuilder: boolean;
  multiFilter: boolean;
  quickFilter: string;
  toolbar: 'off' | 'built-in' | 'custom';
  statusBar: boolean;
  sidePanel: boolean;
  groupPanel: boolean;
  headerMenu: 'built-in' | 'custom';
  cellMenu: 'built-in' | 'app items' | 'off';
  customKeys: boolean;
  findBar: boolean;
  editable: boolean;
  fillHandle: boolean;
}

/** The order columns as the playground's column controls shape them. */
function playgroundColumns(args: PlaygroundArgs): ColumnDef<Row>[] {
  const wrap = args.wrapHeaders ? { wrapHeaderText: true, autoHeaderHeight: true } : {};
  const long: Record<string, string> = {
    customer: 'Customer name as on the invoice',
    price: 'Unit price before discounts and taxes',
    qty: 'Quantity ordered',
    status: 'Delivery status reported by the carrier',
  };
  const leaf = (c: ColumnDef<Row>): ColumnDef<Row> => {
    const field = 'field' in c ? String(c.field) : '';
    let out: ColumnDef<Row> = { ...c };
    if (args.wrapHeaders && long[field]) out = { ...out, header: long[field], ...wrap };
    if (args.pinnedColumns)
      out = {
        ...out,
        width: 160,
        pinned: field === 'code' ? 'left' : field === 'status' ? 'right' : undefined,
      };
    if (args.tooltips) {
      if (field === 'customer') out = { ...out, tooltip: 'overflow' };
      if (field === 'code') out = { ...out, headerTooltip: 'Order number' };
      if (field === 'price')
        out = { ...out, tooltip: (p) => `${p.row.qty} × ${p.value}`, headerTooltip: 'Unit price' };
    }
    if (args.multiFilter) {
      if (field === 'customer') out = { ...out, filter: 'multi' };
      if (field === 'qty')
        out = { ...out, filter: 'multi', filterParts: ['text', 'number', 'values'] };
    }
    return out;
  };
  const cols = orderColumns.map(leaf);
  if (args.columnGroups === 'off') return cols;
  const by = (f: string) => cols.find((c) => 'field' in c && c.field === f)!;
  const show = (f: string, when: 'open' | 'closed' | undefined): ColumnDef<Row> =>
    args.columnGroups === 'collapsible' && when ? { ...by(f), columnGroupShow: when } : by(f);
  const groupIds = args.columnGroups === 'collapsible';
  return [
    by('code'),
    { header: 'Customer', ...wrap, children: [by('customer'), by('region')] },
    {
      header: args.wrapHeaders
        ? 'Quantities and prices agreed with the customer at the time of the order'
        : 'Line',
      ...wrap,
      groupId: groupIds ? 'line' : undefined,
      openByDefault: true,
      children: [show('product', undefined), show('qty', 'open'), show('price', 'open')],
    },
    {
      header: 'Delivery',
      groupId: groupIds ? 'delivery' : undefined,
      children: [show('date', 'open'), show('status', undefined), show('vip', 'open')],
    },
  ];
}

export const Playground: StoryObj<PlaygroundArgs> = {
  args: {
    rowCount: 10000,
    rowSelection: 'multiple',
    checkboxColumn: false,
    rowNumbers: true,
    rowHeight: 34,
    density: 'standard',
    pinnedRows: false,
    animateRows: true,
    pagination: false,
    pageSize: 50,
    pinnedColumns: false,
    columnGroups: 'off',
    wrapHeaders: false,
    tooltips: true,
    filterRow: true,
    filterMenu: true,
    filterBuilder: true,
    multiFilter: false,
    quickFilter: '',
    toolbar: 'off',
    statusBar: true,
    sidePanel: false,
    groupPanel: false,
    headerMenu: 'built-in',
    cellMenu: 'built-in',
    customKeys: false,
    findBar: true,
    editable: false,
    fillHandle: true,
  },
  argTypes: {
    rowCount: cat('Data', { control: 'select', options: [0, 50, 1000, 10000, 100000] }),
    rowSelection: cat('Selection', {
      control: 'inline-radio',
      options: ['none', 'single', 'multiple'],
    }),
    checkboxColumn: cat('Selection'),
    rowNumbers: cat('Selection'),
    rowHeight: cat('Rows', { control: { type: 'range', min: 24, max: 60, step: 2 } }),
    density: cat('Rows', {
      control: 'inline-radio',
      options: ['compact', 'standard', 'comfortable'],
    }),
    pinnedRows: cat('Rows'),
    animateRows: cat('Rows'),
    pagination: cat('Rows'),
    pageSize: cat('Rows', {
      control: 'select',
      options: [20, 50, 100, 500],
      if: { arg: 'pagination' },
    }),
    pinnedColumns: cat('Columns'),
    columnGroups: cat('Columns', {
      control: 'inline-radio',
      options: ['off', 'groups', 'collapsible'],
    }),
    wrapHeaders: cat('Columns'),
    tooltips: cat('Columns'),
    filterRow: cat('Filtering'),
    filterMenu: cat('Filtering'),
    filterBuilder: cat('Filtering'),
    multiFilter: cat('Filtering'),
    quickFilter: cat('Filtering'),
    toolbar: cat('Panels', { control: 'inline-radio', options: ['off', 'built-in', 'custom'] }),
    statusBar: cat('Panels'),
    sidePanel: cat('Panels'),
    groupPanel: cat('Panels'),
    headerMenu: cat('Menus & keys', { control: 'inline-radio', options: ['built-in', 'custom'] }),
    cellMenu: cat('Menus & keys', {
      control: 'inline-radio',
      options: ['built-in', 'app items', 'off'],
    }),
    customKeys: cat('Menus & keys'),
    findBar: cat('Menus & keys'),
    editable: cat('Editing'),
    fillHandle: cat('Editing', { if: { arg: 'editable' } }),
  },
  parameters: params(
    'One grid with most of the options in Controls, by section. Scroll (only the rows in view are in the page), resize and drag headers, click a header to sort (Shift+click for a second sort), type under a header to filter (>10, 10..20, "<3 | >18", =exact, ^start), or open the funnel popup. Select a range with the mouse or Shift+arrows; the status bar sums it. Right-click headers and cells for menus. The buttons call the API; the log shows the events.',
    [
      { rowCount: 0, pinnedRows: true, pinnedColumns: true, columnGroups: 'collapsible' },
      { columnGroups: 'groups', wrapHeaders: true, multiFilter: true, toolbar: 'built-in' },
      {
        rowCount: 500,
        toolbar: 'custom',
        sidePanel: true,
        groupPanel: true,
        pagination: true,
        quickFilter: 'laptop',
      },
      {
        rowCount: 200,
        editable: true,
        customKeys: true,
        headerMenu: 'custom',
        cellMenu: 'app items',
        checkboxColumn: true,
      },
    ],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const search = document.createElement('input');
      search.type = 'search';
      search.placeholder = 'Quick filter…';
      search.setAttribute('aria-label', 'Quick filter');
      search.value = args.quickFilter;
      bar.appendChild(search);

      const toolbar: GridOptions<Row>['toolbar'] =
        args.toolbar === 'built-in'
          ? [
              'search',
              'spacer',
              'undo',
              'redo',
              'separator',
              'columns',
              'filterBuilder',
              'density',
              'export',
            ]
          : args.toolbar === 'custom'
            ? {
                items: [
                  'search',
                  {
                    id: 'vip',
                    label: 'VIP only',
                    onClick: (api) => {
                      const on = !api.getFilterModel().vip;
                      api.setFilterModel(on ? { vip: { op: 'equals', value: true } } : {});
                      s.log(on ? 'VIP filter on' : 'VIP filter off');
                    },
                  },
                  {
                    id: 'group',
                    label: 'Group by',
                    items: (): MenuItem[] =>
                      ['region', 'product', 'status'].map((colId) => ({
                        id: colId,
                        label: colId,
                        checked: grid.getGroupBy().includes(colId),
                        action: () => grid.setGroupBy([colId]),
                      })),
                  },
                  'spacer',
                  { id: 'note', render: () => ({ html: '<em class="sb-note">Orders 2026</em>' }) },
                  'separator',
                  'export',
                ],
                exportFormats: ['excel', 'pdf'],
                exportOptions: { excel: { fileName: 'orders' }, pdf: { fileName: 'orders' } },
              }
            : undefined;

      const grid = s.grid<Row>({
        columns: playgroundColumns(args),
        rowData: makeOrders(args.rowCount),
        getRowId: (r) => r.id,
        ariaLabel: 'Orders',
        rowSelection: args.rowSelection,
        checkboxColumn: args.checkboxColumn || undefined,
        rowNumbers: args.rowNumbers || undefined,
        rowHeight: args.rowHeight,
        density: args.density === 'standard' ? undefined : args.density,
        pinnedTopRowData: args.pinnedRows
          ? [{ code: 'TARGET', customer: 'Monthly target', qty: 5000 }]
          : undefined,
        pinnedBottomRowData: args.pinnedRows
          ? [{ code: 'LAST YEAR', customer: 'Same month last year', qty: 4100 }]
          : undefined,
        rowClass: args.pinnedRows ? (node) => (node.pinned ? 'gn-cell-aggregate' : '') : undefined,
        animateRows: args.animateRows || undefined,
        pagination: args.pagination || undefined,
        pageSize: args.pagination ? args.pageSize : undefined,
        fitColumns: args.wrapHeaders || args.columnGroups === 'collapsible' ? false : undefined,
        filterRow: args.filterRow || undefined,
        filterMenu: args.filterMenu ? undefined : false,
        filterBuilder: args.filterBuilder || undefined,
        toolbar,
        statusBar: args.statusBar
          ? { aggregates: ['count', 'sum', 'avg', 'min', 'max'], rows: true }
          : undefined,
        sidePanel: args.sidePanel
          ? { panels: ['columns', 'filters', 'pivot'], open: 'columns', width: 260 }
          : undefined,
        groupPanel: args.groupPanel || undefined,
        headerMenu:
          args.headerMenu === 'custom'
            ? ({ column, items }) => [
                ...items.filter((i) => i === 'separator' || i.id !== 'groupBy'),
                'separator',
                { label: 'Copy header', action: () => s.log(`copy header "${column.header}"`) },
              ]
            : undefined,
        cellMenu:
          args.cellMenu === 'off'
            ? false
            : args.cellMenu === 'app items'
              ? ({ node, column, value, items }): MenuItem[] => [
                  ...items,
                  ...(items.length ? (['separator'] as MenuItem[]) : []),
                  { id: 'copy', label: 'Copy', hint: 'Ctrl+C', action: () => grid.copySelection() },
                  { id: 'edit', label: 'Edit row…', action: () => void grid.openRowForm(node.id) },
                  { id: 'hide', label: 'Hide row', action: () => grid.hideRows([node.id]) },
                  {
                    id: 'filter',
                    label: `Filter ${column.header} = ${String(value)}`,
                    action: () => grid.setColumnFilter(column.colId, { op: 'equals', value }),
                  },
                ]
              : undefined,
        keyBindings: args.customKeys ? { find: 'Mod+Shift+F', clear: ['Delete'] } : undefined,
        findBar: args.findBar ? undefined : false,
        editable: args.editable || undefined,
        statusColumn: args.editable || undefined,
        fillHandle: args.editable ? args.fillHandle : undefined,
      });

      if (args.quickFilter) grid.setQuickFilter(args.quickFilter);
      let timer: ReturnType<typeof setTimeout> | undefined;
      search.addEventListener('input', () => {
        clearTimeout(timer);
        timer = setTimeout(() => grid.setQuickFilter(search.value), 150);
      });
      s.onCleanup(() => clearTimeout(timer));

      s.button(bar, 'Sort: region, qty desc', () =>
        grid.setSortModel([
          { colId: 'region', dir: 'asc' },
          { colId: 'qty', dir: 'desc' },
        ]),
      );
      s.button(bar, 'Clear sort', () => grid.setSortModel([]));
      s.button(bar, 'Qty 5–10', () =>
        grid.setFilterModel({ qty: { op: 'between', value: 5, value2: 10 } }),
      );
      s.button(bar, 'Region North, East', () =>
        grid.setColumnFilter('region', { op: 'in', values: ['North', 'East'] }),
      );
      if (args.filterBuilder) {
        s.button(bar, 'Filter builder…', () => grid.openFilterBuilder());
        s.button(bar, 'Preset: North, or qty > 15 and product ^M', () =>
          grid.setAdvancedFilter({
            op: 'or',
            conditions: [
              { colId: 'region', op: 'equals', value: 'North' },
              {
                op: 'and',
                conditions: [
                  { colId: 'qty', op: 'gt', value: 15 },
                  { colId: 'product', op: 'startsWith', value: 'M' },
                ],
              },
            ],
          }),
        );
      }
      s.button(bar, 'Clear filters', () => {
        grid.setFilterModel({});
        grid.setAdvancedFilter(null);
      });
      s.button(bar, 'Hide selected rows', () => {
        grid.hideRows(grid.getSelectedNodes().map((n) => n.id));
        grid.deselectAll();
      });
      s.button(bar, 'Show hidden rows', () => grid.showRows());

      if (args.customKeys) {
        // Ctrl+S saves even inside an open editor; Ctrl+D fills the focused value down the range
        s.onCleanup(
          grid.registerShortcut(
            'Mod+S',
            () => {
              if (grid.isEditing && !grid.stopEditing()) return;
              s.log(`Ctrl+S: ${grid.getChanges().changed.length} changed rows saved`);
              grid.commitChanges();
            },
            { inEditors: true },
          ),
        );
        s.onCleanup(
          grid.registerShortcut('Mod+D', () => {
            const r = grid.getSelectedRange();
            const f = grid.getFocusedCell();
            if (!r || !f) return;
            const value = grid.getValue(f.rowId, f.colId);
            for (let i = Math.min(r.startRow, r.endRow); i <= Math.max(r.startRow, r.endRow); i++) {
              const node = grid.getNodeAt(i);
              if (node && node.id !== f.rowId) grid.setValue(node.id, f.colId, value);
            }
            s.log('Ctrl+D filled down');
          }),
        );
        s.note(
          'Custom keys: find is Ctrl+Shift+F, Backspace no longer clears (Delete does), Ctrl+S saves (also in an editor), Ctrl+D fills down.',
        );
      }

      grid.on('sortChanged', () => s.log(`sortChanged ${JSON.stringify(grid.getSortModel())}`));
      grid.on('filterChanged', (e) =>
        s.log(
          `filterChanged ${JSON.stringify(grid.getFilterModel())}${e.advancedFilter ? ` advanced ${JSON.stringify(e.advancedFilter)}` : ''}`,
        ),
      );
      grid.on('pageChanged', (e) =>
        s.log(`pageChanged page ${e.page + 1} of ${e.pageCount}, ${e.rowCount} rows`),
      );
      grid.on('menuItemClick', (e) => s.log(`menuItemClick ${e.item.id ?? e.item.label}`));
      grid.on('hiddenRowsChanged', (e) => s.log(`hiddenRowsChanged [${e.rowIds.join(', ')}]`));
      grid.on('columnGroupOpened', (e) => s.log(`columnGroupOpened ${e.groupId} → ${e.opened}`));
    }),
};

// ------------------------------------------------------------------ column types

export const ColumnTypes: StoryObj<{ typing: 'declared' | 'inferred'; tooltipDelay: number }> = {
  name: 'Column types',
  args: { typing: 'declared', tooltipDelay: 500 },
  argTypes: {
    typing: { control: 'inline-radio', options: ['declared', 'inferred'] },
    tooltipDelay: { control: { type: 'range', min: 0, max: 2000, step: 100 } },
  },
  parameters: params(
    'type picks the sorting, filter, editor, alignment and export format: text, number, date, boolean, select. numberFormat / dateFormat take Intl options; formatter, renderer and cellClass do the rest. Hover: Customer shows its text when cut off (tooltip: "overflow"), Amount a computed tooltip, Note always; headers have headerTooltip. Switch typing to "inferred": the columns have no type and inferTypes guesses them from the first rows.',
    [{ typing: 'inferred' }],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      if (args.typing === 'inferred') {
        const grid = s.grid<Row>({
          columns: ['code', 'customer', 'qty', 'price', 'shipped', 'eta'].map((field) => ({
            field,
            header: field[0]!.toUpperCase() + field.slice(1),
            width: 130,
          })),
          rowData: makeOrders(80).map((r) => ({
            id: r.id,
            code: r.code,
            customer: r.customer,
            qty: r.qty,
            price: r.price,
            shipped: r.vip,
            eta: r.date,
          })),
          getRowId: (r) => r.id,
          editable: true,
          filterRow: true,
          inferTypes: true,
        });
        s.log(
          `inferred: ${grid
            .getColumns()
            .map((c) => `${c.colId}=${grid.getColumnType(c.colId)}`)
            .join(', ')}`,
        );
        return;
      }
      const esc = (v: unknown) =>
        String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
      s.grid<Row>({
        columns: [
          { field: 'code', header: 'Order', width: 110, headerTooltip: 'text: the order number' },
          { field: 'customer', header: 'Customer', width: 80, tooltip: 'overflow' },
          {
            field: 'price',
            header: 'number (currency)',
            type: 'number',
            width: 150,
            numberFormat: { style: 'currency', currency: 'USD' },
          },
          {
            field: 'qty',
            header: 'number (formatter)',
            type: 'number',
            width: 150,
            formatter: (v) => `${v} pcs`,
          },
          {
            colId: 'amount',
            header: 'Amount',
            type: 'number',
            width: 110,
            valueGetter: (r) => Math.round(r.qty * r.price * 100) / 100,
            tooltip: (p) => `${p.row.qty} × ${p.row.price}`,
            headerTooltip: 'Qty × price',
          },
          {
            field: 'date',
            header: 'date (long)',
            type: 'date',
            width: 170,
            dateFormat: { year: 'numeric', month: 'long', day: 'numeric' },
          },
          { field: 'vip', header: 'boolean', type: 'boolean', width: 90 },
          {
            field: 'status',
            header: 'select (labels)',
            type: 'select',
            options: STATUSES,
            width: 130,
          },
          {
            colId: 'badge',
            header: 'renderer ({ html })',
            width: 150,
            valueGetter: (r) => r.status,
            renderer: (p) => ({
              html: `<span style="padding:1px 6px;border-radius:8px;background:#e0e7ff;color:#1e1b4b">${esc(p.value)}</span>`,
            }),
          },
          {
            field: 'qty',
            colId: 'qtyClass',
            header: 'cellClass',
            type: 'number',
            width: 100,
            cellClass: (p) => (Number(p.value) < 5 ? 'sb-negative' : undefined),
          },
          { field: 'note', header: 'Note', width: 200, flex: 1, tooltip: true },
        ],
        rowData: makeOrders(200).map((r, i) => ({
          ...r,
          note: i % 3 ? 'Deliver to the back entrance; ask for the warehouse manager.' : '',
        })),
        getRowId: (r) => r.id,
        tooltipDelay: args.tooltipDelay,
        // keep Customer at 80 px, so its text is cut off
        fitColumns: false,
      });
    }),
};

// ------------------------------------------------------------------ layouts

const LAYOUTS = [
  'masterDetail',
  'listView',
  'responsive',
  'sections',
  'rowSpans',
  'yearGroups',
  'rowHeights',
  'alignedGrids',
] as const;
type Layout = (typeof LAYOUTS)[number];

interface LayoutArgs {
  layout: Layout;
  width: number;
  breakpoint: number;
  detailHeight: 'auto' | number;
}

/** A box of the width control's size, for the layouts that respond to it. */
function sizedBox(s: Scope, width: number): HTMLElement {
  const box = document.createElement('div');
  box.style.width = `${width}px`;
  box.style.maxWidth = '100%';
  s.root.appendChild(box);
  return box;
}

const escapeHtml = (v: unknown) =>
  String(v ?? '').replace(
    /[&<>"]/g,
    (c) => `&${{ '&': 'amp', '<': 'lt', '>': 'gt', '"': 'quot' }[c]};`,
  );

const responsiveColumns: ColumnDef<Row>[] = orderColumns
  .filter((c) => 'field' in c && c.field !== 'vip')
  .map((c) => {
    const priority: Record<string, number> = {
      date: 0,
      region: 1,
      status: 2,
      product: 3,
      qty: 4,
      price: 5,
    };
    const field = 'field' in c ? String(c.field) : '';
    return field in priority ? { ...c, hidingPriority: priority[field] } : c;
  });

/** Orders of one to four lines: the order's first line holds its code, customer and line count. */
function spannedOrders(orders: number): Row[] {
  const rnd = seeded(11);
  const rows: Row[] = [];
  for (let o = 1; o <= orders; o++) {
    const lines = 1 + Math.floor(rnd() * 4);
    for (let l = 0; l < lines; l++)
      rows.push({
        id: `${o}-${l}`,
        order: l === 0 ? `SO-${String(o).padStart(4, '0')}` : '',
        customer: l === 0 ? `Customer ${o}` : '',
        lines: l === 0 ? lines : 1,
        product: PRODUCTS[Math.floor(rnd() * PRODUCTS.length)],
        qty: 1 + Math.floor(rnd() * 9),
        price: Math.round(rnd() * 900 * 100) / 100,
      });
  }
  return rows;
}

const layouts: Record<Layout, { note: string; build: (s: Scope, args: LayoutArgs) => void }> = {
  masterDetail: {
    note: 'Master–detail: click the toggle next to an order (or → on it) to open its lines in a nested grid. Orders with id divisible by 5 have no lines and no toggle (isRowMaster). detailHeight in Controls.',
    build: (s, args) => {
      const bar = s.toolbar();
      const grid = s.grid({
        columns: orderColumns,
        rowData: makeOrders(200),
        getRowId: (r) => r.id,
        isRowMaster: (r) => r.id % 5 !== 0,
        detailHeight: args.detailHeight,
        detailRenderer: ({ data }) => ({
          mount: (host: HTMLElement) => {
            const box = document.createElement('div');
            box.style.height = '150px';
            host.appendChild(box);
            const lines = createGrid(box, {
              columns: [
                { field: 'sku', header: 'SKU', width: 110 },
                { field: 'product', header: 'Product', width: 130 },
                { field: 'qty', header: 'Qty', type: 'number', width: 80, aggregate: 'sum' },
                { field: 'price', header: 'Price', type: 'number', width: 100 },
              ],
              rowData: orderLines(data),
            });
            return () => lines.destroy();
          },
        }),
      });
      s.button(bar, 'Open all', () => grid.setAllDetailsOpen(true));
      s.button(bar, 'Close all', () => grid.setAllDetailsOpen(false));
      grid.on('rowDetailToggled', (e) => s.log(`rowDetailToggled ${e.node.id} ${e.open}`));
    },
  },
  listView: {
    note: 'listView: below the breakpoint each row is a card from the renderer; from the breakpoint up it is the table again (move width or breakpoint in Controls). Search, the Columns menu and export stay in the toolbar; the checkbox column selects cards, ↑ ↓ move between them.',
    build: (s, args) => {
      const status = (v: string) => STATUSES.find((x) => x.value === v)?.label ?? v;
      const grid = s.grid(
        {
          columns: responsiveColumns,
          rowData: makeOrders(1000),
          getRowId: (r) => r.id,
          checkboxColumn: true,
          toolbar: ['search', 'spacer', 'columns', 'export'],
          listView: {
            breakpoint: args.breakpoint,
            rowHeight: 76,
            renderer: ({ data }) => ({
              html: `<div class="sb-card"><div class="sb-card-top"><b>${escapeHtml(data.customer)}</b><span class="sb-card-status sb-status-${escapeHtml(data.status)}">${escapeHtml(status(data.status))}</span></div><div class="sb-card-meta">${escapeHtml(data.code)} · ${escapeHtml(data.product)} × ${data.qty} · ${escapeHtml(data.region)}</div><div class="sb-card-meta">${escapeHtml(data.date)} · ${Number(data.price).toFixed(2)}</div></div>`,
            }),
          },
        },
        { parent: sizedBox(s, args.width), height: 520 },
      );
      grid.setSortModel([{ colId: 'customer', dir: 'asc' }]);
      grid.on('listViewChanged', (e) => s.log(e.active ? 'cards' : 'table'));
    },
  },
  responsive: {
    note: 'responsive: true with hidingPriority on the columns. Make the box narrower (width in Controls): the columns of lowest priority hide; press + (or Enter / → on it) to see their values under the row. Order and Customer have no priority and stay.',
    build: (s, args) => {
      const grid = s.grid(
        {
          columns: responsiveColumns,
          rowData: makeOrders(500),
          getRowId: (r) => r.id,
          responsive: true,
          rowNumbers: true,
        },
        { parent: sizedBox(s, args.width) },
      );
      grid.on('responsiveColumnsChanged', (e) => s.log(`hidden: ${e.hidden.join(', ') || 'none'}`));
    },
  },
  sections: {
    note: 'Section rows span every column with colSpan; Region merges equal neighbours with merge: true; Line and Delivery are header groups (right-click one for its menu).',
    build: (s) => {
      const rows: Row[] = [];
      for (const region of REGIONS) {
        rows.push({ id: `s-${region}`, section: true, region, customer: `${region} region` });
        for (const r of makeOrders(40)
          .filter((o) => o.region === region)
          .slice(0, 6))
          rows.push({ ...r, id: `${region}-${r.id}` });
      }
      s.grid({
        columns: [
          {
            field: 'customer',
            header: 'Customer',
            width: 180,
            colSpan: (p) => (p.row.section ? 5 : 1),
            cellStyle: (p) => (p.row.section ? { fontWeight: '600' } : undefined),
          },
          { field: 'region', header: 'Region', width: 100, merge: true },
          {
            header: 'Line',
            children: [
              { field: 'product', header: 'Product', width: 120 },
              { field: 'qty', header: 'Qty', width: 80, type: 'number' },
              { field: 'price', header: 'Price', width: 100, type: 'number', numberFormat: money },
            ],
          },
          {
            header: 'Delivery',
            children: [
              { field: 'date', header: 'Date', width: 120, type: 'date' },
              { field: 'status', header: 'Status', width: 110, type: 'select', options: STATUSES },
            ],
          },
        ],
        rowData: rows,
        getRowId: (r) => r.id,
      });
    },
  },
  rowSpans: {
    note: 'Order and Customer use rowSpan: one real cell over the lines of each order. Double-click a span to edit it, move with the arrows (one stop per span), select across it and copy. Excel exports the spans as merged cells; print and PDF draw each once.',
    build: (s) => {
      const bar = s.toolbar();
      const grid = s.grid(
        {
          columns: [
            {
              field: 'order',
              header: 'Order',
              width: 120,
              pinned: 'left',
              rowSpan: (p) => p.row.lines,
            },
            { field: 'customer', header: 'Customer', width: 160, rowSpan: (p) => p.row.lines },
            { field: 'product', header: 'Product', width: 140 },
            { field: 'qty', header: 'Qty', width: 80, type: 'number', aggregate: 'sum' },
            { field: 'price', header: 'Price', width: 110, type: 'number', numberFormat: money },
          ],
          rowData: spannedOrders(400),
          getRowId: (r) => r.id,
          editable: true,
          checkboxColumn: true,
        },
        { height: 460 },
      );
      s.button(bar, 'Excel', () => grid.exportExcel({ fileName: 'order-lines' }));
      s.button(bar, 'PDF', () => grid.exportPdf({ fileName: 'order-lines', title: 'Order lines' }));
      s.button(bar, 'Print', () => void grid.print({ title: 'Order lines' }));
      grid.on('cellValueChanged', (e) => s.log(`${e.colId} of ${e.node.id}: ${e.newValue}`));
    },
  },
  yearGroups: {
    note: 'Collapsible column groups: closed, a year shows its total; open, its quarters (columnGroupShow). 2026 starts open (openByDefault). The open groups are part of getState().',
    build: (s) => {
      const bar = s.toolbar();
      const quarters = ['q1', 'q2', 'q3', 'q4'];
      const yearGroup = (y: number): ColumnDef<Row> => ({
        header: String(y),
        groupId: `y${y}`,
        openByDefault: y === 2026,
        children: [
          {
            field: `t${y}`,
            header: 'Year',
            width: 110,
            type: 'number',
            numberFormat: money,
            columnGroupShow: 'closed',
          },
          ...quarters.map((q): ColumnDef<Row> => ({
            field: `${q}${y}`,
            header: q.toUpperCase(),
            width: 100,
            type: 'number',
            numberFormat: money,
            columnGroupShow: 'open',
          })),
        ],
      });
      const rows = makeOrders(60).map((r): Row => {
        const out: Row = { id: r.id, customer: r.customer, region: r.region };
        for (const y of [2025, 2026]) {
          let total = 0;
          quarters.forEach((q, i) => {
            const v = Math.round(r.price * (r.qty + i) * (y === 2026 ? 1.1 : 1));
            out[`${q}${y}`] = v;
            total += v;
          });
          out[`t${y}`] = total;
        }
        return out;
      });
      const grid = s.grid({
        columns: [
          { field: 'customer', header: 'Customer', width: 160, pinned: 'left' },
          { field: 'region', header: 'Region', width: 100 },
          yearGroup(2025),
          yearGroup(2026),
        ],
        rowData: rows,
        getRowId: (r) => r.id,
        fitColumns: false,
      });
      for (const open of [true, false])
        s.button(bar, open ? 'Open all' : 'Close all', () => {
          grid.setColumnGroupOpened('y2025', open);
          grid.setColumnGroupOpened('y2026', open);
        });
      grid.on('columnGroupOpened', (e) => s.log(`columnGroupOpened ${e.groupId} → ${e.opened}`));
    },
  },
  rowHeights: {
    note: 'Note has autoHeight: rows grow to fit the wrapped text. VIP rows are taller through getRowHeight. The button sets one row to 80 px with setRowHeight.',
    build: (s) => {
      const notes = [
        'Call before delivery.',
        'Deliver to the back entrance; the front door is closed on weekends. Ask for the warehouse manager and get a signature on the second copy of the invoice.',
        '',
        'Fragile: monitors packed separately.',
      ];
      const bar = s.toolbar();
      const grid = s.grid({
        columns: [
          { field: 'code', header: 'Order', width: 120 },
          { field: 'customer', header: 'Customer', width: 150 },
          { field: 'vip', header: 'VIP', type: 'boolean', width: 70 },
          { field: 'note', header: 'Note (autoHeight)', width: 320, autoHeight: true },
        ],
        rowData: makeOrders(300).map((r, i): Row => ({ ...r, note: notes[i % notes.length] })),
        getRowId: (r) => r.id,
        getRowHeight: ({ data }) => (data.vip ? 48 : null),
      });
      s.button(bar, 'Row 3 → 80 px', () => grid.setRowHeight(3, 80));
      s.button(bar, 'Reset heights', () => {
        grid.setRowHeight(3, null);
        grid.resetRowHeights();
      });
    },
  },
  alignedGrids: {
    note: 'Three grids share their columns with alignedGrids: a band above, the figures, and totals under them. Scroll sideways, resize, drag, hide or pin a column in any of them: the others follow.',
    build: (s) => {
      const months = MONTHS;
      const rnd = seeded(5);
      const rows: Row[] = REGIONS.flatMap((region) =>
        PRODUCTS.map((product) => {
          const row: Row = { id: `${region}-${product}`, region, product };
          for (const m of months) row[m] = Math.round(rnd() * 500);
          return row;
        }),
      );
      const columns: ColumnDef<Row>[] = [
        { field: 'region', header: 'Region', width: 110, pinned: 'left' },
        { field: 'product', header: 'Product', width: 120 },
        ...months.map((m): ColumnDef<Row> => ({ field: m, header: m, width: 90, type: 'number' })),
      ];
      const total: Row = { id: 'total', region: 'Total', product: '' };
      for (const m of months) total[m] = rows.reduce((sum, r) => sum + (r[m] as number), 0);
      const band: Row = { id: 'band', region: '', product: 'Plan 2026' };
      for (const m of months) band[m] = months.indexOf(m) < 6 ? 'H1' : 'H2';

      const main = s.grid({ columns, rowData: rows, getRowId: (r) => r.id }, { height: 340 });
      const top = s.grid(
        {
          columns: columns.map((c) => ({ ...c, type: undefined })),
          rowData: [band],
          getRowId: (r) => r.id,
          headerHeight: 0,
          alignedGrids: [main],
        },
        { height: 36 },
      );
      const bottom = s.grid(
        {
          columns,
          rowData: [total],
          getRowId: (r) => r.id,
          headerHeight: 0,
          rowClass: () => 'gn-cell-aggregate',
          alignedGrids: [main],
        },
        { height: 36 },
      );
      // the band and the totals scroll with the figures: no scrollbars of their own
      for (const g of [top, bottom]) g.elements.scroller.style.overflowX = 'hidden';
      // the band sits above the figures
      const box = top.root.parentElement!;
      box.parentElement!.insertBefore(box, main.root.parentElement!);
      main.on('columnResized', (e) => s.log(`resized ${e.colId} to ${e.width}px`));
      main.on('columnMoved', (e) => s.log(`moved ${e.colId}`));
    },
  },
};

export const Layouts: StoryObj<LayoutArgs> = {
  args: { layout: 'masterDetail', width: 520, breakpoint: 600, detailHeight: 'auto' },
  argTypes: {
    layout: {
      control: {
        type: 'select',
        labels: {
          masterDetail: 'Master–detail',
          listView: 'List view (cards)',
          responsive: 'Responsive columns',
          sections: 'Section rows, merged cells, header groups',
          rowSpans: 'Row spans',
          yearGroups: 'Collapsible column groups',
          rowHeights: 'Row heights and wrapped text',
          alignedGrids: 'Aligned grids',
        },
      },
      options: [...LAYOUTS],
    },
    width: { control: { type: 'range', min: 240, max: 1100, step: 20 } },
    breakpoint: {
      control: { type: 'range', min: 0, max: 1200, step: 50 },
      if: { arg: 'layout', eq: 'listView' },
    },
    detailHeight: {
      control: 'inline-radio',
      options: ['auto', 160, 240],
      if: { arg: 'layout', eq: 'masterDetail' },
    },
  },
  parameters: params(
    'Layouts that need their own data or several grids. Pick one in Controls (layout); width applies to the list view and the responsive columns.',
    LAYOUTS.filter((l) => l !== 'masterDetail').map((layout) => ({ layout })),
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const layout = layouts[args.layout] ?? layouts.masterDetail;
      s.note(layout.note);
      layout.build(s, args);
    }),
};
