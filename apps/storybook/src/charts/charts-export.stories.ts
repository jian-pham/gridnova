import type { Meta, StoryObj } from '@storybook/html-vite';
import { mount, params } from '../support';
import { chartBox, REGIONS_RANGE, salesGrid } from './chart-data';

// The guide is charts-export.mdx; these are the demos it shows.
const meta: Meta = { title: 'Charts/Charts in export' };
export default meta;

export const Basic: StoryObj = {
  parameters: params(
    'The buttons download the rows with the chart: in Excel as a picture under the rows, in a PDF on a page after the table.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = salesGrid(s);
      const chart = grid.openChart({
        type: 'bar',
        title: 'Sales by region',
        range: REGIONS_RANGE,
        container: chartBox(s),
      });
      s.onCleanup(() => chart?.close());
      if (!chart) return;
      s.button(
        bar,
        'Excel with the chart',
        () => void grid.exportExcel({ fileName: 'sales', charts: [chart] }),
      );
      s.button(
        bar,
        'PDF with the chart',
        () => void grid.exportPdf({ fileName: 'sales', title: 'Sales', charts: [chart] }),
      );
    }),
};

export const Native: StoryObj = {
  name: 'Native Excel charts',
  parameters: params(
    "chartFormat: 'native' writes an Excel chart over the exported cells instead of a picture: change a number in Excel and the chart follows.",
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = salesGrid(s);
      const chart = grid.openChart({
        type: 'combo',
        range: { startRow: 0, endRow: 11, startCol: 0, endCol: 4 },
        series: { margin: { type: 'line', axis: 'secondary' } },
        container: chartBox(s),
      });
      s.onCleanup(() => chart?.close());
      if (!chart) return;
      s.button(
        bar,
        'Excel with a native chart',
        () => void grid.exportExcel({ fileName: 'sales', charts: [chart], chartFormat: 'native' }),
      );
      s.button(bar, 'getExcelBytes → log', () => {
        const bytes = grid.getExcelBytes({ charts: [chart], chartFormat: 'native' });
        s.log(`getExcelBytes: ${bytes.length} bytes`);
      });
    }),
};

export const Images: StoryObj = {
  name: 'SVG and PNG',
  parameters: params(
    "toSvg gives a standalone SVG document, toPng a PNG Blob. The ⤓ button in the chart's head downloads either.",
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = salesGrid(s);
      const chart = grid.openChart({
        type: 'pie',
        range: { startRow: 0, endRow: 11, startCol: 0, endCol: 1 },
        container: chartBox(s),
        format: { dataLabels: true },
      });
      s.onCleanup(() => chart?.close());
      if (!chart) return;
      s.button(bar, 'toSvg → log', () => s.log(`toSvg: ${chart.toSvg().length} characters`));
      s.button(
        bar,
        'toPng → log',
        () =>
          void chart.toPng(2).then(
            (blob) => s.log(`toPng: ${blob.size} bytes`),
            (e: unknown) => s.log(`toPng failed: ${String(e)}`),
          ),
      );
    }),
};
