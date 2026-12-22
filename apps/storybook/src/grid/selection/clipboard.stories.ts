import type { Meta, StoryObj } from '@storybook/html-vite';
import type { ColumnDef } from 'gridnova';
import { makeOrders, mount, orderColumns, params, type Row } from '../../support';

// The guide is clipboard.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Selection & clipboard/Clipboard' };
export default meta;

export const Basic: StoryObj = {
  parameters: params(
    'Select a range and press Ctrl+C, then select a cell and Ctrl+V. Ctrl+X cuts. Copy from Excel or Google Sheets and paste here, or the other way round. The log shows copy and paste.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
        editable: true,
        rowSelection: 'none',
      });
      grid.on('copy', (e) =>
        s.log(
          `${e.cut ? 'cut' : 'copy'} ${JSON.stringify(e.range)}: ${e.text.split('\n').length} lines`,
        ),
      );
      grid.on('paste', (e) =>
        s.log(`paste ${JSON.stringify(e.range)}: ${e.changes.length} cells changed`),
      );
    }),
};

export const FromCode: StoryObj = {
  name: 'From code',
  parameters: params(
    'pasteText pastes tab-separated text at the selection, as Ctrl+V does; a single value fills the whole range. getSelectionText reads the range as that text.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
        editable: true,
        rowSelection: 'none',
      });
      // Customer and Region of the first two rows
      const at = () => grid.setSelectedRange({ startRow: 0, endRow: 1, startCol: 1, endCol: 2 });
      at();
      s.button(bar, 'Paste 2 × 2', () => {
        at();
        grid.pasteText('Acme Ltd\tNorth\nGlobex JSC\tWest');
      });
      s.button(bar, 'Fill Qty 1–10 with 7', () => {
        grid.setSelectedRange({ startRow: 0, endRow: 9, startCol: 4, endCol: 4 });
        grid.pasteText('7');
      });
      s.button(bar, 'Read selection', () => s.log(JSON.stringify(grid.getSelectionText())));
      s.button(bar, 'Undo', () => grid.undo());
    }),
};

export const BeforePaste: StoryObj = {
  name: 'Change a paste',
  parameters: params(
    'beforePaste can change the cell texts before they are written: here they are trimmed and Customer is upper-cased. Pasting into Price is refused with e.cancel(). Try the button, or paste your own text.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
        editable: true,
        rowSelection: 'none',
      });
      const customerCol = 1;
      const priceCol = 5;
      grid.on('beforePaste', (e) => {
        if (e.range.startCol <= priceCol && e.range.endCol >= priceCol) {
          e.cancel();
          s.log('beforePaste: Price cannot be pasted into');
          return;
        }
        e.data = e.data.map((row) =>
          row.map((text, i) => {
            const t = text.trim();
            return e.range.startCol + i === customerCol ? t.toUpperCase() : t;
          }),
        );
        s.log(`beforePaste ${JSON.stringify(e.data)}`);
      });
      s.button(bar, 'Paste "  acme ltd  " into Customer', () => {
        grid.setSelectedRange({ startRow: 0, endRow: 0, startCol: 1, endCol: 1 });
        grid.pasteText('  acme ltd  ');
      });
      s.button(bar, 'Paste 1.5 into Price', () => {
        grid.setSelectedRange({ startRow: 0, endRow: 0, startCol: priceCol, endCol: priceCol });
        grid.pasteText('1.5');
      });
    }),
};

const sheetColumns: ColumnDef<Row>[] = [
  { field: 'item', header: 'Item', width: 160 },
  { field: 'q1', header: 'Q1', width: 100, type: 'number' },
  { field: 'q2', header: 'Q2', width: 100, type: 'number' },
];
const sheetRows = (): Row[] =>
  Array.from({ length: 12 }, (_, i) => ({ id: i + 1, item: null, q1: null, q2: null }));

export const Formats: StoryObj = {
  name: 'Formats (HTML)',
  parameters: params(
    "With pasteFormats a paste takes the cell formats from the clipboard's HTML (Excel, Calc, Google Sheets, another grid). The button pastes a small table with a bold, filled first row and a red number; copy from Excel to try your own. The other button logs getSelectionHtml(): the HTML a copy puts beside the text.",
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: sheetColumns,
        rowData: sheetRows(),
        getRowId: (r) => r.id,
        editable: true,
        rowSelection: 'none',
        userFormatting: true,
        pasteFormats: true,
      });
      const text = 'Laptop\t120\t95\nPhone\t80\t-40';
      const bold = 'font-weight:bold;background:#fde68a';
      const html =
        '<table><tr>' +
        `<td style="${bold}">Laptop</td><td style="${bold}">120</td><td style="${bold}">95</td></tr>` +
        '<tr><td>Phone</td><td>80</td><td style="color:#dc2626">-40</td></tr></table>';
      s.button(bar, 'Paste a formatted table', () => {
        grid.setSelectedRange({ startRow: 0, endRow: 0, startCol: 0, endCol: 0 });
        grid.pasteText(text, html);
      });
      s.button(bar, 'Show the HTML of the selection', () => s.log(grid.getSelectionHtml()));
      grid.on('beforePaste', (e) =>
        s.log(`beforePaste: ${e.formats ? 'with formats' : 'values only'}`),
      );
    }),
};

export const Merges: StoryObj = {
  name: 'Merged areas',
  parameters: params(
    "With pasteMerges a pasted table's colspan / rowspan become merged cells, as in Excel. The button pastes a table whose first row is one cell across three columns.",
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: sheetColumns,
        rowData: sheetRows(),
        getRowId: (r) => r.id,
        editable: true,
        rowSelection: 'none',
        pasteMerges: true,
      });
      const text = 'Sales 2026\t\t\nLaptop\t120\t95';
      const html =
        '<table><tr><td colspan="3">Sales 2026</td></tr>' +
        '<tr><td>Laptop</td><td>120</td><td>95</td></tr></table>';
      s.button(bar, 'Paste a table with a merged title', () => {
        grid.setSelectedRange({ startRow: 0, endRow: 0, startCol: 0, endCol: 0 });
        grid.pasteText(text, html);
      });
      s.button(bar, 'Undo', () => grid.undo());
      grid.on('beforePaste', (e) => s.log(`beforePaste merges ${JSON.stringify(e.merges)}`));
    }),
};
