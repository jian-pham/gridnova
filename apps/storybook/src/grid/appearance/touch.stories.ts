import type { Meta, StoryObj } from '@storybook/html-vite';
import { makeOrders, mount, orderColumns, params, type Row } from '../../support';

// The guide is touch.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Appearance/Touch' };
export default meta;

export const Basic: StoryObj = {
  parameters: params(
    "On a touch screen (or with touch emulation in the browser's developer tools): drag to scroll, tap to focus, double tap to edit, long press then drag to select a range, long press in place for the menu. A long press on a header then a drag moves the column.",
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(300),
        getRowId: (r) => r.id,
        editable: true,
      });
      grid.on('cellContextMenu', (e) => s.log(`cellContextMenu on ${String(e.value)}`));
    }),
};

export const NativeControls: StoryObj = {
  name: "The phone's own pickers",
  parameters: params(
    "nativeControls: \"touch\" uses the browser's own <select> on touch screens, where the phone's picker is easier; with a mouse the grid's themed drop-downs stay. Edit Region or Status.",
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
        editable: true,
        nativeControls: 'touch',
      });
    }),
};
