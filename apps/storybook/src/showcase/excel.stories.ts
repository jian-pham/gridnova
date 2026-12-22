import type { Meta, StoryObj } from '@storybook/html-vite';
import {
  getWorkbookBytesAsync,
  readXlsxSheetNames,
  type ColumnDef,
  type ExportOptions,
  type Grid,
} from 'gridnova';
import {
  makeOrders,
  money,
  mount,
  params,
  PRODUCTS,
  REGIONS,
  STATUSES,
  type Row,
} from '../support';

// the id keeps the story ids (and the e2e tests' URLs) from before the docs moved
const meta: Meta = { title: 'Showcase/Excel', id: 'excel', tags: ['autodocs'] };
export default meta;

const cat = (category: string, extra: Record<string, unknown> = {}) => ({
  table: { category },
  ...extra,
});

/** A small square picture per product, as a PNG data address (so `fetch` can load it). */
function productPictures(): Record<string, string> {
  const colors = ['#2563eb', '#16a34a', '#d97706', '#dc2626', '#7c3aed', '#0891b2', '#db2777'];
  const out: Record<string, string> = {};
  PRODUCTS.forEach((name, i) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 48;
    const g = canvas.getContext('2d');
    if (g) {
      g.fillStyle = colors[i % colors.length];
      g.fillRect(0, 0, 48, 48);
      g.fillStyle = '#ffffff';
      g.font = 'bold 26px sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(String(name).charAt(0), 24, 26);
    }
    out[String(name)] = canvas.toDataURL('image/png');
  });
  return out;
}

type ExcelRow = Row & { picture?: string };

interface ExcelArgs {
  includeCellStyles: boolean;
  includeDropdowns: boolean;
  freezePinnedColumns: boolean;
  includeImages: boolean;
  importNotes: boolean;
  importFormats: boolean;
}

export const ExcelRoundTrip: StoryObj<ExcelArgs> = {
  name: 'Excel export & import',
  args: {
    includeCellStyles: true,
    includeDropdowns: true,
    freezePinnedColumns: true,
    includeImages: true,
    importNotes: true,
    importFormats: true,
  },
  argTypes: {
    includeCellStyles: cat('Export'),
    includeDropdowns: cat('Export'),
    freezePinnedColumns: cat('Export'),
    includeImages: cat('Export'),
    importNotes: cat('Import'),
    importFormats: cat('Import'),
  },
  parameters: params(
    'What goes into the .xlsx besides values. includeCellStyles: the Qty rules (green over 15, red under 3), the Price color scale, the italic VIP customers (cellStyle) and the user formats, as cell styles. includeDropdowns: Region and Status get a dropdown of their labels in Excel; Customer is a combo, so it also takes other text. freezePinnedColumns: the pinned Order column stays put when scrolling right. includeImages: the Product pictures go in the cells (they are loaded first, so the download starts a moment later). "Round trip" writes a workbook of two sheets in memory and imports its "Orders" sheet into the grid below, with the notes and formats when importNotes / importFormats are on. Rule colors come back as plain cell formats, and the Picture column comes back empty: a placed picture replaces its address in the file.',
    [
      {
        includeCellStyles: false,
        includeDropdowns: false,
        freezePinnedColumns: false,
        includeImages: false,
        importNotes: false,
        importFormats: false,
      },
    ],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const pictures = productPictures();
      const rows: ExcelRow[] = makeOrders(60).map((r) => ({
        ...r,
        picture: pictures[String(r.product)],
      }));
      const customers = [...new Set(rows.slice(0, 8).map((r) => r.customer))];
      const columns: ColumnDef<ExcelRow>[] = [
        { field: 'code', header: 'Order', width: 120, pinned: 'left' },
        {
          field: 'customer',
          header: 'Customer',
          width: 170,
          editor: 'combo',
          options: customers,
          cellStyle: (p) => (p.row.vip ? { fontStyle: 'italic', color: '#7c3aed' } : undefined),
        },
        { field: 'region', header: 'Region', width: 100, type: 'select', options: REGIONS },
        { field: 'product', header: 'Product', width: 110 },
        {
          field: 'picture',
          header: 'Picture',
          width: 80,
          renderer: 'image',
          image: { height: 24 },
        },
        {
          field: 'qty',
          header: 'Qty',
          width: 80,
          type: 'number',
          conditionalFormats: [
            { condition: { op: 'gt', value: 15 }, className: 'gn-cf-good' },
            { condition: { op: 'lt', value: 3 }, className: 'gn-cf-bad' },
          ],
        },
        {
          field: 'price',
          header: 'Price',
          width: 110,
          type: 'number',
          numberFormat: money,
          conditionalFormats: [{ colorScale: { colors: ['#ffffff', '#fbbf24', '#f97316'] } }],
        },
        { field: 'status', header: 'Status', width: 110, type: 'select', options: STATUSES },
      ];

      const bar = s.toolbar();
      const grid: Grid<ExcelRow> = s.grid<ExcelRow>(
        {
          columns,
          rowData: rows,
          getRowId: (r) => r.id,
          editable: true,
          rowHeight: 32,
          cellNotes: [{ rowId: 2, colId: 'qty', text: 'Checked with the warehouse' }],
          cellFormats: [
            { rowId: 1, colId: 'customer', format: { bold: true, background: '#fef9c3' } },
            { rowId: 3, colId: 'region', format: { color: '#dc2626', align: 'center' } },
          ],
        },
        { height: 300 },
      );

      const options: ExportOptions = {
        fileName: 'orders-excel',
        sheetName: 'Orders',
        includeCellStyles: args.includeCellStyles,
        includeDropdowns: args.includeDropdowns,
        freezePinnedColumns: args.freezePinnedColumns,
        includeImages: args.includeImages,
      };

      s.button(bar, 'Excel', () => {
        grid.exportExcel(options).then(
          () => s.log('exportExcel: download started'),
          (e: unknown) => s.log(`exportExcel failed: ${String(e)}`),
        );
      });

      // a second grid with the same columns, filled from the workbook
      const target: Grid<ExcelRow> = s.grid<ExcelRow>(
        { columns, rowData: [], getRowId: (r) => r.id, rowHeight: 32 },
        { height: 220 },
      );
      s.button(bar, 'Round trip', () => {
        void (async () => {
          const bytes = await getWorkbookBytesAsync([
            { grid, sheetName: 'Summary', options: { columns: ['code', 'qty', 'price'] } },
            { grid, sheetName: 'Orders', options },
          ]);
          s.log(`sheets: ${(await readXlsxSheetNames(bytes)).join(', ')}`);
          const file = new File([bytes as BlobPart], 'orders.xlsx');
          const result = await target.importFile(file, {
            mode: 'replace',
            sheet: 'Orders',
            includeNotes: args.importNotes,
            includeCellFormats: args.importFormats,
          });
          s.log(
            `imported "Orders": added ${result.added}, unmatched ${result.unmatched.join(', ') || 'none'}`,
          );
        })().catch((e: unknown) => s.log(`round trip failed: ${String(e)}`));
      });
      s.button(bar, 'Import file…', () => {
        void target
          .openImportDialog({
            mode: 'replace',
            includeNotes: args.importNotes,
            includeCellFormats: args.importFormats,
          })
          .then((r) => s.log(r ? `imported ${JSON.stringify(r)}` : 'no file'));
      });
    }),
};
