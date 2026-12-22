import type { Meta, StoryObj } from '@storybook/html-vite';
import {
  makeOrders,
  money,
  mount,
  params,
  PRODUCTS,
  REGIONS,
  seeded,
  type Row,
} from '../../support';

// The guide is column-row-spans.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Columns/Column & row spans' };
export default meta;

/** Orders grouped under a section row per region. */
function sectionRows(): Row[] {
  const rows: Row[] = [];
  for (const region of REGIONS) {
    rows.push({ id: `s-${region}`, section: true, customer: `${region} region` });
    for (const r of makeOrders(40)
      .filter((o) => o.region === region)
      .slice(0, 5))
      rows.push({ ...r, id: `${region}-${r.id}` });
  }
  return rows;
}

export const ColSpan: StoryObj = {
  name: 'Column spans',
  parameters: params(
    'Section rows span all four columns with colSpan, so their title has room. Arrows step over the covered cells.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: [
          {
            field: 'customer',
            header: 'Customer',
            width: 180,
            colSpan: (p) => (p.row.section ? 4 : 1),
            cellStyle: (p) => (p.row.section ? { fontWeight: '600' } : undefined),
          },
          { field: 'product', header: 'Product', width: 120 },
          { field: 'qty', header: 'Qty', width: 80, type: 'number' },
          { field: 'price', header: 'Price', width: 110, type: 'number', numberFormat: money },
        ],
        rowData: sectionRows(),
        getRowId: (r) => r.id,
      });
    }),
};

/** Orders of one to four lines: the first line holds the order's code, customer and line count. */
function orderLineRows(orders: number): Row[] {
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
      });
  }
  return rows;
}

export const RowSpan: StoryObj = {
  name: 'Row spans',
  parameters: params(
    'Order and Customer use rowSpan: one real cell over the lines of each order. Double-click a span to edit it; the arrows stop on it once.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        columns: [
          { field: 'order', header: 'Order', width: 120, rowSpan: (p) => p.row.lines },
          { field: 'customer', header: 'Customer', width: 160, rowSpan: (p) => p.row.lines },
          { field: 'product', header: 'Product', width: 140 },
          { field: 'qty', header: 'Qty', width: 80, type: 'number' },
        ],
        rowData: orderLineRows(200),
        getRowId: (r) => r.id,
        editable: true,
      });
      grid.on('cellValueChanged', (e) => s.log(`${e.colId} of ${e.node.id}: ${e.newValue}`));
    }),
};

export const Merge: StoryObj = {
  name: 'Merging equal values',
  parameters: params(
    'Region has merge: true: neighbouring rows with the same region are drawn as one box. Unlike a row span, each row keeps its own value. Sort by another column and the boxes follow.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: [
          { field: 'region', header: 'Region', width: 110, merge: true },
          { field: 'code', header: 'Order', width: 120 },
          { field: 'customer', header: 'Customer', width: 160 },
          { field: 'qty', header: 'Qty', width: 80, type: 'number' },
        ],
        rowData: makeOrders(120),
        getRowId: (r) => r.id,
        initialState: { sort: [{ colId: 'region', dir: 'asc' }] },
      });
    }),
};
