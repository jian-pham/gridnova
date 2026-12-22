import type { Meta, StoryObj } from '@storybook/html-vite';
import type { ColumnDef } from 'gridnova';
import { fakeTreeServer, folderChildren, type FolderRow } from '../../fake-server';
import { delay, mount, params } from '../../support';

// The guide is lazy-tree.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Data/Lazy tree children' };
export default meta;

const columns: ColumnDef<FolderRow>[] = [
  { field: 'name', header: 'Name', width: 280, tree: true },
  { field: 'kind', header: 'Kind', width: 90 },
  { field: 'size', header: 'Size (kB)', width: 110, type: 'number' },
];

export const Basic: StoryObj = {
  parameters: params(
    'Only the top folders are in rowData. Opening a folder calls treeData.getChildren; a loading row shows until it answers. isParent says which rows get a toggle.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<FolderRow>({
        columns,
        rowData: folderChildren(null),
        getRowId: (r) => r.id,
        treeData: {
          isParent: (r) => r.hasChildren,
          getChildren: async (parent, { signal }) => {
            s.log(`getChildren ${parent.id}`);
            await delay(500, signal);
            return folderChildren(parent.id);
          },
        },
      });
      grid.on('childrenLoaded', (e) => s.log(`childrenLoaded ${e.node.id}: ${e.children.length}`));
    }),
};

export const Errors: StoryObj = {
  name: 'Errors and retry',
  parameters: params(
    'Folder B fails the first time: its error row has a Retry button (Enter on the row does the same). "Refresh Folder A" loads its children again.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const failed = new Set<string>();
      const grid = s.grid<FolderRow>({
        columns,
        rowData: folderChildren(null),
        getRowId: (r) => r.id,
        treeData: {
          isParent: (r) => r.hasChildren,
          getChildren: async (parent, { signal }) => {
            await delay(400, signal);
            if (parent.id === 'Folder B' && !failed.has(parent.id)) {
              failed.add(parent.id);
              throw new Error('Server unavailable');
            }
            return folderChildren(parent.id);
          },
        },
      });
      s.button(bar, 'Refresh Folder A', () => grid.refreshChildren('Folder A'));
      grid.on('childrenLoaded', (e) => s.log(`childrenLoaded ${e.node.id}: ${e.children.length}`));
      grid.on('childrenLoadError', (e) =>
        s.log(`childrenLoadError ${e.node.id}: ${String(e.error)}`),
      );
    }),
};

export const ExpandAll: StoryObj = {
  name: 'Expand all',
  parameters: params(
    'expandAll opens every row isParent says can open, and loads its children; rows that arrive later open too, until collapseAll. In memory that loads the whole tree, one request per folder.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      let requests = 0;
      const grid = s.grid<FolderRow>({
        columns,
        rowData: folderChildren(null),
        getRowId: (r) => r.id,
        treeData: {
          isParent: (r) => r.hasChildren,
          getChildren: async (parent, { signal }) => {
            await delay(150, signal);
            s.log(`request ${++requests}: ${parent.id}`);
            return folderChildren(parent.id);
          },
        },
      });
      s.button(bar, 'Expand all', () => grid.expandAll());
      s.button(bar, 'Collapse all', () => grid.collapseAll());
    }),
};

export const FromDataSource: StoryObj = {
  name: 'From a data source',
  parameters: params(
    "With a dataSource and treeData.isParent, each open row's children load in blocks, with parentId set to the row's id. The log shows each request.",
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const grid = s.grid<FolderRow>({
        columns,
        getRowId: (r) => r.id,
        treeData: { isParent: (r) => r.hasChildren },
        dataSource: fakeTreeServer({
          latency: 400,
          onRequest: (p) =>
            s.log(`getRows parentId=${p.parentId ?? '(top)'} rows ${p.startRow}–${p.endRow}`),
        }),
      });
      grid.on('rowsLoaded', (e) => s.log(`rowsLoaded ${e.parentId ?? '(top)'}: ${e.rowCount}`));
    }),
};
