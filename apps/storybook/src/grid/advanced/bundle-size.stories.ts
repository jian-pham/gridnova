import type { Meta, StoryObj } from '@storybook/html-vite';
import { allModules, excelModule, pdfModule } from 'gridnova';
import { makeOrders, mount, orderColumns, params, type Row } from '../../support';

// The guide is bundle-size.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Advanced/Bundle size & the lite entry' };
export default meta;

export const Basic: StoryObj = {
  name: 'Modules of a grid',
  parameters: params(
    'Storybook imports gridnova, which registers every module (allModules); the log lists them. With gridnova/lite the app passes the heavy ones in modules, as this grid does with excelModule and pdfModule (here they are already registered, so passing them changes nothing).',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
        modules: [excelModule, pdfModule],
      });
      s.log(`${allModules.length} modules: ${allModules.map((m) => m.name).join(', ')}`);
      s.button(bar, 'Excel', () => {
        void grid.exportExcel({ fileName: 'orders' });
      });
      s.button(bar, 'PDF', () => {
        void grid.exportPdf({ fileName: 'orders' });
      });
    }),
};
