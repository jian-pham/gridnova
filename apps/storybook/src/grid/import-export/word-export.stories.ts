import type { Meta, StoryObj } from '@storybook/html-vite';
import { makeOrders, mount, orderColumns, params, type Row } from '../../support';

// The guide is word-export.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Import & export/Word export' };
export default meta;

export const Basic: StoryObj = {
  parameters: params(
    'Word downloads a .docx with the displayed rows as an editable table: header rows repeated on each page, group rows shaded, the cell format on the first Customer, page numbers in the footer.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(150),
        getRowId: (r) => r.id,
        groupBy: ['region'],
        groupDefaultExpanded: true,
        cellFormats: [
          { rowId: 1, colId: 'customer', format: { bold: true, background: '#fef9c3' } },
        ],
      });
      s.button(bar, 'Word', () => grid.exportWord({ fileName: 'orders', title: 'Orders' }));
    }),
};

export const Options: StoryObj = {
  name: 'Page and font',
  parameters: params(
    'Landscape letter paper in Arial, three columns, no page numbers. Unlike the PDF, any Unicode text works without a font file: the title is Vietnamese.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(80),
        getRowId: (r) => r.id,
      });
      s.button(bar, 'Word', () =>
        grid.exportWord({
          fileName: 'orders-short',
          title: 'Đơn hàng tháng Năm',
          pageSize: 'letter',
          orientation: 'landscape',
          fontFamily: 'Arial',
          pageNumbers: false,
          columns: ['code', 'customer', 'qty'],
        }),
      );
    }),
};

export const Bytes: StoryObj = {
  name: 'Bytes instead of a download',
  parameters: params('getWordBytes returns the .docx as a Uint8Array, e.g. to upload it.'),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(200),
        getRowId: (r) => r.id,
      });
      s.button(bar, 'Size', () =>
        s.log(`getWordBytes: ${grid.getWordBytes().length.toLocaleString()} bytes`),
      );
    }),
};
