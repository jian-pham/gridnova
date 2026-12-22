import type { Meta, StoryObj } from '@storybook/html-vite';
import { argsWith, controlsFor, mergeControls } from '../../docs/controls';
import { makeOrders, MONTHS, monthlyTrend, mount, params, type Row } from '../../support';

// The guide is renderers.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Rendering/Renderers' };
export default meta;

const TAGS = [
  { value: 'urgent', label: 'Urgent', color: '#dc2626' },
  { value: 'fragile', label: 'Fragile' },
  { value: 'cold', label: 'Cold chain' },
  { value: 'gift', label: 'Gift' },
  { value: 'bulk', label: 'Bulk' },
];
const PEOPLE = ['Mai Anh', 'Kenji Sato', 'Lena Vogel', 'Paul Martin', 'Linh Tran', 'Ana Ruiz'];
const HUES = ['#2563eb', '#16a34a', '#ea580c', '#9333ea', '#0891b2', '#ca8a04'];

/** A small picture drawn here, so the story makes no requests. */
function picture(i: number): string {
  const c = HUES[i % HUES.length]!;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" rx="6" fill="${c}"/><rect x="10" y="12" width="20" height="16" rx="2" fill="#fff" opacity=".85"/></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

const rows: Row[] = makeOrders(80).map((r, i) => ({
  ...r,
  labels: TAGS.filter((_, k) => (i + k) % 3 === 0).map((t) => t.value),
  rating: i % 6,
  done: (i * 15) % 105,
  picture: picture(i),
  owner: PEOPLE[i % PEOPLE.length],
  trend: monthlyTrend(r.id),
  change: monthlyTrend(r.id).map((v, m) => (m === 0 ? 0 : v - monthlyTrend(r.id)[m - 1]!)),
  margin: ((r.id * 37) % 140) - 40,
}));

// the options on this page, as controls described from the core's comments
const tryControls = mergeControls(
  controlsFor('TagsRendererOptions', ['max'], {
    prefix: 'tags.',
    category: 'Labels column (tags)',
    args: { 'tags.max': 2 },
  }),
  controlsFor('RatingOptions', ['max', 'allowHalf'], {
    prefix: 'rating.',
    category: 'Rating column (rating)',
    args: { 'rating.max': 5 },
  }),
  controlsFor('ProgressOptions', ['showValue'], {
    prefix: 'progress.',
    category: 'Done column (progress)',
  }),
  controlsFor('SparklineOptions', ['type', 'height'], {
    prefix: 'sparkline.',
    category: 'Trend column (sparkline)',
  }),
  controlsFor('DataBarOptions', ['showValue'], {
    prefix: 'dataBar.',
    category: 'Margin column (bar)',
  }),
);

export const TryIt: StoryObj = {
  name: 'Try it',
  ...tryControls,
  parameters: params(
    'Change the options in Controls: each group is the options object of one built-in renderer, on the column that uses it. Click a star to rate.',
    [{ 'sparkline.type': 'winloss', 'rating.allowHalf': true, 'dataBar.showValue': false }],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: [
          { field: 'code', header: 'Order', width: 110 },
          {
            field: 'labels',
            header: 'Labels',
            width: 200,
            type: 'select',
            options: TAGS,
            renderer: 'tags',
            tags: argsWith(args, 'tags.'),
          },
          {
            field: 'rating',
            header: 'Rating',
            width: 140,
            type: 'number',
            renderer: 'rating',
            editor: 'rating',
            editable: true,
            rating: argsWith(args, 'rating.'),
          },
          {
            field: 'done',
            header: 'Done',
            width: 130,
            type: 'number',
            renderer: 'progress',
            progress: argsWith(args, 'progress.'),
          },
          {
            field: 'trend',
            header: 'Trend',
            width: 150,
            renderer: 'sparkline',
            sparkline: { labels: MONTHS, ...argsWith(args, 'sparkline.') },
          },
          {
            field: 'margin',
            header: 'Margin',
            width: 140,
            type: 'number',
            renderer: 'bar',
            dataBar: argsWith(args, 'dataBar.'),
          },
        ],
        rowData: rows,
        getRowId: (r) => r.id,
      });
    }),
};

export const Basic: StoryObj = {
  parameters: params(
    "Tags, stars and a progress bar, each picked by name with renderer: 'tags', 'rating' and 'progress'. Their options sit on the column under the same name.",
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: [
          { field: 'code', header: 'Order', width: 120 },
          {
            field: 'labels',
            header: 'Labels',
            width: 220,
            type: 'select',
            options: TAGS,
            renderer: 'tags',
            tags: { max: 2 },
          },
          {
            field: 'rating',
            header: 'Rating',
            width: 130,
            type: 'number',
            renderer: 'rating',
            rating: { max: 5, readOnly: true },
          },
          {
            field: 'done',
            header: 'Done',
            width: 150,
            type: 'number',
            renderer: 'progress',
            progress: { min: 0, max: 100 },
          },
        ],
        rowData: rows,
        getRowId: (r) => r.id,
      });
    }),
};

export const ImageAndAvatar: StoryObj = {
  name: 'Image and avatar',
  parameters: params(
    "renderer: 'image' draws the URL in the cell; renderer: 'avatar' draws initials (or a picture from avatar.src) beside the name.",
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: [
          {
            field: 'picture',
            header: 'Picture',
            width: 80,
            renderer: 'image',
            image: { height: 26, radius: 4 },
          },
          { field: 'product', header: 'Product', width: 120 },
          {
            field: 'owner',
            header: 'Owner',
            width: 170,
            renderer: 'avatar',
            avatar: { size: 24, shape: 'circle' },
          },
          { field: 'customer', header: 'Customer', width: 150 },
        ],
        rowData: rows,
        getRowId: (r) => r.id,
        rowHeight: 36,
      });
    }),
};

export const Sparklines: StoryObj = {
  parameters: params(
    "renderer: 'sparkline' draws the numbers of an array: a line with markers, columns, and win/loss for the month-on-month change. Hover a point for its month.",
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: [
          { field: 'customer', header: 'Customer', width: 150 },
          {
            field: 'trend',
            header: 'Trend (line)',
            width: 160,
            renderer: 'sparkline',
            sparkline: { type: 'line', labels: MONTHS },
          },
          {
            colId: 'trendBars',
            field: 'trend',
            header: 'Trend (bars)',
            width: 160,
            renderer: 'sparkline',
            sparkline: { type: 'bar', labels: MONTHS },
          },
          {
            field: 'change',
            header: 'Change',
            width: 160,
            renderer: 'sparkline',
            sparkline: { type: 'winloss', labels: MONTHS },
          },
        ],
        rowData: rows,
        getRowId: (r) => r.id,
      });
    }),
};

export const DataBars: StoryObj = {
  name: 'Data bars',
  parameters: params(
    "renderer: 'bar' draws a bar behind the number, scaled over the column's values. Margin goes below zero, so its bars start from the middle.",
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: [
          { field: 'code', header: 'Order', width: 120 },
          { field: 'qty', header: 'Qty', width: 140, type: 'number', renderer: 'bar' },
          {
            field: 'margin',
            header: 'Margin',
            width: 160,
            type: 'number',
            renderer: 'bar',
            dataBar: { color: '#16a34a', negativeColor: '#dc2626' },
          },
          {
            colId: 'qtyBar',
            field: 'qty',
            header: 'Qty (bar only)',
            width: 140,
            type: 'number',
            renderer: 'bar',
            dataBar: { showValue: false },
          },
        ],
        rowData: rows,
        getRowId: (r) => r.id,
      });
    }),
};
