import type { Meta, StoryObj } from '@storybook/html-vite';
import { argsWith, controlsFor, mergeControls } from '../../docs/controls';
import { makeOrders, mount, orderColumns, params, type Row } from '../../support';

// The guide is side-panel.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Layout/Side panel' };
export default meta;

const rows = makeOrders(300);

// the options on this page, as controls described from the core's comments
const tryControls = mergeControls(
  controlsFor('GridOptions', ['sidePanel'], { args: { sidePanel: true } }),
  controlsFor('SidePanelOptions', ['open', 'width'], {
    prefix: 'sidePanel.',
    category: 'SidePanelOptions',
    args: { 'sidePanel.open': 'columns', 'sidePanel.width': 260 },
  }),
);
// `open` is a `SidePanelName`: a select of the panels this demo has
tryControls.argTypes['sidePanel.open'] = {
  ...tryControls.argTypes['sidePanel.open'],
  control: { type: 'select' },
  options: ['none', 'columns', 'filters'],
};

export const TryIt: StoryObj = {
  name: 'Try it',
  ...tryControls,
  parameters: params(
    'Change the options in Controls: sidePanel turns the tabs on, open picks the panel open at start, width sets its width.',
    [{ sidePanel: false }, { 'sidePanel.open': 'none', 'sidePanel.width': 340 }],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const { open, width } = argsWith(args, 'sidePanel.');
      s.grid<Row>({
        columns: orderColumns,
        rowData: rows,
        getRowId: (r) => r.id,
        sidePanel: args.sidePanel
          ? {
              ...(open && open !== 'none' ? { open: open as 'columns' | 'filters' } : {}),
              ...(typeof width === 'number' ? { width } : {}),
            }
          : false,
      });
    }),
};

export const Basic: StoryObj = {
  parameters: params(
    'sidePanel: true puts Columns and Filters tabs at the right edge. Open Columns to show, hide, reorder or group by a column; open Filters to filter one.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: orderColumns,
        rowData: rows,
        getRowId: (r) => r.id,
        sidePanel: true,
      });
    }),
};

export const Options: StoryObj = {
  parameters: params(
    'Only the Columns panel, open at start, 300 px wide. The grid gets narrower while a panel is open.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: orderColumns,
        rowData: rows,
        getRowId: (r) => r.id,
        sidePanel: { panels: ['columns'], open: 'columns', width: 300 },
      });
    }),
};

export const PivotPanel: StoryObj = {
  name: 'Pivot panel',
  parameters: params(
    "Adding 'pivot' to panels gives a third tab: a Pivot mode box, the pivot's rows, columns and values, and every field to add to them.",
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: orderColumns,
        rowData: rows,
        getRowId: (r) => r.id,
        sidePanel: { panels: ['columns', 'filters', 'pivot'], open: 'pivot' },
      });
    }),
};

export const FromCode: StoryObj = {
  name: 'From code',
  parameters: params('openSidePanel opens a panel by name; closeSidePanel closes it.'),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: rows,
        getRowId: (r) => r.id,
        sidePanel: true,
      });
      s.button(bar, 'Columns', () => grid.openSidePanel('columns'));
      s.button(bar, 'Filters', () => grid.openSidePanel('filters'));
      s.button(bar, 'Close', () => grid.closeSidePanel());
    }),
};
