import type { Meta, StoryObj } from '@storybook/html-vite';
import type { ColumnDef } from 'gridnova';
import { argsWith, controlsFor, gridArgs, mergeControls } from '../../docs/controls';
import { makeTree, mount, params, type Row } from '../../support';

// The guide is tree-data.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Data/Tree data' };
export default meta;

const budget: ColumnDef<Row> = {
  field: 'budget',
  header: 'Budget',
  width: 140,
  type: 'number',
  numberFormat: { style: 'currency', currency: 'USD', maximumFractionDigits: 0 },
};

// the options on this page, as controls described from the core's comments
const tryControls = mergeControls(
  controlsFor('TreeDataOptions', ['defaultExpanded', 'aggregateParents'], {
    prefix: 'treeData.',
    category: 'treeData',
    args: { 'treeData.defaultExpanded': true },
  }),
  controlsFor('GridOptions', ['stickyGroupRows']),
  controlsFor('ColumnDef', ['rowDrag'], { prefix: 'name.', category: 'Team column' }),
);

export const TryIt: StoryObj = {
  name: 'Try it',
  ...tryControls,
  parameters: params(
    'Change the options in Controls. Budget sums its rows, so aggregateParents shows each team total on its parent; rowDrag puts a handle in the Team column.',
    [
      {
        'treeData.defaultExpanded': false,
        'treeData.aggregateParents': true,
        'name.rowDrag': true,
      },
    ],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        ...gridArgs(args),
        columns: [
          { field: 'name', header: 'Team', width: 240, tree: true, ...argsWith(args, 'name.') },
          { ...budget, aggregate: 'sum' },
        ],
        rowData: makeTree(),
        getRowId: (r) => r.id,
        treeData: argsWith(args, 'treeData.'),
      });
    }),
};

export const Basic: StoryObj = {
  parameters: params(
    'Nested rows from children arrays. The toggle is in the column with tree: true; Left and Right close and open a row.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: [{ field: 'name', header: 'Team', width: 240, tree: true }, budget],
        rowData: makeTree(),
        getRowId: (r) => r.id,
        treeData: { defaultExpanded: true },
      });
    }),
};

/** The same org chart as flat rows that name their parent. */
const flatRows: Row[] = [
  { id: 1, parentId: null, name: 'Company', budget: null },
  { id: 2, parentId: 1, name: 'Engineering', budget: null },
  { id: 3, parentId: 2, name: 'Platform', budget: 420000 },
  { id: 4, parentId: 2, name: 'Web', budget: 310000 },
  { id: 5, parentId: 2, name: 'Mobile', budget: 280000 },
  { id: 6, parentId: 1, name: 'Sales', budget: null },
  { id: 7, parentId: 6, name: 'APAC', budget: 190000 },
  { id: 8, parentId: 6, name: 'EMEA', budget: 220000 },
  { id: 9, parentId: 1, name: 'Finance', budget: 120000 },
];

export const FlatRows: StoryObj = {
  name: 'Flat rows with a parent id',
  parameters: params(
    'The rows are a flat list; treeData.parentIdField names the field that holds the parent id. defaultExpanded: 1 opens the first level only.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: [
          { field: 'name', header: 'Team', width: 240, tree: true },
          { field: 'parentId', header: 'Parent id', width: 110, type: 'number' },
          budget,
        ],
        rowData: flatRows,
        getRowId: (r) => r.id,
        treeData: { parentIdField: 'parentId', idField: 'id', defaultExpanded: 1 },
      });
    }),
};

export const FromCode: StoryObj = {
  name: 'Opening rows from code',
  parameters: params(
    'expandAll and collapseAll open and close every row; toggleNode opens one by id. The log shows rowToggled.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: [{ field: 'name', header: 'Team', width: 240, tree: true }, budget],
        rowData: makeTree(),
        getRowId: (r) => r.id,
        treeData: true,
      });
      s.button(bar, 'Expand all', () => grid.expandAll());
      s.button(bar, 'Collapse all', () => grid.collapseAll());
      s.button(bar, 'Open Company', () => grid.toggleNode('1', true));
      grid.on('rowToggled', (e) => s.log(`rowToggled ${e.node.id} expanded=${e.expanded}`));
    }),
};

export const MovingRows: StoryObj = {
  name: 'Moving rows',
  parameters: params(
    'Drag a row by its handle: a line shows where it goes; dropping on the middle of a row moves it inside. moveRows does it from code; Ctrl+Z undoes.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: [{ field: 'name', header: 'Team', width: 240, tree: true, rowDrag: true }, budget],
        rowData: makeTree(),
        getRowId: (r) => r.id,
        treeData: { defaultExpanded: true },
      });
      s.button(bar, 'Move Finance into Sales', () => grid.moveRows([9], 6, 'inside'));
      s.button(bar, 'Undo', () => grid.undo());
      grid.on('rowsMoved', (e) =>
        s.log(`rowsMoved ${e.nodes.map((n) => n.id).join(',')} ${e.position} ${e.target.id}`),
      );
    }),
};
