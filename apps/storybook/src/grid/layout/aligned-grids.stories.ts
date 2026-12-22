import type { Meta, StoryObj } from '@storybook/html-vite';
import type { ColumnDef } from 'gridnova';
import { MONTHS, mount, params, PRODUCTS, REGIONS, seeded, type Row } from '../../support';

// The guide is aligned-grids.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Layout/Aligned grids' };
export default meta;

const rnd = seeded(5);
const rows: Row[] = REGIONS.flatMap((region) =>
  PRODUCTS.map((product) => {
    const row: Row = { id: `${region}-${product}`, region, product };
    for (const m of MONTHS) row[m] = Math.round(rnd() * 500);
    return row;
  }),
);
const columns: ColumnDef<Row>[] = [
  { field: 'region', header: 'Region', width: 110, pinned: 'left' },
  { field: 'product', header: 'Product', width: 120 },
  ...MONTHS.map((m): ColumnDef<Row> => ({ field: m, header: m, width: 90, type: 'number' })),
];
const total: Row = { id: 'total', region: 'Total', product: '' };
for (const m of MONTHS) total[m] = rows.reduce((sum, r) => sum + (r[m] as number), 0);

export const Basic: StoryObj = {
  parameters: params(
    'A totals grid under the main grid, linked with alignedGrids. Scroll sideways, resize, drag, hide or pin a column in either: the other follows.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const main = s.grid<Row>({ columns, rowData: rows, getRowId: (r) => r.id }, { height: 340 });
      const totals = s.grid<Row>(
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
      // the totals scroll with the main grid: no scrollbar of their own
      totals.elements.scroller.style.overflowX = 'hidden';
      main.on('columnResized', (e) => s.log(`resized ${e.colId} to ${e.width}px`));
      main.on('columnMoved', (e) => s.log(`moved ${e.colId}`));
    }),
};

export const SideBySide: StoryObj = {
  name: 'Two grids compared',
  parameters: params(
    'Two grids with their own rows (this year and last year) and the same columns. Link and unlink them from code with setAlignedGrids.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const lastYear = rows.map((r) => {
        const out: Row = { ...r };
        for (const m of MONTHS) out[m] = Math.round((r[m] as number) * 0.8);
        return out;
      });
      const a = s.grid<Row>({ columns, rowData: rows, getRowId: (r) => r.id }, { height: 240 });
      const b = s.grid<Row>(
        { columns, rowData: lastYear, getRowId: (r) => r.id, alignedGrids: [a] },
        { height: 240 },
      );
      s.button(bar, 'Unlink', () => {
        b.setAlignedGrids([]);
        s.log(`linked: ${b.getAlignedGrids().length}`);
      });
      s.button(bar, 'Link', () => {
        b.setAlignedGrids([a]);
        s.log(`linked: ${b.getAlignedGrids().length}`);
      });
    }),
};
