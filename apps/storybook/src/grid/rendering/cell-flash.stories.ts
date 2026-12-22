import type { Meta, StoryObj } from '@storybook/html-vite';
import type { ColumnDef } from 'gridnova';
import { argsWith, controlsFor, gridArgs, mergeControls } from '../../docs/controls';
import { money, mount, params, seeded, type Row } from '../../support';

// The guide is cell-flash.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Rendering/Cell flash' };
export default meta;

const SYMBOLS = ['ACME', 'BOLT', 'CRUX', 'DUNE', 'EMBR', 'FLUX', 'GALE', 'HALO', 'IRIS', 'JADE'];

const quotes = (): Row[] =>
  SYMBOLS.map((symbol, i) => ({ id: i + 1, symbol, price: 50 + i * 7.5, volume: 1000 + i * 90 }));

const quoteColumns: ColumnDef<Row>[] = [
  { field: 'symbol', header: 'Symbol', width: 110 },
  { field: 'price', header: 'Price', width: 110, type: 'number', numberFormat: money },
  { field: 'volume', header: 'Volume', width: 110, type: 'number' },
];

/** Moves the price and volume of a few random rows. */
function tick(rnd: () => number, rows: Row[]): Row[] {
  return rows
    .filter(() => rnd() < 0.4)
    .map((r) => {
      r.price = Math.max(1, Math.round((r.price + (rnd() - 0.5) * 4) * 100) / 100);
      r.volume = r.volume + Math.round(rnd() * 50);
      return { ...r };
    });
}

// the options on this page, as controls described from the core's comments
const tryControls = mergeControls(
  controlsFor('GridOptions', ['flashChanges', 'flashDuration'], {
    args: { flashChanges: true, flashDuration: 1000 },
  }),
  controlsFor('ColumnDef', ['flash'], { prefix: 'volume.', category: 'Volume column' }),
);

export const TryIt: StoryObj = {
  name: 'Try it',
  ...tryControls,
  parameters: params(
    'Change the options in Controls. The grid options apply to every column; flash on Volume overrides flashChanges for that column.',
    [{ flashChanges: false, 'volume.flash': true }],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const rows = quotes();
      const rnd = seeded(5);
      const grid = s.grid<Row>(
        {
          ...gridArgs(args),
          columns: quoteColumns.map((c) =>
            'field' in c && c.field === 'volume' ? { ...c, ...argsWith(args, 'volume.') } : c,
          ),
          rowData: rows.map((r) => ({ ...r })),
          getRowId: (r) => r.id,
        },
        { height: 380 },
      );
      s.every(1000, () => grid.applyTransaction({ update: tick(rnd, rows) }));
    }),
};

export const Basic: StoryObj = {
  parameters: params(
    'flashChanges: true. Prices move every second: a cell lights green when its number went up, red when it went down. Edit a cell: it flashes too.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const rows = quotes();
      const rnd = seeded(3);
      const grid = s.grid<Row>(
        {
          columns: quoteColumns,
          rowData: rows.map((r) => ({ ...r })),
          getRowId: (r) => r.id,
          flashChanges: true,
          editable: true,
        },
        { height: 380 },
      );
      s.every(1000, () => grid.applyTransaction({ update: tick(rnd, rows) }));
    }),
};

export const PerColumn: StoryObj = {
  name: 'Per column',
  parameters: params(
    "A column's flash overrides the grid's flashChanges: Volume has flash: false, so only Price lights up. flashDuration: 400 makes the flash short.",
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const rows = quotes();
      const rnd = seeded(9);
      const grid = s.grid<Row>(
        {
          columns: quoteColumns.map((c) =>
            'field' in c && c.field === 'volume' ? { ...c, flash: false } : c,
          ),
          rowData: rows.map((r) => ({ ...r })),
          getRowId: (r) => r.id,
          flashChanges: true,
          flashDuration: 400,
        },
        { height: 380 },
      );
      s.every(1000, () => grid.applyTransaction({ update: tick(rnd, rows) }));
    }),
};

export const OnDemand: StoryObj = {
  name: 'On demand',
  parameters: params(
    "Without flashChanges, flashCells lights up cells when you ask: one cell, a column, or every cell shown. applyTransaction's flash option flashes one push.",
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const rows = quotes();
      const rnd = seeded(4);
      const grid = s.grid<Row>(
        { columns: quoteColumns, rowData: rows.map((r) => ({ ...r })), getRowId: (r) => r.id },
        { height: 380 },
      );
      s.button(bar, 'ACME price', () => grid.flashCells({ rows: [1], columns: ['price'] }));
      s.button(bar, 'Volume column', () => grid.flashCells({ columns: ['volume'] }));
      s.button(bar, 'Everything', () => grid.flashCells());
      s.button(bar, 'Push with flash', () =>
        grid.applyTransaction({ update: tick(rnd, rows) }, { flash: true }),
      );
      s.button(bar, 'Push without', () => grid.applyTransaction({ update: tick(rnd, rows) }));
    }),
};
