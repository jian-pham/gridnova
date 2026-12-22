import type { Meta, StoryObj } from '@storybook/html-vite';
import { mount, params } from '../support';
import { chartBox, REGIONS_RANGE, salesGrid } from './chart-data';

// The guide is keyboard.mdx; these are the demos it shows.
const meta: Meta = { title: 'Charts/Keyboard & accessibility' };
export default meta;

export const Basic: StoryObj = {
  parameters: params(
    'Tab to the plot, then use the arrow keys: Left / Right along a series, Up / Down across the series of a month. Each mark is outlined and read out. Enter filters the grid to the month; Enter again clears it.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const grid = salesGrid(s);
      const chart = grid.openChart({
        type: 'line',
        range: REGIONS_RANGE,
        container: chartBox(s),
        crossFilter: true,
      });
      s.onCleanup(() => chart?.close());
    }),
};

export const Heatmap: StoryObj = {
  name: 'Heatmap',
  parameters: params(
    'In a heatmap the categories are rows, so the keys turn round: Up / Down go down the months of a region, Left / Right across the regions of a month.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const grid = salesGrid(s);
      const chart = grid.openChart({
        type: 'heatmap',
        range: REGIONS_RANGE,
        container: chartBox(s, 420),
      });
      s.onCleanup(() => chart?.close());
    }),
};

export const Slices: StoryObj = {
  name: 'Marks without a series',
  parameters: params(
    'Pie slices (and tiles, waterfall steps, bins, boxes) go in drawing order with any arrow key; Home and End go to the first and last.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const grid = salesGrid(s);
      const chart = grid.openChart({
        type: 'pie',
        range: { startRow: 0, endRow: 11, startCol: 0, endCol: 1 },
        container: chartBox(s),
      });
      s.onCleanup(() => chart?.close());
    }),
};
