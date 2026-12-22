import type { Meta, StoryObj } from '@storybook/html-vite';
import { controlsFor, gridArgs } from '../../docs/controls';
import { makeOrders, mount, orderColumns, params, type Row } from '../../support';

// The guide is themes.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Appearance/Themes & presets' };
export default meta;

// the options on this page, as controls described from the core's comments; `theme` is a
// string, offered here as a pick of the shipped classes
const THEMES = [
  '',
  'gn-theme-dark',
  'gn-theme-striped',
  'gn-theme-borderless',
  'gn-theme-ledger',
  'gn-theme-ledger gn-theme-dark',
  'gn-theme-paper',
  'gn-theme-paper gn-theme-striped',
  'gn-theme-ticker',
  'gn-theme-ticker gn-theme-dark',
];
const tryControls = controlsFor('GridOptions', ['theme', 'density', 'rowHeight', 'headerHeight'], {
  args: { theme: 'gn-theme-ledger' },
});
tryControls.argTypes.theme = {
  ...tryControls.argTypes.theme,
  control: { type: 'select' },
  options: THEMES,
};

export const TryIt: StoryObj = {
  name: 'Try it',
  ...tryControls,
  parameters: params(
    'Pick a theme class in Controls: the variants, the presets and their dark variants. Density and the heights are options, not CSS: try Ticker with density compact.',
    [{ theme: 'gn-theme-ticker gn-theme-dark', density: 'compact' }, { theme: 'gn-theme-paper' }],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        ...gridArgs(args),
        theme: (args.theme as string) || undefined,
        columns: orderColumns,
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
        toolbar: true,
        statusBar: true,
      });
    }),
};

export const Basic: StoryObj = {
  parameters: params(
    'The default theme. The Grid theme picker in the Storybook toolbar puts the built-in variants and the presets on every grid of every story.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({ columns: orderColumns, rowData: makeOrders(100), getRowId: (r) => r.id });
    }),
};

export const Variants: StoryObj = {
  name: 'Built-in variants',
  parameters: params(
    'gn-theme-dark, gn-theme-striped and gn-theme-borderless come with gridnova/style.css and combine in theme, separated by spaces.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const cols = s.columns();
      for (const theme of [
        'gn-theme-striped',
        'gn-theme-borderless',
        'gn-theme-dark gn-theme-striped',
      ])
        s.grid<Row>(
          {
            columns: orderColumns.slice(0, 4),
            rowData: makeOrders(30),
            getRowId: (r) => r.id,
            theme,
            ariaLabel: theme,
          },
          { parent: cols, height: 260 },
        );
    }),
};

export const Presets: StoryObj = {
  name: 'Presets',
  parameters: params(
    'Ledger, Paper and Ticker: complete themes, each a class plus its own stylesheet from gridnova/themes/*.css. Paper is shown with rowHeight 40, Ticker with density compact.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const cols = s.columns();
      const base = {
        columns: orderColumns.slice(0, 5),
        rowData: makeOrders(30),
        getRowId: (r: Row) => r.id,
      };
      s.grid<Row>(
        { ...base, theme: 'gn-theme-ledger', ariaLabel: 'Ledger' },
        { parent: cols, height: 280 },
      );
      s.grid<Row>(
        { ...base, theme: 'gn-theme-paper', rowHeight: 40, headerHeight: 44, ariaLabel: 'Paper' },
        { parent: cols, height: 280 },
      );
      s.grid<Row>(
        { ...base, theme: 'gn-theme-ticker', density: 'compact', ariaLabel: 'Ticker' },
        { parent: cols, height: 280 },
      );
    }),
};

export const DarkPresets: StoryObj = {
  name: 'Dark presets',
  parameters: params('Each preset has a dark variant: its class plus gn-theme-dark.'),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const cols = s.columns();
      for (const preset of ['ledger', 'paper', 'ticker'])
        s.grid<Row>(
          {
            columns: orderColumns.slice(0, 5),
            rowData: makeOrders(30),
            getRowId: (r) => r.id,
            theme: `gn-theme-${preset} gn-theme-dark`,
            ariaLabel: `${preset} dark`,
          },
          { parent: cols, height: 280 },
        );
    }),
};
