import type { Meta, StoryObj } from '@storybook/html-vite';
import { makeOrders, mount, orderColumns, params, type Row } from '../../support';

// The guide is accessibility.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Appearance/Accessibility' };
export default meta;

export const Basic: StoryObj = {
  parameters: params(
    'The grid follows the ARIA grid pattern. ariaLabel names it; the log lists the ARIA attributes of the grid element (the scroller, which holds the keyboard focus).',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(500),
        getRowId: (r) => r.id,
        ariaLabel: 'Orders',
      });
      const el = grid.elements.scroller;
      const aria = [...el.attributes]
        .filter((a) => a.name === 'role' || a.name.startsWith('aria-'))
        .map((a) => `${a.name}="${a.value}"`);
      s.log(`scroller: ${aria.join(' ')}`);
    }),
};

export const Announcements: StoryObj = {
  parameters: params(
    'A polite live region reads out what a change did. The buttons sort, filter and group; the log shows what a screen reader hears.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(500),
        getRowId: (r) => r.id,
        ariaLabel: 'Orders',
      });
      const live = grid.elements.root.querySelector('.gn-live');
      const read = () => setTimeout(() => s.log(`announced: "${live?.textContent ?? ''}"`), 400);
      s.button(bar, 'Sort by Price ↓', () => {
        grid.setSortModel([{ colId: 'price', dir: 'desc' }]);
        read();
      });
      s.button(bar, 'Filter Qty > 10', () => {
        grid.setFilterModel({ qty: { op: 'gt', value: 10 } });
        read();
      });
      s.button(bar, 'Group by Region', () => {
        grid.setGroupBy(['region']);
        read();
      });
    }),
};

export const Silent: StoryObj = {
  name: 'Announcements off',
  parameters: params(
    'announcements: false keeps the live region silent, for an app that announces changes itself.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
        ariaLabel: 'Orders',
        announcements: false,
      });
    }),
};

export const Tree: StoryObj = {
  name: 'Groups as a treegrid',
  parameters: params(
    "With grouping or tree data the grid is a treegrid: group rows carry aria-level and aria-expanded. The log lists the first group row's attributes.",
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
        ariaLabel: 'Orders by region',
        groupBy: ['region'],
      });
      s.log(`role="${grid.elements.scroller.getAttribute('role')}"`);
      const row = grid.elements.root.querySelector('.gn-row-group');
      if (row)
        s.log(
          [...row.attributes]
            .filter((a) => a.name.startsWith('aria-') || a.name === 'role')
            .map((a) => `${a.name}="${a.value}"`)
            .join(' '),
        );
    }),
};
