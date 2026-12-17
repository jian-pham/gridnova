import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGrid, GRID_EVENTS, type Grid, type GridOptions } from '../src';

interface Row {
  id: number;
  name: string;
  team: string;
  qty: number;
}

let host: HTMLElement;
let grid: Grid<Row>;

const rows = (): Row[] => [
  { id: 1, name: 'a', team: 'A', qty: 1 },
  { id: 2, name: 'b', team: 'B', qty: 2 },
  { id: 3, name: 'c', team: 'A', qty: 3 },
];

function make(options: Partial<GridOptions<Row>> = {}): Grid<Row> {
  host = document.createElement('div');
  document.body.appendChild(host);
  return createGrid<Row>(host, {
    columns: [{ field: 'name' }, { field: 'team' }, { field: 'qty', type: 'number' }],
    rowData: rows(),
    getRowId: (r) => r.id,
    editable: true,
    ...options,
  });
}

afterEach(() => {
  grid?.destroy(); // a second call does nothing
  host?.remove();
});

const key = (k: string, init: KeyboardEventInit = {}) =>
  grid.elements.scroller.dispatchEvent(
    new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init }),
  );
const values = (field: keyof Row) => grid.getDisplayedRows().map((r) => r[field]);

describe('event basics', () => {
  it('lists every event once', () => {
    expect(new Set(GRID_EVENTS).size).toBe(GRID_EVENTS.length);
  });

  it('tells API calls from user actions', () => {
    grid = make();
    const seen: string[] = [];
    grid.on('sortChanged', (e) => seen.push(`${e.type}:${e.origin}:${e.api === grid}`));
    grid.setSortModel([{ colId: 'qty', dir: 'desc' }]);
    const leaf = host.querySelector<HTMLElement>('.gn-header-leaf[data-col-id="name"]')!;
    const clicks = vi.fn();
    grid.on('headerClick', clicks);
    leaf.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    document.dispatchEvent(new MouseEvent('mouseup', {}));
    expect(seen).toEqual(['sortChanged:api:true', 'sortChanged:user:true']);
    expect(clicks).toHaveBeenCalledOnce();
    expect(clicks.mock.calls[0][0].column.colId).toBe('name');
  });

  it('emits focus and range changes only when they change', () => {
    grid = make();
    const focus = vi.fn();
    const range = vi.fn();
    grid.on('focusChanged', focus);
    grid.on('rangeChanged', range);
    grid.setFocusedCell(1, 'name');
    grid.setFocusedCell(1, 'name');
    expect(focus).toHaveBeenCalledOnce();
    expect(range).toHaveBeenCalledOnce();
  });

  it('emits destroy', () => {
    grid = make();
    const destroy = vi.fn();
    grid.on('destroy', destroy);
    grid.destroy();
    expect(destroy).toHaveBeenCalledOnce();
  });
});

describe('cancelable events', () => {
  it('beforeCellValueChange can change, drop or cancel writes', () => {
    grid = make();
    grid.on('beforeCellValueChange', (e) => {
      for (const c of e.changes)
        if (c.colId === 'name') c.newValue = String(c.newValue).toUpperCase();
      if (e.changes.some((c) => c.newValue === 'NOPE')) e.cancel();
    });
    grid.setValue(1, 'name', 'x');
    grid.setValue(2, 'name', 'nope');
    expect(values('name')).toEqual(['X', 'b', 'c']);
  });

  it('beforeEdit stops the editor', () => {
    grid = make();
    grid.on('beforeEdit', (e) => e.column.colId === 'qty' && e.cancel());
    expect(grid.startEditing(0, 2)).toBe(false);
    expect(grid.startEditing(0, 0)).toBe(true);
  });

  it('beforeSort and beforeFilter can change or cancel', () => {
    grid = make();
    grid.on('beforeSort', (e) => {
      if (e.sort[0]?.colId === 'team') e.cancel();
      else e.sort = [{ colId: 'qty', dir: 'desc' }];
    });
    grid.setSortModel([{ colId: 'team', dir: 'asc' }]);
    expect(grid.getSortModel()).toEqual([]);
    grid.setSortModel([{ colId: 'name', dir: 'asc' }]);
    expect(grid.getSortModel()).toEqual([{ colId: 'qty', dir: 'desc' }]);

    grid.on('beforeFilter', (e) => {
      if (e.quickFilter === 'stop') e.cancel();
      e.quickFilter = e.quickFilter.trim();
    });
    grid.setQuickFilter('stop');
    expect(grid.getDisplayedRowCount()).toBe(3);
    grid.setQuickFilter('  a ');
    expect(values('name')).toEqual(['c', 'a']);
  });

  it('beforeRowsAdd, beforeRowsDelete and rowsRestored', () => {
    grid = make();
    grid.on('beforeRowsAdd', (e) => {
      e.rows = e.rows.map((r) => ({ ...r, team: 'NEW' }));
    });
    grid.addRows([{ id: 9, name: 'n', team: '', qty: 0 }]);
    expect(grid.getValue(9, 'team')).toBe('NEW');

    const off = grid.on('beforeRowsDelete', (e) => e.cancel());
    expect(grid.deleteRows([1])).toEqual([]);
    off();
    grid.deleteRows([1]);
    const restored = vi.fn();
    grid.on('rowsRestored', restored);
    grid.restoreRows([1]);
    expect(restored.mock.calls[0][0].nodes.map((n: { id: string }) => n.id)).toEqual(['1']);
  });

  it('beforeSave can stop a save', async () => {
    grid = make();
    grid.setValue(1, 'qty', 5);
    const handler = vi.fn();
    grid.on('beforeSave', (e) => e.cancel());
    const result = await grid.save(handler);
    expect(result).toMatchObject({ ok: false, reason: 'cancelled' });
    expect(handler).not.toHaveBeenCalled();
  });

  it('beforeFill can stop a fill', () => {
    grid = make();
    const stop = vi.fn((e: { cancel(): void }) => e.cancel());
    grid.on('beforeFill', stop);
    grid.setFocusedCell(0, 'qty');
    const handle = [...host.querySelectorAll<HTMLElement>('.gn-range-handle')].find(
      (h) => !h.hidden,
    )!;
    const target = host.querySelector(`.gn-row[data-r="2"] .gn-cell[data-c="2"]`)!;
    const original = document.elementFromPoint;
    document.elementFromPoint = () => target;
    handle.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    document.dispatchEvent(new MouseEvent('mousemove', { clientX: 1, clientY: 1 }));
    document.dispatchEvent(new MouseEvent('mouseup', {}));
    document.elementFromPoint = original;
    expect(stop).toHaveBeenCalledOnce();
    expect(values('qty')).toEqual([1, 2, 3]);
    expect(grid.getSelectedRange()).toEqual({ startRow: 0, endRow: 0, startCol: 2, endCol: 2 });
  });
});

describe('value events', () => {
  it('sends one cellValuesChanged per operation', () => {
    grid = make();
    const each = vi.fn();
    const batch = vi.fn();
    grid.on('cellValueChanged', each);
    grid.on('cellValuesChanged', batch);
    grid.setSelectedRange({ startRow: 0, endRow: 2, startCol: 0, endCol: 0 });
    grid.root.focus();
    key('Delete');
    expect(each).toHaveBeenCalledTimes(3);
    expect(batch).toHaveBeenCalledOnce();
    expect(batch.mock.calls[0][0]).toMatchObject({ source: 'clear', origin: 'user' });
    expect(batch.mock.calls[0][0].changes.map((c: { oldValue: string }) => c.oldValue)).toEqual([
      'a',
      'b',
      'c',
    ]);
    grid.undo();
    expect(batch.mock.calls[1][0]).toMatchObject({ source: 'undo', origin: 'api' });
    expect(batch.mock.calls[1][0].changes[0]).toMatchObject({ oldValue: '', newValue: 'a' });
  });

  it('pastes through beforePaste and reports the paste', () => {
    grid = make();
    grid.setFocusedCell(0, 'name');
    grid.root.focus();
    grid.on('beforePaste', (e) => {
      e.data = e.data.map((line) => line.map((t) => t.toUpperCase()));
    });
    const pasted = vi.fn();
    grid.on('paste', pasted);
    const paste = new Event('paste', { bubbles: true }) as ClipboardEvent;
    Object.defineProperty(paste, 'clipboardData', { value: { getData: () => 'x\ny' } });
    document.dispatchEvent(paste);
    expect(values('name')).toEqual(['X', 'Y', 'c']);
    expect(pasted.mock.calls[0][0].range).toEqual({
      startRow: 0,
      endRow: 1,
      startCol: 0,
      endCol: 0,
    });
    expect(pasted.mock.calls[0][0].changes).toHaveLength(2);
  });

  it('pastes nothing when the clipboard has no text (an image): the range is not cleared', () => {
    grid = make();
    grid.setSelectedRange({ startRow: 0, endRow: 1, startCol: 0, endCol: 0 });
    grid.root.focus();
    const before = values('name');
    const pasted = vi.fn();
    grid.on('paste', pasted);
    const paste = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent;
    Object.defineProperty(paste, 'clipboardData', { value: { getData: () => '' } });
    document.dispatchEvent(paste);
    expect(values('name')).toEqual(before);
    expect(pasted).not.toHaveBeenCalled();
    expect(paste.defaultPrevented).toBe(false);
  });

  it('reports copies', () => {
    grid = make();
    grid.setSelectedRange({ startRow: 0, endRow: 1, startCol: 0, endCol: 1 });
    grid.root.focus();
    const copied = vi.fn();
    grid.on('copy', copied);
    const copy = new Event('copy', { bubbles: true }) as ClipboardEvent;
    Object.defineProperty(copy, 'clipboardData', { value: { setData: () => undefined } });
    document.dispatchEvent(copy);
    expect(copied.mock.calls[0][0]).toMatchObject({ text: 'a\tA\nb\tB', cut: false });
  });
});

describe('other events', () => {
  it('cellKeyDown can take over a key', () => {
    grid = make();
    grid.setFocusedCell(0, 'name');
    grid.on('cellKeyDown', (e) => e.event.key === 'ArrowDown' && e.event.preventDefault());
    key('ArrowDown');
    expect(grid.getFocusedCell()?.rowIndex).toBe(0);
    key('ArrowRight');
    expect(grid.getFocusedCell()?.colIndex).toBe(1);
  });

  it('reports groups, columns, commits and menus', () => {
    grid = make();
    const log: string[] = [];
    for (const name of [
      'groupByChanged',
      'allRowsToggled',
      'columnsChanged',
      'changesCommitted',
      'changesReverted',
      'menuItemClick',
    ] as const) {
      grid.on(name, (e) => log.push(e.type));
    }
    grid.setGroupBy(['team']);
    grid.expandAll();
    grid.setColumns([{ field: 'name' }]);
    grid.commitChanges();
    grid.revertChanges();
    const action = vi.fn();
    grid.openMenu([{ id: 'hello', label: 'Hello', action }], { x: 0, y: 0 });
    host.querySelector<HTMLElement>('.gn-menu-item[data-id="hello"]')!.click();
    expect(action).toHaveBeenCalledOnce();
    expect(log).toEqual([
      'groupByChanged',
      'allRowsToggled',
      'columnsChanged',
      'changesCommitted',
      'changesReverted',
      'menuItemClick',
    ]);
  });

  it('reports the rows in view', () => {
    grid = make();
    const viewport = vi.fn();
    grid.on('viewportChanged', viewport);
    grid.setRowData([...rows(), { id: 4, name: 'd', team: 'B', qty: 4 }]);
    expect(viewport).toHaveBeenCalled();
    expect(viewport.mock.calls.at(-1)![0]).toMatchObject({ firstRow: 0, rowCount: 4 });
  });
});

describe('header events', () => {
  it('reports double clicks, group headers and column moves', () => {
    grid = make({
      columns: [
        { field: 'name' },
        { header: 'Detail', children: [{ field: 'team' }, { field: 'qty', type: 'number' }] },
      ],
    });
    const dbl = vi.fn();
    const group = vi.fn();
    const groupMenu = vi.fn();
    grid.on('headerDoubleClick', dbl);
    grid.on('headerGroupClick', group);
    grid.on('headerGroupContextMenu', groupMenu);
    const leaf = host.querySelector<HTMLElement>('.gn-header-leaf[data-col-id="name"]')!;
    leaf.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(dbl.mock.calls[0][0].column.colId).toBe('name');

    const groupCell = host.querySelector<HTMLElement>('.gn-header-group')!;
    groupCell.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    groupCell.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));
    expect(group.mock.calls[0][0].group.header).toBe('Detail');
    expect(group.mock.calls[0][0].columns.map((c: { colId: string }) => c.colId)).toEqual([
      'team',
      'qty',
    ]);
    expect(groupMenu).toHaveBeenCalledOnce();

    grid.on('beforeColumnMove', (e) => e.colId === 'name' && e.cancel());
    grid.moveColumn('name', 2);
    expect(grid.getColumns().map((c) => c.colId)).toEqual(['name', 'team', 'qty']);
  });
});
