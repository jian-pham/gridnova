import type { Meta, StoryObj } from '@storybook/html-vite';
import type { TransactionResult } from 'gridnova';
import { argsWith, controlsFor, gridArgs, mergeControls } from '../../docs/controls';
import { makeOrders, mount, orderColumns, params, seeded, type Row } from '../../support';

// The guide is transactions.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Data/Transactions' };
export default meta;

const report = (r: TransactionResult<Row>) =>
  `added ${r.added.length}, updated ${r.updated.length}, removed ${r.removed.length}, not found ${r.notFound.length}`;

// the options on this page, as controls described from the core's comments
const tryControls = mergeControls(
  controlsFor('GridOptions', ['flashChanges', 'flashDuration'], {
    args: { flashChanges: true, flashDuration: 1000 },
  }),
  controlsFor('ColumnDef', ['flash'], { prefix: 'price.', category: 'Price column' }),
);

export const TryIt: StoryObj = {
  name: 'Try it',
  ...tryControls,
  parameters: params(
    'Change the options in Controls. price.flash turns flashing on or off for the Price column only, whatever flashChanges says.',
    [{ flashChanges: false, 'price.flash': true }],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        ...gridArgs(args),
        columns: orderColumns.map((c) =>
          'field' in c && c.field === 'price' ? { ...c, ...argsWith(args, 'price.') } : c,
        ),
        rowData: makeOrders(1000),
        getRowId: (r) => r.id,
      });
      const rnd = seeded(11);
      s.every(500, () => {
        const update = Array.from({ length: 6 }, () => {
          const id = 1 + Math.floor(rnd() * 30);
          const price = Number(grid.getValue(id, 'price')) || 100;
          return { id, price: Math.round(price * (0.95 + rnd() * 0.1) * 100) / 100 };
        });
        grid.applyTransaction({ update });
      });
    }),
};

export const Basic: StoryObj = {
  parameters: params(
    "Each button applies a transaction, as a server push would: the rows change without becoming the user's changes (no row state, no undo step). The log shows the result.",
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
        statusColumn: true,
      });
      const rnd = seeded(3);
      let next = 1000;
      s.button(bar, 'Add a row on top', () =>
        s.log(
          report(
            grid.applyTransaction(
              {
                add: [
                  {
                    id: next,
                    code: `SO-${next++}`,
                    customer: 'Pushed Co.',
                    region: 'North',
                    qty: 3,
                  },
                ],
                addIndex: 0,
              },
              { flash: true },
            ),
          ),
        ),
      );
      s.button(bar, 'Update qty of rows 1–5', () =>
        s.log(
          report(
            grid.applyTransaction(
              { update: [1, 2, 3, 4, 5].map((id) => ({ id, qty: 1 + Math.floor(rnd() * 50) })) },
              { flash: true },
            ),
          ),
        ),
      );
      s.button(bar, 'Remove row 6', () => s.log(report(grid.applyTransaction({ remove: [6] }))));
      s.button(bar, 'Update an unknown id', () =>
        s.log(report(grid.applyTransaction({ update: [{ id: 99999, qty: 1 }] }))),
      );
    }),
};

export const Conflicts: StoryObj = {
  name: 'Conflicts with unsaved edits',
  parameters: params(
    'Edit the Qty of row 1, then press "Server changes qty of row 1": the cell keeps your value and is marked as a conflict; its tooltip shows the server\'s. Fields you did not change take the server value.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(50),
        getRowId: (r) => r.id,
        editable: true,
        statusColumn: true,
      });
      let qty = 500;
      s.button(bar, 'Server changes qty of row 1', () =>
        grid.applyTransaction({ update: [{ id: 1, qty: qty++ }] }, { flash: true }),
      );
      s.button(bar, 'Server changes price of row 1', () =>
        grid.applyTransaction({ update: [{ id: 1, price: 999.99 }] }, { flash: true }),
      );
      s.button(bar, 'Revert my changes', () => grid.revertChanges());
      grid.on('cellConflict', (e) =>
        s.log(
          `cellConflict row ${e.node.id} ${e.colId}: yours ${e.localValue}, server ${e.serverValue}`,
        ),
      );
    }),
};

export const Streaming: StoryObj<{ live: boolean }> = {
  name: 'A stream of updates',
  args: { live: true },
  parameters: params(
    'Six prices change every 500 ms through applyTransaction; flashChanges lights the cells green or red. Sort by Price: only the changed rows move.',
    [{ live: false }],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(1000),
        getRowId: (r) => r.id,
        flashChanges: true,
      });
      const rnd = seeded(11);
      let pushes = 0;
      grid.on('transactionApplied', (e) => {
        if (++pushes % 10 === 0) s.log(`${pushes} pushes; last updated ${e.updated.length} rows`);
      });
      if (!args.live) return;
      s.every(500, () => {
        const update = Array.from({ length: 6 }, () => {
          const id = 1 + Math.floor(rnd() * 30);
          const price = Number(grid.getValue(id, 'price')) || 100;
          return { id, price: Math.round(price * (0.95 + rnd() * 0.1) * 100) / 100 };
        });
        grid.applyTransaction({ update });
      });
    }),
};
