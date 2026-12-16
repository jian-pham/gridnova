import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGrid, type Grid, type GridOptions, type GridState } from '../src';

interface Row {
  id: number;
  name: string;
  team: string;
  qty: number;
  children?: Row[];
}

const rows = (): Row[] => [
  { id: 1, name: 'Ann', team: 'A', qty: 3 },
  { id: 2, name: 'Bob', team: 'B', qty: 1 },
  { id: 3, name: 'Cid', team: 'A', qty: 2 },
  { id: 4, name: 'Dan', team: 'C', qty: 5 },
];

let host: HTMLElement;
let grid: Grid<Row>;

function make(options: Partial<GridOptions<Row>> = {}): Grid<Row> {
  host = document.createElement('div');
  document.body.appendChild(host);
  return createGrid<Row>(host, {
    columns: [{ field: 'name' }, { field: 'team' }, { field: 'qty', type: 'number' }],
    rowData: rows(),
    getRowId: (r) => r.id,
    ...options,
  });
}

afterEach(() => {
  grid?.destroy();
  host?.remove();
  localStorage.clear();
  vi.useRealTimers();
});

const ids = () => grid.getColumns().map((c) => c.colId);
const names = () => grid.getDisplayedRows().map((r) => r.name);

describe('grid state', () => {
  it('round-trips columns, sort, filter and selection through JSON', () => {
    grid = make({ rowSelection: 'multiple' });
    grid.moveColumn('qty', 0);
    grid.setColumnWidth('name', 222);
    grid.setColumnVisible('team', false);
    grid.setColumnPinned('qty', 'left');
    grid.setSortModel([{ colId: 'qty', dir: 'desc' }]);
    grid.setFilterModel({ qty: { op: 'gt', value: 1 } });
    grid.selectRows([3]);
    const state = JSON.parse(JSON.stringify(grid.getState())) as GridState;
    expect(state.columns).toEqual([
      { colId: 'qty', width: expect.any(Number), hidden: false, pinned: 'left' },
      { colId: 'name', width: 222, hidden: false, pinned: null },
      { colId: 'team', width: expect.any(Number), hidden: true, pinned: null },
    ]);
    expect(state.selectedRows).toEqual(['3']);
    grid.destroy();

    grid = make({ rowSelection: 'multiple', initialState: state });
    expect(ids()).toEqual(['qty', 'name', 'team']);
    expect(grid.getColumns().find((c) => c.colId === 'team')!.hidden).toBe(true);
    expect(grid.getColumns()[0].pinned).toBe('left');
    expect(grid.getColumns()[1].width).toBe(222);
    expect(names()).toEqual(['Dan', 'Ann', 'Cid']);
    expect(grid.getSelectedRows().map((r) => r.id)).toEqual([3]);
    expect(grid.getState()).toEqual({ ...state, focusedCell: null, scroll: { top: 0, left: 0 } });
  });

  it('setState changes only the parts given, in one go', () => {
    grid = make();
    grid.setSortModel([{ colId: 'name', dir: 'desc' }]);
    grid.setState({ filter: { team: { op: 'in', values: ['A'] } }, quickFilter: 'c' });
    expect(names()).toEqual(['Cid']);
    expect(grid.getSortModel()).toEqual([{ colId: 'name', dir: 'desc' }]);
    grid.setState({ quickFilter: '', columns: [{ colId: 'team' }, { colId: 'nope' }] });
    expect(names()).toEqual(['Cid', 'Ann']);
    expect(ids()).toEqual(['team', 'name', 'qty']); // unknown ids are skipped, the rest follow
  });

  it('restores grouping with the same groups open, also when the rows come later', () => {
    grid = make({ groupBy: ['team'] });
    const groupIds = grid.getState(['expanded']).expanded!.concat(); // nothing open yet
    expect(groupIds).toEqual([]);
    const teamA = '__group:/team=A';
    grid.toggleNode(teamA, true);
    const state = grid.getState(['groupBy', 'expanded']);
    expect(state).toEqual({ groupBy: ['team'], expanded: [teamA] });
    grid.destroy();

    grid = make({ rowData: [], initialState: state });
    grid.setRowData(rows());
    expect(names().filter(Boolean)).toEqual(['Ann', 'Cid']);
    grid.collapseAll();
    expect(grid.getState(['expanded']).expanded).toEqual([]);
  });

  it('restores open tree rows', () => {
    const tree: Row[] = [
      {
        id: 1,
        name: 'root',
        team: '',
        qty: 0,
        children: [{ id: 2, name: 'kid', team: '', qty: 0, children: [] }],
      },
      {
        id: 3,
        name: 'other',
        team: '',
        qty: 0,
        children: [{ id: 4, name: 'x', team: '', qty: 0 }],
      },
    ];
    grid = make({ rowData: tree, treeData: true, initialState: { expanded: ['1'] } });
    expect(names()).toEqual(['root', 'kid', 'other']);
  });

  it('keeps the state in storage and fires stateChanged after changes settle', () => {
    vi.useFakeTimers();
    grid = make({ persistState: 'orders-grid' });
    const onState = vi.fn();
    grid.on('stateChanged', onState);
    grid.setSortModel([{ colId: 'qty', dir: 'asc' }]);
    grid.setColumnWidth('team', 150);
    expect(onState).not.toHaveBeenCalled();
    vi.advanceTimersByTime(300);
    expect(onState).toHaveBeenCalledTimes(1);
    const saved = JSON.parse(localStorage.getItem('orders-grid')!);
    expect(saved.sort).toEqual([{ colId: 'qty', dir: 'asc' }]);
    expect(saved.selectedRows).toBeUndefined(); // not in the default parts
    grid.setColumnVisible('name', false);
    grid.destroy(); // a pending change is saved on destroy

    grid = make({
      persistState: 'orders-grid',
      initialState: { sort: [{ colId: 'name', dir: 'desc' }], quickFilter: 'a' },
    });
    expect(grid.getSortModel()).toEqual([{ colId: 'qty', dir: 'asc' }]); // saved wins
    expect(grid.getState().quickFilter).toBe(''); // saved too, so the saved '' wins
    expect(ids()).toEqual(['team', 'qty', 'name']);
    expect(grid.getColumns().find((c) => c.colId === 'team')!.width).toBe(150);
  });

  it('ignores broken saved state', () => {
    localStorage.setItem('k', '{not json');
    grid = make({ persistState: { key: 'k', parts: ['sort'] } });
    expect(names()).toEqual(['Ann', 'Bob', 'Cid', 'Dan']);
  });
});
