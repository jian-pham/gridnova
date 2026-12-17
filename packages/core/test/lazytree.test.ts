import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type DataSourceParams, type Grid, type GridOptions } from '../src';

interface Row {
  id: string;
  name: string;
  kids?: boolean;
  children?: Row[];
}

let host: HTMLElement;
let grid: Grid<Row>;

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

/** A pretend server: every row with `kids` has three children. */
function childrenOf(parent: Row): Row[] {
  return [1, 2, 3].map((i) => ({
    id: `${parent.id}.${i}`,
    name: `${parent.name} ${i}`,
    kids: i === 1,
  }));
}

function make(options: Partial<GridOptions<Row>> = {}): Grid<Row> {
  host = document.createElement('div');
  document.body.appendChild(host);
  return createGrid<Row>(host, {
    columns: [{ field: 'name', tree: true }],
    rowData: [
      { id: 'a', name: 'A', kids: true },
      { id: 'b', name: 'B' },
    ],
    getRowId: (r) => r.id,
    ...options,
  });
}

afterEach(() => {
  grid?.destroy();
  host?.remove();
});

const shown = () =>
  Array.from({ length: grid.getDisplayedRowCount() }, (_, i) => grid.getNodeAt(i)!).map((n) =>
    n.loading ? (n.parent?.childrenState === 'error' ? '!error' : '…') : n.id,
  );
const toggles = () =>
  [...host.querySelectorAll<HTMLElement>('.gn-pane-center .gn-row')].map(
    (r) => !!r.querySelector('.gn-toggle:not(.gn-toggle-leaf)'),
  );

describe('lazy tree children (getChildren)', () => {
  it('loads children when a parent opens, with a loading row meanwhile', async () => {
    const asked: string[] = [];
    let release!: () => void;
    grid = make({
      treeData: {
        isParent: (r) => !!r.kids,
        getChildren: async (parent) => {
          asked.push(parent.id);
          await new Promise<void>((r) => (release = r));
          return childrenOf(parent);
        },
      },
    });
    expect(toggles()).toEqual([true, false]);
    const events: string[] = [];
    grid.on('childrenLoaded', (e) => events.push(`${e.node.id}:${e.children.length}`));
    grid.toggleNode('a');
    expect(shown()).toEqual(['a', '…', 'b']);
    await tick();
    expect(asked).toEqual(['a']);
    expect(grid.getNode('a')!.childrenState).toBe('loading');
    release();
    await tick();
    expect(shown()).toEqual(['a', 'a.1', 'a.2', 'a.3', 'b']);
    expect(events).toEqual(['a:3']);
    expect(grid.getNode('a.1')!.level).toBe(1);
    // the server's rows are not changes
    expect(grid.hasChanges()).toBe(false);
    expect(grid.canUndo).toBe(false);
    // closing and opening again does not ask again
    grid.toggleNode('a');
    grid.toggleNode('a');
    expect(asked).toEqual(['a']);
    // a child that is a parent loads its own
    grid.toggleNode('a.1');
    await tick();
    release();
    await tick();
    expect(shown()).toEqual(['a', 'a.1', 'a.1.1', 'a.1.2', 'a.1.3', 'a.2', 'a.3', 'b']);
  });

  it('shows an error row with a retry, and refreshChildren loads again', async () => {
    let fail = true;
    let calls = 0;
    grid = make({
      treeData: {
        isParent: (r) => !!r.kids,
        getChildren: async (parent) => {
          calls++;
          if (fail) throw new Error('down');
          return childrenOf(parent).slice(0, calls - 1);
        },
      },
    });
    const errors: unknown[] = [];
    grid.on('childrenLoadError', (e) => errors.push((e.error as Error).message));
    grid.toggleNode('a');
    await tick();
    expect(shown()).toEqual(['a', '!error', 'b']);
    expect(errors).toEqual(['down']);
    const retry = host.querySelector<HTMLElement>('.gn-children-retry')!;
    expect(retry.textContent).toBe('Retry');
    expect(host.querySelector('.gn-children-error-text')!.textContent).toBe(
      'Could not load the rows',
    );
    fail = false;
    retry.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    await tick();
    expect(shown()).toEqual(['a', 'a.1', 'b']);
    grid.refreshChildren('a');
    await tick();
    expect(shown()).toEqual(['a', 'a.1', 'a.2', 'b']);
  });

  it('a parent whose children come back empty becomes a leaf', async () => {
    grid = make({
      treeData: { isParent: () => true, getChildren: async () => [] },
    });
    grid.toggleNode('b');
    await tick();
    expect(shown()).toEqual(['a', 'b']);
    expect(grid.getNode('b')!.childrenState).toBe('loaded');
    expect(toggles()).toEqual([true, false]);
  });

  it('rows open by default load their children', async () => {
    grid = make({
      treeData: {
        defaultExpanded: true,
        isParent: (r) => !!r.kids && r.id.length < 3,
        getChildren: async (p) => childrenOf(p),
      },
    });
    await tick();
    await tick();
    expect(shown()).toEqual(['a', 'a.1', 'a.2', 'a.3', 'b']);
  });
});

describe('server tree (dataSource + isParent)', () => {
  it('asks for each open row with parentId and indents its children', async () => {
    const asked: DataSourceParams[] = [];
    grid = make({
      rowData: undefined,
      treeData: { isParent: (r) => !!r.kids },
      dataSource: {
        getRows: async (p) => {
          asked.push(p);
          const rows = p.parentId
            ? childrenOf({ id: p.parentId, name: p.parentId.toUpperCase() })
            : [
                { id: 'a', name: 'A', kids: true },
                { id: 'b', name: 'B' },
              ];
          return { rows, rowCount: rows.length };
        },
      },
    });
    await tick(10);
    expect(asked.map((p) => p.parentId)).toEqual([undefined]);
    expect(toggles()).toEqual([true, false]);
    const loaded: Array<string | undefined> = [];
    grid.on('rowsLoaded', (e) => loaded.push(e.parentId));
    grid.toggleNode('a');
    await tick(10);
    expect(asked.map((p) => p.parentId)).toEqual([undefined, 'a']);
    expect(loaded).toEqual(['a']);
    expect(shown()).toEqual(['a', 'a.1', 'a.2', 'a.3', 'b']);
    expect(grid.getNode('a.2')!.level).toBe(1);
    const row = host.querySelector<HTMLElement>('.gn-pane-center .gn-row[data-r="0"]')!;
    expect(row.getAttribute('aria-expanded')).toBe('true');
    // refreshChildren asks again for that level only
    grid.refreshChildren('a');
    await tick(10);
    expect(asked.map((p) => p.parentId)).toEqual([undefined, 'a', 'a']);
    expect(shown()).toEqual(['a', 'a.1', 'a.2', 'a.3', 'b']);
    // open rows are part of the saved state
    expect(grid.getState().expanded).toContain('a');
    // and stay open across a new sort, each level asked for again
    grid.setSortModel([{ colId: 'name', dir: 'desc' }]);
    await tick(20);
    expect(asked.at(-1)!.parentId).toBe('a');
    expect(asked.at(-1)!.sort).toEqual([{ colId: 'name', dir: 'desc' }]);
    expect(shown()).toEqual(['a', 'a.1', 'a.2', 'a.3', 'b']);
  });
});

describe('expandAll() with lazy children', () => {
  // a.1 and a.1.1 are parents too; three levels below a
  const deep = (r: Row) => !!r.kids && r.id.split('.').length < 4;

  it('in memory: loads every level, and collapseAll() stops it', async () => {
    const asked: string[] = [];
    grid = make({
      treeData: {
        isParent: deep,
        getChildren: async (p) => {
          asked.push(p.id);
          return childrenOf(p);
        },
      },
    });
    grid.expandAll();
    for (let i = 0; i < 6; i++) await tick();
    expect(asked).toEqual(['a', 'a.1', 'a.1.1']);
    expect(shown()).toEqual([
      'a',
      'a.1',
      'a.1.1',
      'a.1.1.1',
      'a.1.1.2',
      'a.1.1.3',
      'a.1.2',
      'a.1.3',
      'a.2',
      'a.3',
      'b',
    ]);
    grid.collapseAll();
    expect(shown()).toEqual(['a', 'b']);
    // closed again: opening a by hand shows its loaded children, closed
    grid.toggleNode('a', true);
    expect(shown()).toEqual(['a', 'a.1', 'a.2', 'a.3', 'b']);
    expect(asked).toEqual(['a', 'a.1', 'a.1.1']);
  });

  it('collapseAll() before the rows arrive leaves them closed', async () => {
    const asked: string[] = [];
    grid = make({
      treeData: {
        isParent: deep,
        getChildren: async (p) => {
          asked.push(p.id);
          return childrenOf(p);
        },
      },
    });
    grid.expandAll();
    grid.collapseAll();
    for (let i = 0; i < 4; i++) await tick();
    expect(shown()).toEqual(['a', 'b']);
    grid.toggleNode('a', true);
    for (let i = 0; i < 4; i++) await tick();
    expect(shown()).toEqual(['a', 'a.1', 'a.2', 'a.3', 'b']);
  });

  it('with a dataSource: open rows load with parentId, and new ones open too', async () => {
    const asked: Array<string | undefined> = [];
    grid = make({
      rowData: undefined,
      treeData: { isParent: deep },
      dataSource: {
        getRows: async (p) => {
          asked.push(p.parentId);
          const rows = p.parentId
            ? childrenOf({ id: p.parentId, name: p.parentId.toUpperCase() })
            : [
                { id: 'a', name: 'A', kids: true },
                { id: 'b', name: 'B' },
              ];
          return { rows, rowCount: rows.length };
        },
      },
    });
    await tick(10);
    grid.expandAll();
    for (let i = 0; i < 4; i++) await tick(10);
    expect(asked).toEqual([undefined, 'a', 'a.1', 'a.1.1']);
    expect(shown()).toEqual([
      'a',
      'a.1',
      'a.1.1',
      'a.1.1.1',
      'a.1.1.2',
      'a.1.1.3',
      'a.1.2',
      'a.1.3',
      'a.2',
      'a.3',
      'b',
    ]);
    grid.collapseAll();
    expect(shown()).toEqual(['a', 'b']);
  });
});
