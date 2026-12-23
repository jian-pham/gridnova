import type { Meta, StoryObj } from '@storybook/html-vite';
import { makeOrders, mount, orderColumns, params, type Row } from '../../support';

// The guide is styling.mdx; these are the demos it shows.
const NAMES = [
  '--gn-accent',
  '--gn-header-bg',
  '--gn-font-size',
  '--gn-focus-border',
  '--gn-range-border',
];

const meta: Meta = { title: 'Data Grid/Appearance/Styling' };
export default meta;

export const Basic: StoryObj = {
  name: 'Custom properties',
  parameters: params(
    'The theme is CSS custom properties on the root. The buttons set --gn-accent, --gn-header-bg, --gn-font-size and the focus and range outlines on this grid only.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
      });
      const root = grid.elements.root;
      const set = (vars: Record<string, string>) => {
        for (const [name, value] of Object.entries(vars)) root.style.setProperty(name, value);
      };
      s.button(bar, 'Teal', () => set({ '--gn-accent': '#0f766e', '--gn-header-bg': '#f0fdfa' }));
      s.button(bar, 'Large text', () => set({ '--gn-font-size': '16px' }));
      s.button(bar, 'Thick outlines', () =>
        set({
          '--gn-focus-border': '2px solid #0f766e',
          '--gn-range-border': '1px dashed #0f766e',
        }),
      );
      s.button(bar, 'Reset', () => {
        for (const name of NAMES) root.style.removeProperty(name);
      });
    }),
};

/** A stylesheet of the story's own, removed with the story. */
function styleSheet(root: HTMLElement, css: string): void {
  const el = document.createElement('style');
  el.textContent = css;
  root.appendChild(el);
}

export const Parts: StoryObj = {
  name: 'Styling the parts',
  parameters: params(
    "Every part has a gn- class. This page's CSS, scoped to the grid's id, makes the headers bold and uppercase, colors the odd rows and one column through data-col-id, and rounds the menus.",
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      styleSheet(
        s.root,
        `#styled-orders .gn-header-cell { font-weight: 700; text-transform: uppercase; }
#styled-orders .gn-row-odd { background: var(--gn-bg-alt); }
#styled-orders .gn-cell[data-col-id="price"] { font-variant-numeric: tabular-nums; color: light-dark(#0f766e, #2dd4bf); }
#styled-orders .gn-menu { border-radius: 8px; }`,
      );
      s.grid<Row>({
        id: 'styled-orders',
        columns: orderColumns,
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
      });
    }),
};

export const DataClasses: StoryObj = {
  name: 'Classes from the data',
  parameters: params(
    'rowClass marks cancelled orders, cellClass colors large quantities, cellStyle makes VIP customers italic and headerClass marks the Qty header.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      styleSheet(
        s.root,
        `#classed-orders .is-cancelled { text-decoration: line-through; opacity: 0.75; }
#classed-orders .is-large { font-weight: 700; color: light-dark(#92400e, #fbbf24); }
#classed-orders .is-key { color: light-dark(#92400e, #fbbf24); }`,
      );
      s.grid<Row>({
        id: 'classed-orders',
        columns: orderColumns.map((c) => {
          if (!('field' in c)) return c;
          if (c.field === 'qty')
            return {
              ...c,
              headerClass: 'is-key',
              cellClass: (p) => (Number(p.value) > 15 ? 'is-large' : undefined),
            };
          if (c.field === 'customer')
            return { ...c, cellStyle: (p) => (p.row.vip ? { fontStyle: 'italic' } : undefined) };
          return c;
        }),
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
        rowClass: (node) => (node.data?.status === 'cancelled' ? 'is-cancelled' : undefined),
      });
    }),
};
