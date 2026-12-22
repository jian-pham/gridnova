import type { Meta, StoryObj } from '@storybook/html-vite';
import { makeOrders, mount, orderColumns, params, select, type Row } from '../../support';

// The guide is pdf-export.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Import & export/PDF export' };
export default meta;

export const Basic: StoryObj = {
  parameters: params(
    'PDF downloads the table print() would print: the header repeated on each page, columns scaled to the page width, group rows bold, "Page x of y" at the bottom.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(300),
        getRowId: (r) => r.id,
        groupBy: ['region'],
        groupDefaultExpanded: true,
      });
      s.button(bar, 'PDF', () => {
        void grid.exportPdf({ fileName: 'orders', title: 'Orders' });
      });
    }),
};

export const PageSetup: StoryObj = {
  name: 'Page setup',
  parameters: params(
    'Pick the paper and the orientation, then download. Without orientation the PDF is portrait unless the columns would not fit.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(120),
        getRowId: (r) => r.id,
      });
      const size = select(bar, 'Paper', ['a4', 'letter'], () => {});
      const orientation = select(bar, 'Orientation', ['auto', 'portrait', 'landscape'], () => {});
      s.button(bar, 'PDF', () => {
        void grid.exportPdf({
          fileName: 'orders',
          title: 'Orders',
          pageSize: size.value as 'a4' | 'letter',
          orientation:
            orientation.value === 'auto'
              ? undefined
              : (orientation.value as 'portrait' | 'landscape'),
          fontSize: 8,
          margin: 28,
        });
      });
    }),
};

export const CellFormats: StoryObj = {
  name: 'Cell formats',
  parameters: params(
    'With includeCellFormats: true the PDF draws the cell formats (fill, text color, bold, borders); without it they are left out.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(60),
        getRowId: (r) => r.id,
        cellFormats: [
          { rowId: 1, colId: 'customer', format: { bold: true, background: '#fef9c3' } },
          {
            rowId: 2,
            colId: 'price',
            format: { color: '#dc2626', borderBottom: '2px solid #dc2626' },
          },
        ],
      });
      s.button(bar, 'With formats', () => {
        void grid.exportPdf({ fileName: 'orders-formats', includeCellFormats: true });
      });
      s.button(bar, 'Without', () => {
        void grid.exportPdf({ fileName: 'orders-plain' });
      });
    }),
};

export const Bytes: StoryObj = {
  name: 'Bytes instead of a download',
  parameters: params(
    'getPdfBytes returns the file as a Uint8Array, to upload or attach it. The log shows its size, compressed and not.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(200),
        getRowId: (r) => r.id,
      });
      s.button(bar, 'Size', () => {
        const packed = grid.getPdfBytes().length;
        const plain = grid.getPdfBytes({ compress: false }).length;
        s.log(
          `getPdfBytes: ${packed.toLocaleString()} bytes, ${plain.toLocaleString()} uncompressed`,
        );
      });
    }),
};
