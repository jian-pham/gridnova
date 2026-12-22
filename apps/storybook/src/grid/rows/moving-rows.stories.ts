import type { Meta, StoryObj } from '@storybook/html-vite';
import { argsWith, controlsFor, gridArgs, mergeControls } from '../../docs/controls';
import { makeOrders, makeTree, mount, params, type Row } from '../../support';

// The guide is moving-rows.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Rows/Moving rows' };
export default meta;

const TASKS = [
  'Book the vessel',
  'Collect the cargo',
  'Customs declaration',
  'Load the container',
  'Send the bill of lading',
  'Issue the invoice',
  'Close the file',
];

const taskRows = (): Row[] =>
  TASKS.map((title, i) => ({ id: i + 1, title, owner: ['An', 'Binh', 'Chi'][i % 3] }));

// the options on this page, as controls described from the core's comments
const tryControls = mergeControls(
  controlsFor('GridOptions', ['animateRows'], { args: { animateRows: true } }),
  controlsFor('ColumnDef', ['rowDrag'], {
    prefix: 'title.',
    category: 'Task column',
    args: { 'title.rowDrag': true },
  }),
);

export const TryIt: StoryObj = {
  name: 'Try it',
  ...tryControls,
  parameters: params(
    'Change the options in Controls. With rowDrag on, drag a row by its handle in Task, or press Alt+Shift+Up / Down on a Task cell; with animateRows the rows slide. The log shows rowsMoved.',
    [{ animateRows: false, 'title.rowDrag': false }],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        ...gridArgs(args),
        columns: [
          { field: 'title', header: 'Task', width: 260, ...argsWith(args, 'title.') },
          { field: 'owner', header: 'Owner', width: 120 },
        ],
        rowData: taskRows(),
        getRowId: (r) => r.id,
      });
      grid.on('rowsMoved', (e) =>
        s.log(`rowsMoved ${e.nodes.map((n) => n.id).join(', ')} ${e.position} ${e.target.id}`),
      );
    }),
};

export const Basic: StoryObj = {
  parameters: params(
    'Drag a row by the handle in Task: a line shows where it goes. Esc cancels. Ctrl+Z undoes a move. With the focus on a Task cell, Alt+Shift+Up / Down move the row from the keyboard.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        columns: [
          { field: 'title', header: 'Task', width: 260, rowDrag: true },
          { field: 'owner', header: 'Owner', width: 120 },
        ],
        rowData: taskRows(),
        getRowId: (r) => r.id,
      });
      grid.on('rowsMoved', (e) =>
        s.log(`rowsMoved ${e.nodes.map((n) => n.id).join(', ')} ${e.position} ${e.target.id}`),
      );
    }),
};

export const Tree: StoryObj = {
  name: 'Into a tree',
  parameters: params(
    'With tree data, drop a row on the middle of another row to move it inside, as its last child; drop near an edge to place it before or after. The label at the pointer says where it goes; a row cannot go inside itself.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<Row>({
        columns: [
          { field: 'name', header: 'Team', width: 260, tree: true, rowDrag: true },
          { field: 'budget', header: 'Budget', width: 140, type: 'number' },
        ],
        rowData: makeTree(),
        getRowId: (r) => r.id,
        treeData: { defaultExpanded: true },
      });
      grid.on('rowsMoved', (e) =>
        s.log(
          `rowsMoved ${e.nodes.map((n) => n.data.name).join(', ')} ${e.position} ${e.target.data.name}`,
        ),
      );
    }),
};

export const FromCode: StoryObj = {
  name: 'From code and refusing a move',
  parameters: params(
    'moveRows moves rows before, after or inside a row. beforeRowMove is cancelable: here nothing may move after "Close the file", which stays last.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: [
          { field: 'title', header: 'Task', width: 260, rowDrag: true },
          { field: 'owner', header: 'Owner', width: 120 },
        ],
        rowData: taskRows(),
        getRowId: (r) => r.id,
      });
      s.button(bar, 'Invoice to the top', () => grid.moveRows([6], 1, 'before'));
      s.button(bar, 'Customs after loading', () => grid.moveRows([3], 4, 'after'));
      s.button(bar, 'Try: after the last', () => grid.moveRows([1], 7, 'after'));
      grid.on('beforeRowMove', (e) => {
        if (e.target.id === '7' && e.position === 'after') {
          e.cancel();
          s.log('beforeRowMove: nothing goes after "Close the file"');
        }
      });
      grid.on('rowsMoved', (e) => s.log(`rowsMoved ${e.nodes.map((n) => n.id).join(', ')}`));
    }),
};

export const ToAnotherGrid: StoryObj = {
  name: 'To another grid',
  parameters: params(
    'Drag orders by their handle from Backlog to Plan and back. They move: the target adds them, the source deletes them (struck through until saved). The log shows rowsAdded.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const cols = s.columns();
      const columns = [
        { field: 'code', header: 'Order', width: 140, rowDrag: true },
        { field: 'customer', header: 'Customer', width: 150 },
        { field: 'qty', header: 'Qty', width: 80, type: 'number' as const },
      ];
      const backlog = s.grid<Row>(
        { columns, rowData: makeOrders(20), getRowId: (r) => r.id },
        { parent: cols, height: 360 },
      );
      const plan = s.grid<Row>(
        { columns, rowData: [], getRowId: (r) => r.id },
        { parent: cols, height: 360 },
      );
      s.onCleanup(backlog.addRowDropTarget(plan));
      s.onCleanup(plan.addRowDropTarget(backlog));
      plan.on('rowsAdded', (e) =>
        s.log(`plan: added ${e.nodes.map((n) => n.data.code).join(', ')}`),
      );
      backlog.on('rowsAdded', (e) =>
        s.log(`backlog: added ${e.nodes.map((n) => n.data.code).join(', ')}`),
      );
    }),
};
