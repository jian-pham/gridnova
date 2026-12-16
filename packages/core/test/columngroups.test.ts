import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createGrid, type ColumnDef, type Grid, type GridOptions } from '../src';

type Row = Record<string, number>;

let host: HTMLElement;
let grid: Grid<Row> | undefined;

beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
});

afterEach(() => {
  grid?.destroy();
  grid = undefined;
  host.remove();
  localStorage.clear();
});

const year = (extra: Partial<ColumnDef<Row>> = {}): ColumnDef<Row> => ({
  header: '2026',
  ...extra,
  children: [
    { field: 'total', columnGroupShow: 'closed' },
    { field: 'q1', columnGroupShow: 'open' },
    { field: 'q2', columnGroupShow: 'open' },
    { field: 'note' },
  ],
});

function make(columns: ColumnDef<Row>[], options: Partial<GridOptions<Row>> = {}): Grid<Row> {
  grid?.destroy();
  grid = createGrid<Row>(host, {
    columns,
    rowData: [{ id: 1, total: 30, q1: 10, q2: 20, note: 0 }],
    ...options,
  });
  return grid;
}

const shown = () =>
  [...host.querySelectorAll<HTMLElement>('.gn-header-leaf')].map((h) => h.dataset.colId);
const toggle = () => host.querySelector<HTMLElement>('.gn-group-expand');

describe('collapsible column groups', () => {
  it('leaves groups without columnGroupShow alone', () => {
    make([{ field: 'id' }, { header: 'G', children: [{ field: 'q1' }, { field: 'q2' }] }]);
    expect(shown()).toEqual(['id', 'q1', 'q2']);
    expect(toggle()).toBeNull();
    expect(grid!.isColumnGroupOpened('G')).toBeUndefined();
    expect(grid!.getState()).not.toHaveProperty('columnGroups');
  });

  it('starts closed: the closed columns and the plain ones show', () => {
    make([{ field: 'id' }, year()]);
    expect(shown()).toEqual(['id', 'total', 'note']);
    expect(grid!.isColumnGroupOpened('2026')).toBe(false);
    const btn = toggle()!;
    expect(btn.getAttribute('role')).toBe('button');
    expect(btn.getAttribute('aria-expanded')).toBe('false');
    expect(btn.getAttribute('aria-label')).toBe('Expand 2026');
  });

  it('starts open with openByDefault', () => {
    make([year({ openByDefault: true })]);
    expect(shown()).toEqual(['q1', 'q2', 'note']);
    expect(toggle()!.getAttribute('aria-expanded')).toBe('true');
    expect(toggle()!.getAttribute('aria-label')).toBe('Collapse 2026');
  });

  it('opens and closes from the button, with an event', () => {
    make([year()]);
    const events: Array<{ groupId: string; opened: boolean; origin: string }> = [];
    grid!.on('columnGroupOpened', (e) =>
      events.push({ groupId: e.groupId, opened: e.opened, origin: e.origin }),
    );
    toggle()!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(shown()).toEqual(['q1', 'q2', 'note']);
    toggle()!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(shown()).toEqual(['total', 'note']);
    expect(events).toEqual([
      { groupId: '2026', opened: true, origin: 'user' },
      { groupId: '2026', opened: false, origin: 'user' },
    ]);
  });

  it('opens from the API by groupId, and ignores unknown ids', () => {
    make([year({ groupId: 'y2026' })]);
    let count = 0;
    grid!.on('columnGroupOpened', (e) => {
      count++;
      expect(e.origin).toBe('api');
    });
    grid!.setColumnGroupOpened('y2026', true);
    expect(shown()).toEqual(['q1', 'q2', 'note']);
    grid!.setColumnGroupOpened('y2026', true); // no change, no event
    grid!.setColumnGroupOpened('nope', false);
    expect(count).toBe(1);
  });

  it('keeps collapsed columns in getColumns, not hidden', () => {
    make([year()]);
    const cols = grid!.getColumns();
    expect(cols.map((c) => c.colId)).toEqual(['total', 'note', 'q1', 'q2']);
    expect(cols.every((c) => !c.hidden)).toBe(true);
  });

  it('makes ids unique when headers repeat', () => {
    make([year(), year()]);
    grid!.setColumnGroupOpened('2026_1', true);
    expect(grid!.isColumnGroupOpened('2026')).toBe(false);
    expect(grid!.isColumnGroupOpened('2026_1')).toBe(true);
  });

  it('collapses nested groups level by level', () => {
    make([
      {
        header: 'Outer',
        children: [
          { field: 'total', columnGroupShow: 'closed' },
          {
            header: 'Inner',
            columnGroupShow: 'open',
            children: [{ field: 'q1' }, { field: 'q2', columnGroupShow: 'open' }],
          },
        ],
      },
    ]);
    expect(shown()).toEqual(['total']);
    grid!.setColumnGroupOpened('Outer', true);
    // Inner shows, but its own closed state hides q2
    expect(shown()).toEqual(['q1']);
    grid!.setColumnGroupOpened('Inner', true);
    expect(shown()).toEqual(['q1', 'q2']);
  });

  it('saves and restores the open groups with the state', () => {
    make([year()]);
    grid!.setColumnGroupOpened('2026', true);
    const state = grid!.getState();
    expect(state.columnGroups).toEqual({ '2026': true });
    make([year()], { initialState: { columnGroups: { '2026': true } } });
    expect(shown()).toEqual(['q1', 'q2', 'note']);
    grid!.setState({ columnGroups: { '2026': false } });
    expect(shown()).toEqual(['total', 'note']);
  });

  it('keeps the open state when the columns are set again', () => {
    make([year()]);
    grid!.setColumnGroupOpened('2026', true);
    grid!.setColumns([year()]);
    expect(shown()).toEqual(['q1', 'q2', 'note']);
  });

  it('persists the open groups', async () => {
    make([year()], { persistState: 'cg-test' });
    grid!.setColumnGroupOpened('2026', true);
    await new Promise((r) => setTimeout(r, 350));
    expect(JSON.parse(localStorage.getItem('cg-test')!).columnGroups).toEqual({ '2026': true });
  });
});
