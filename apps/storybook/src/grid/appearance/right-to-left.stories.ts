import type { Meta, StoryObj } from '@storybook/html-vite';
import type { ColumnDef } from 'gridnova';
import { makeOrders, mount, orderColumns, params, type Row } from '../../support';

// The guide is right-to-left.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Appearance/Right to left' };
export default meta;

export const Basic: StoryObj = {
  parameters: params(
    'rtl: true: the first column is at the right, the scrollbar at the left, and the arrow keys and column resizing follow. The page around a right-to-left grid is usually right to left too (dir="rtl").',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.root.dir = 'rtl';
      s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
        rtl: true,
      });
    }),
};

const hebrew: Row[] = [
  { id: 1, code: 'SO-1', customer: 'דוד כהן', city: 'תל אביב', qty: 4 },
  { id: 2, code: 'SO-2', customer: 'שרה לוי', city: 'ירושלים', qty: 12 },
  { id: 3, code: 'SO-3', customer: 'Acme Ltd', city: 'חיפה', qty: 7 },
];

export const PinnedColumns: StoryObj = {
  name: 'Pinned columns and mixed text',
  parameters: params(
    'Order is pinned left, so it sits at the right edge; Qty is pinned right, at the left edge. Cell text keeps its own direction: the Latin customer name reads left to right.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.root.dir = 'rtl';
      const columns: ColumnDef<Row>[] = [
        { field: 'code', header: 'הזמנה', width: 110, pinned: 'left' },
        { field: 'customer', header: 'לקוח', width: 180 },
        { field: 'city', header: 'עיר', width: 140 },
        { field: 'qty', header: 'כמות', width: 90, type: 'number', pinned: 'right' },
      ];
      s.grid<Row>({ columns, rowData: hebrew, getRowId: (r) => r.id, rtl: true }, { height: 220 });
    }),
};

export const SidePanel: StoryObj = {
  name: 'Side panel',
  parameters: params('The side panel follows the direction, as the columns do.'),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.root.dir = 'rtl';
      s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
        rtl: true,
        sidePanel: { open: 'columns' },
      });
    }),
};
