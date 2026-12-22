import type { Meta, StoryObj } from '@storybook/html-vite';
import { controlsFor, gridArgs } from '../../docs/controls';
import { makeOrders, mount, orderColumns, params, type Row } from '../../support';

// The guide is find-replace.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Editing/Find & replace' };
export default meta;

// the options on this page, as controls described from the core's comments
const tryControls = controlsFor('GridOptions', ['findBar', 'editable'], {
  args: { editable: true },
});

export const TryIt: StoryObj = {
  name: 'Try it',
  ...tryControls,
  parameters: params(
    'Change the options in Controls, then click a cell and press Ctrl+F or Ctrl+H. Without findBar the keys go to the browser; the buttons still work. Without editable nothing is replaced.',
    [{ findBar: false, editable: false }],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        ...gridArgs(args),
        columns: orderColumns,
        rowData: makeOrders(300),
        getRowId: (r) => r.id,
      });
      s.button(bar, 'find("Phone")', () => s.log(`${grid.find('Phone').length} matches`));
      s.button(bar, 'Replace all with Mobile', () =>
        s.log(`${grid.replace('Mobile', { all: true })} replaced`),
      );
      s.button(bar, 'Undo', () => grid.undo());
    }),
};

export const Basic: StoryObj = {
  parameters: params(
    'Click a cell, then Ctrl+F to find or Ctrl+H to find and replace. Enter and Shift+Enter move between matches, Escape closes.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(300),
        getRowId: (r) => r.id,
        editable: true,
      });
      s.button(bar, 'Find "Phone"', () => grid.openFind('Phone'));
      s.button(bar, 'Find and replace', () => grid.openFind('', { replace: true }));
    }),
};

export const FromCode: StoryObj = {
  name: 'From code',
  parameters: params(
    'find() returns the matching cells and highlights them; findNext() moves through them; replace() changes the current match or all of them, as one undo step.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(300),
        getRowId: (r) => r.id,
        editable: true,
      });
      s.button(bar, 'find("Laptop")', () =>
        s.log(`${grid.find('Laptop', { wholeCell: true, matchCase: true }).length} matches`),
      );
      s.button(bar, 'Next', () => grid.findNext());
      s.button(bar, 'Previous', () => grid.findNext(-1));
      s.button(bar, 'Replace this with Notebook', () =>
        s.log(`${grid.replace('Notebook')} replaced`),
      );
      s.button(bar, 'Replace all with Notebook', () =>
        s.log(`${grid.replace('Notebook', { all: true })} replaced`),
      );
      s.button(bar, 'Undo', () => grid.undo());
    }),
};

export const Guard: StoryObj = {
  name: 'Limit replacements',
  parameters: params(
    'Replacements go through beforeCellValueChange with source "replace": here they are kept out of Customer. Read-only cells (Order) are never replaced.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        columns: orderColumns.map((c) =>
          'field' in c && c.field === 'code' ? { ...c, editable: false } : c,
        ),
        rowData: makeOrders(300),
        getRowId: (r) => r.id,
        editable: true,
      });
      grid.on('beforeCellValueChange', (e) => {
        if (e.source !== 'replace') return;
        const before = e.changes.length;
        e.changes = e.changes.filter((c) => c.colId !== 'customer');
        if (e.changes.length < before) s.log(`kept ${before - e.changes.length} Customer cell(s)`);
      });
    }),
};

export const Off: StoryObj = {
  name: 'Turn the bar off',
  parameters: params(
    'findBar: false: Ctrl+F and Ctrl+H are left to the browser. find() and replace() still work from code.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
        findBar: false,
      });
    }),
};
