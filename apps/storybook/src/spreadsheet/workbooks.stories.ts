import type { Meta, StoryObj } from '@storybook/html-vite';
import { linkSheets, type ColumnDef, type GridOptions } from 'gridnova';
import { mount, params, type Row } from '../support';
import { numberColumn } from './sheet-data';

// The guide is workbooks.mdx; these are the demos it shows.
const meta: Meta = { title: 'Spreadsheet/Workbooks' };
export default meta;

const orderColumns: ColumnDef<Row>[] = [
  { field: 'product', header: 'Product', width: 120 },
  numberColumn('qty', 'Qty', 70),
  numberColumn('price', 'Price', 90),
  numberColumn('net', 'Net'),
  numberColumn('gross', 'Gross'),
  numberColumn('discounted', 'Discounted', 110),
];

function orders(): Row[] {
  return ['Laptop', 'Phone', 'Tablet', 'Monitor', 'Keyboard'].map((product, i) => {
    const n = i + 1;
    return {
      id: n,
      product,
      qty: 1 + ((i * 3) % 7),
      price: 120 + ((i * 260) % 900),
      net: `=B${n}*C${n}`,
      gross: `=D${n}*(1+Rates!B1)`,
      discounted: `=E${n}*(1-Discount)`,
    };
  });
}

const ordersSheet = (): GridOptions<Row> => ({
  columns: orderColumns,
  rowData: orders(),
  getRowId: (r: Row) => r.id,
  editable: true,
  enableRangeSelection: true,
  spreadsheet: true,
});

const ratesSheet = (): GridOptions<Row> => ({
  columns: [{ field: 'name', header: 'Name', width: 140 }, numberColumn('value', 'Value')],
  rowData: [
    { id: 1, name: 'VAT', value: 0.1 },
    { id: 2, name: 'Discount', value: 0.05 },
  ],
  getRowId: (r: Row) => r.id,
  editable: true,
  spreadsheet: true,
});

export const Basic: StoryObj = {
  parameters: params(
    'Two sheets with tabs under them. Gross in Orders reads Rates!B1; Discounted uses the workbook name Discount (Rates!$B$2). Edit a rate and switch back: Orders follows. Double-click a tab (or F2) to rename it; formulas follow the new name.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const book = s.workbook({
        names: { Discount: 'Rates!$B$2' },
        sheets: [
          { name: 'Orders', options: ordersSheet() },
          { name: 'Rates', options: ratesSheet() },
        ],
      });
      s.button(bar, 'Show Rates', () => book.setActiveSheet('Rates'));
      s.button(bar, 'Set VAT to 20%', () => book.getSheet('Rates')!.setValue(1, 'value', 0.2));
      s.button(bar, 'Rename Rates to Tax rates', () => book.renameSheet('Rates', 'Tax rates'));
      book.on('sheetActivated', (e) => s.log(`sheetActivated ${e.name}`));
      book.on('sheetRenamed', (e) => s.log(`sheetRenamed ${e.from} → ${e.to}`));
    }),
};

export const AddSheets: StoryObj = {
  name: 'Adding and removing sheets',
  parameters: params(
    'newSheet gives the options of a sheet the user adds with the + tab. The buttons call addSheet and removeSheet; the last sheet cannot be removed.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const blank = (): GridOptions<Row> => ({
        columns: [
          { field: 'col1', header: 'A', formulas: true, width: 120 },
          { field: 'col2', header: 'B', formulas: true, width: 120 },
        ],
        rowData: Array.from({ length: 20 }, (_, i) => ({ id: i + 1 })),
        getRowId: (r: Row) => r.id,
        editable: true,
        spreadsheet: true,
      });
      const book = s.workbook({
        newSheet: () => blank(),
        sheets: [{ name: 'Sheet1', options: blank() }],
      });
      let n = 1;
      s.button(bar, 'addSheet', () => {
        n += 1;
        book.addSheet(`Extra${n}`, blank());
      });
      s.button(bar, 'Remove the active sheet', () =>
        s.log(`removeSheet → ${String(book.removeSheet(book.activeSheet))}`),
      );
      s.button(bar, 'sheets → log', () =>
        s.log(
          book
            .sheets()
            .map((x) => x.name)
            .join(', '),
        ),
      );
      book.on('sheetAdded', (e) => s.log(`sheetAdded ${e.name}`));
      book.on('sheetRemoved', (e) => s.log(`sheetRemoved ${e.name}`));
    }),
};

export const Linked: StoryObj = {
  name: 'Linking grids without tabs',
  parameters: params(
    'linkSheets links two grids made on their own, side by side: Orders reads Rates!B1 with no tab strip. Edit a rate: Gross follows.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const row = s.columns();
      const ordersGrid = s.grid<Row>(ordersSheet(), { parent: row, height: 260 });
      const ratesGrid = s.grid<Row>(ratesSheet(), { parent: row, height: 260 });
      const links = linkSheets({ Orders: ordersGrid, Rates: ratesGrid });
      links.defineName('Discount', 'Rates!$B$2');
      s.onCleanup(() => links.dispose());
    }),
};

export const Export: StoryObj = {
  name: 'Export',
  parameters: params('exportExcel writes one .xlsx file with a sheet per grid, formulas and all.'),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const book = s.workbook({
        names: { Discount: 'Rates!$B$2' },
        sheets: [
          { name: 'Orders', options: ordersSheet() },
          { name: 'Rates', options: ratesSheet() },
        ],
      });
      s.button(bar, 'Export workbook', () => void book.exportExcel('workbook'));
      s.button(bar, 'getExcelBytes → log', () =>
        s.log(`getExcelBytes: ${book.getExcelBytes().length} bytes`),
      );
    }),
};
