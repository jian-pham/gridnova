import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGrid, type Grid, type GridOptions } from '../src';

interface Row {
  id: number;
  name: string;
  team: string;
  qty: number;
}

let host: HTMLElement;
let grid: Grid<Row>;

function make(options: Partial<GridOptions<Row>> = {}): Grid<Row> {
  host = document.createElement('div');
  document.body.appendChild(host);
  return createGrid<Row>(host, {
    columns: [{ field: 'name' }, { field: 'team' }, { field: 'qty', type: 'number' }],
    rowData: [
      { id: 1, name: 'b', team: 'x', qty: 2 },
      { id: 2, name: 'a', team: 'y', qty: 1 },
    ],
    getRowId: (r) => r.id,
    ...options,
  });
}

afterEach(() => {
  grid.destroy();
  host.remove();
});

const header = (colId: string) =>
  host.querySelector<HTMLElement>(`.gn-header-leaf[data-col-id="${colId}"]`)!;
const rightClick = (target: HTMLElement) => {
  const e = new MouseEvent('contextmenu', {
    bubbles: true,
    cancelable: true,
    clientX: 10,
    clientY: 10,
  });
  target.dispatchEvent(e);
  return e;
};
const menu = () => host.querySelector<HTMLElement>('.gn-menu');
const item = (id: string, root: ParentNode = host) =>
  root.querySelector<HTMLElement>(`.gn-menu-item[data-id="${id}"]`)!;
const ids = () =>
  [...menu()!.querySelectorAll<HTMLElement>(':scope > .gn-menu-item')].map((i) => i.dataset.id);

describe('header menu', () => {
  it('opens on right click with the built-in items', () => {
    grid = make();
    const e = rightClick(header('name'));
    expect(e.defaultPrevented).toBe(true);
    expect(ids()).toEqual([
      'sortAsc',
      'sortDesc',
      'clearSort',
      'filter',
      'pinLeft',
      'pinRight',
      'unpin',
      'moveLeft',
      'moveRight',
      'columnWidth',
      'autosize',
      'autosizeAll',
      'groupBy',
      'hide',
      'columns',
    ]);
    expect(item('clearSort').classList.contains('gn-disabled')).toBe(true);
  });

  it('runs actions and closes', () => {
    grid = make();
    rightClick(header('name'));
    item('sortDesc').click();
    expect(grid.getSortModel()).toEqual([{ colId: 'name', dir: 'desc' }]);
    expect(menu()).toBeNull();

    rightClick(header('name'));
    expect(item('sortDesc').getAttribute('aria-checked')).toBe('true');
    item('pinLeft').click();
    expect(grid.getColumns().find((c) => c.colId === 'name')?.pinned).toBe('left');

    rightClick(header('team'));
    item('groupBy').click();
    expect(grid.getGroupBy()).toEqual(['team']);

    rightClick(header('qty'));
    item('hide').click();
    expect(grid.getColumns().find((c) => c.colId === 'qty')?.hidden).toBe(true);
  });

  it('stays open while the content scrolls under it', () => {
    grid = make();
    rightClick(header('name'));
    const wheel = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 100 });
    host.querySelector<HTMLElement>('.gn-cell')!.dispatchEvent(wheel);
    host.querySelector<HTMLElement>('.gn-scroller')!.dispatchEvent(new Event('scroll'));
    expect(wheel.defaultPrevented).toBe(false);
    expect(menu()).not.toBeNull();

    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(menu()).toBeNull();
  });

  it('shows and hides columns from the submenu', () => {
    grid = make();
    grid.setColumnVisible('qty', false);
    rightClick(header('name'));
    item('columns').click();
    const sub = host.querySelectorAll<HTMLElement>('.gn-menu')[1];
    expect(item('column:qty', sub).getAttribute('aria-checked')).toBe('false');
    item('column:qty', sub).click();
    expect(grid.getColumns().find((c) => c.colId === 'qty')?.hidden).toBe(false);
  });

  it('keeps the column list open for one choice after another', () => {
    grid = make();
    rightClick(header('name'));
    item('columns').click();
    const sub = () => host.querySelectorAll<HTMLElement>('.gn-menu')[1];
    const hidden = (id: string) => grid.getColumns().find((c) => c.colId === id)?.hidden;
    expect(item('showAll', sub()).getAttribute('aria-disabled')).toBe('true');

    item('column:qty', sub()).click();
    expect(hidden('qty')).toBe(true);
    // still open, the marks follow, the focus stays on the item
    expect(host.querySelectorAll('.gn-menu')).toHaveLength(2);
    expect(item('column:qty', sub()).getAttribute('aria-checked')).toBe('false');
    expect(document.activeElement).toBe(item('column:qty', sub()));
    expect(item('showAll', sub()).getAttribute('aria-disabled')).toBeNull();

    // the keyboard too: Space on the next one
    item('column:team', sub()).focus();
    sub().dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    expect(hidden('team')).toBe(true);
    // the last column shown cannot be hidden
    expect(item('column:name', sub()).getAttribute('aria-disabled')).toBe('true');

    item('showAll', sub()).click();
    expect([hidden('team'), hidden('qty')]).toEqual([false, false]);
    expect(host.querySelectorAll('.gn-menu')).toHaveLength(2);
    expect(item('column:team', sub()).getAttribute('aria-checked')).toBe('true');

    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(menu()).toBeNull();
  });

  it('lists header groups as a tree above their columns', () => {
    grid = make({
      columns: [
        { field: 'name' },
        {
          header: 'Details',
          groupId: 'details',
          children: [
            { field: 'team' },
            { header: 'Numbers', groupId: 'numbers', children: [{ field: 'qty', type: 'number' }] },
          ],
        },
      ],
    });
    rightClick(header('name'));
    item('columns').click();
    const sub = () => host.querySelectorAll<HTMLElement>('.gn-menu')[1];
    const rows = () => [...sub().querySelectorAll<HTMLElement>(':scope > .gn-menu-item')];
    expect(rows().map((r) => [r.dataset.id, r.style.getPropertyValue('--gn-menu-level')])).toEqual([
      ['column:name', ''],
      ['columnGroup:details', ''],
      ['column:team', '1'],
      ['columnGroup:numbers', '1'],
      ['column:qty', '2'],
      ['showAll', ''],
    ]);
    const hidden = (id: string) => grid.getColumns().find((c) => c.colId === id)?.hidden;
    const mark = (id: string) => item(id, sub()).getAttribute('aria-checked');
    expect(mark('columnGroup:details')).toBe('true');

    // one column of a group hidden: the group's mark is mixed
    item('column:qty', sub()).click();
    expect([mark('columnGroup:numbers'), mark('columnGroup:details')]).toEqual(['false', 'mixed']);
    expect(item('columnGroup:details', sub()).querySelector('.gn-menu-mixed')).not.toBeNull();

    // a mixed group shows all its columns
    item('columnGroup:details', sub()).click();
    expect(hidden('qty')).toBe(false);
    expect(mark('columnGroup:details')).toBe('true');

    // a group with all its columns shown hides them all
    item('columnGroup:details', sub()).click();
    expect([hidden('team'), hidden('qty'), hidden('name')]).toEqual([true, true, false]);
    expect(mark('columnGroup:details')).toBe('false');
    expect(host.querySelectorAll('.gn-menu')).toHaveLength(2);
  });

  it('opens and closes a header group in the column list', () => {
    grid = make({
      columns: [
        { field: 'name' },
        {
          header: 'Details',
          groupId: 'details',
          children: [
            { field: 'team' },
            { header: 'Numbers', groupId: 'numbers', children: [{ field: 'qty', type: 'number' }] },
          ],
        },
      ],
    });
    rightClick(header('name'));
    item('columns').click();
    const sub = () => host.querySelectorAll<HTMLElement>('.gn-menu')[1];
    const shown = () =>
      [...sub().querySelectorAll<HTMLElement>(':scope > .gn-menu-item')].map((r) => r.dataset.id);
    const toggle = (id: string) => item(id, sub()).querySelector<HTMLElement>('.gn-menu-toggle')!;
    const key = (k: string) =>
      sub().dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
    expect(item('columnGroup:details', sub()).getAttribute('aria-expanded')).toBe('true');
    expect(item('column:name', sub()).hasAttribute('aria-expanded')).toBe(false);

    // the button closes the group, without showing or hiding its columns
    toggle('columnGroup:details').click();
    expect(shown()).toEqual(['column:name', 'columnGroup:details', 'showAll']);
    expect(item('columnGroup:details', sub()).getAttribute('aria-expanded')).toBe('false');
    expect(grid.getColumns().every((c) => !c.hidden)).toBe(true);
    expect(host.querySelectorAll('.gn-menu')).toHaveLength(2);

    // Right opens it again, with the focus kept on it
    item('columnGroup:details', sub()).focus();
    key('ArrowRight');
    expect(shown()).toEqual([
      'column:name',
      'columnGroup:details',
      'column:team',
      'columnGroup:numbers',
      'column:qty',
      'showAll',
    ]);
    expect(document.activeElement).toBe(item('columnGroup:details', sub()));

    // Left on a column goes to its group; Left on an open group closes it
    item('column:qty', sub()).focus();
    key('ArrowLeft');
    expect(document.activeElement).toBe(item('columnGroup:numbers', sub()));
    key('ArrowLeft');
    expect(shown()).not.toContain('column:qty');
    expect(host.querySelectorAll('.gn-menu')).toHaveLength(2);

    // Left on a top-level item that is not a branch closes the submenu, as before
    item('column:name', sub()).focus();
    key('ArrowLeft');
    expect(host.querySelectorAll('.gn-menu')).toHaveLength(1);
  });

  it('keeps folded groups folded the next time the column list opens', () => {
    grid = make({
      columns: [
        { field: 'name' },
        { header: 'Details', groupId: 'details', children: [{ field: 'team' }, { field: 'qty' }] },
      ],
    });
    const openList = () => {
      rightClick(header('name'));
      item('columns').click();
      return host.querySelectorAll<HTMLElement>('.gn-menu')[1];
    };
    const shown = (sub: HTMLElement) =>
      [...sub.querySelectorAll<HTMLElement>(':scope > .gn-menu-item')].map((r) => r.dataset.id);
    const toggle = (sub: HTMLElement) =>
      item('columnGroup:details', sub).querySelector<HTMLElement>('.gn-menu-toggle')!;

    toggle(openList()).click();
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(menu()).toBeNull();

    let sub = openList();
    expect(shown(sub)).toEqual(['column:name', 'columnGroup:details', 'showAll']);
    expect(item('columnGroup:details', sub).getAttribute('aria-expanded')).toBe('false');

    // unfolded again, it stays unfolded
    toggle(sub).click();
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    sub = openList();
    expect(shown(sub)).toContain('column:team');
  });

  it('does not let a group hide the last columns shown', () => {
    grid = make({
      columns: [
        { header: 'All', groupId: 'all', children: [{ field: 'name' }, { field: 'team' }] },
      ],
    });
    rightClick(header('name'));
    item('columns').click();
    const sub = host.querySelectorAll<HTMLElement>('.gn-menu')[1];
    expect(item('columnGroup:all', sub).getAttribute('aria-disabled')).toBe('true');
  });

  it('closes after an item without keepOpen, and keeps it open with it', () => {
    const plain = vi.fn();
    const stay: { label: string; keepOpen: boolean; checked: boolean; action: () => void } = {
      label: 'Stay',
      keepOpen: true,
      checked: false,
      action: () => (stay.checked = !stay.checked),
    };
    grid = make();
    grid.openMenu([{ label: 'Go', action: plain }, stay], { x: 0, y: 0 });
    const rows = () => menu()!.querySelectorAll<HTMLElement>('.gn-menu-item');
    rows()[1].click();
    expect(rows()[1].getAttribute('aria-checked')).toBe('true');
    rows()[0].click();
    expect(plain).toHaveBeenCalledTimes(1);
    expect(menu()).toBeNull();
  });

  it('can be turned off, customized, or replaced by a handler', () => {
    grid = make({ headerMenu: false });
    expect(rightClick(header('name')).defaultPrevented).toBe(false);
    expect(menu()).toBeNull();
    grid.destroy();
    host.remove();

    const action = vi.fn();
    grid = make({
      headerMenu: ({ items, column }) => [
        ...items.filter((i) => i === 'separator' || !i.id?.startsWith('pin')),
        'separator',
        { id: 'copy', label: `Copy ${column.colId}`, action },
      ],
    });
    rightClick(header('team'));
    expect(ids()).not.toContain('pinLeft');
    item('copy').click();
    expect(action).toHaveBeenCalledOnce();

    grid.on('headerContextMenu', (e) => e.event.preventDefault());
    rightClick(header('team'));
    expect(menu()).toBeNull();
  });

  it('moves with the keyboard and closes on Escape', () => {
    grid = make();
    rightClick(header('name'));
    const key = (k: string) =>
      document.activeElement!.dispatchEvent(
        new KeyboardEvent('keydown', { key: k, bubbles: true }),
      );
    expect((document.activeElement as HTMLElement).dataset.id).toBe('sortAsc');
    key('ArrowDown');
    expect((document.activeElement as HTMLElement).dataset.id).toBe('sortDesc');
    key('ArrowDown'); // clearSort is disabled: skipped
    expect((document.activeElement as HTMLElement).dataset.id).toBe('filter');
    key('Escape');
    expect(menu()).toBeNull();
  });
});

describe('openMenu', () => {
  it('shows any items in the grid style', () => {
    grid = make();
    const action = vi.fn();
    grid.openMenu([{ label: 'Hello', icon: '<b>★</b>', hint: 'Ctrl+H', action }], { x: 5, y: 5 });
    expect(menu()?.querySelector('.gn-menu-icon b')?.textContent).toBe('★');
    (menu()!.querySelector('.gn-menu-item') as HTMLElement).click();
    expect(action).toHaveBeenCalledOnce();
    grid.openMenu([{ label: 'x' }], { x: 5, y: 5 });
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(menu()).toBeNull();
  });
});

describe('group header menu', () => {
  const grouped = (options: Partial<GridOptions<Row>> = {}) =>
    make({
      columns: [
        { field: 'name' },
        { header: 'Detail', children: [{ field: 'team' }, { field: 'qty', type: 'number' }] },
      ],
      ...options,
    });
  const groupHeader = () => host.querySelector<HTMLElement>('.gn-header-group')!;
  const pinnedOf = () => grid.getColumns().map((c) => `${c.colId}:${c.pinned ?? '-'}`);

  it('pins, autosizes and hides the whole group', () => {
    grid = grouped();
    expect(rightClick(groupHeader()).defaultPrevented).toBe(true);
    expect(ids()).toEqual([
      'sortAsc',
      'sortDesc',
      'clearSort',
      'pinLeft',
      'pinRight',
      'unpin',
      'autosize',
      'autosizeAll',
      'hide',
      'columns',
    ]);
    item('pinLeft').click();
    expect(pinnedOf()).toEqual(['team:left', 'qty:left', 'name:-']);

    rightClick(groupHeader());
    expect(item('pinLeft').getAttribute('aria-checked')).toBe('true');
    item('hide').click();
    expect(
      grid
        .getColumns()
        .filter((c) => !c.hidden)
        .map((c) => c.colId),
    ).toEqual(['name']);
  });

  it('sorts by the first column of the group, as its header does', () => {
    grid = grouped();
    rightClick(groupHeader());
    item('sortDesc').click();
    expect(grid.getSortModel()).toEqual([{ colId: 'team', dir: 'desc' }]);
    rightClick(groupHeader());
    expect(item('sortDesc').getAttribute('aria-checked')).toBe('true');
  });

  it('can be changed, replaced or turned off', () => {
    grid = grouped({
      headerGroupMenu: ({ group, columns, items }) => [
        ...items.filter((i) => i === 'separator' || i.id !== 'hide'),
        { id: 'info', label: `${group.header}: ${columns.length}` },
      ],
    });
    rightClick(groupHeader());
    expect(ids()).not.toContain('hide');
    expect(item('info').textContent).toContain('Detail: 2');
    grid.closeMenu();

    const off = grid.on('headerGroupContextMenu', (e) => e.event.preventDefault());
    rightClick(groupHeader());
    expect(menu()).toBeNull();
    off();

    grid.setOptions({ headerGroupMenu: false });
    rightClick(groupHeader());
    expect(menu()).toBeNull();
  });
});

describe('placing pop-ups inside a transformed page', () => {
  it('measures where (0, 0) lands with a probe, not with the opening menu', async () => {
    const { placeFixed } = await import('../src/ui/elements');
    const wrap = document.createElement('div');
    document.body.appendChild(wrap);
    const menu = document.createElement('div');
    wrap.appendChild(menu);
    // the page is moved by a transform (40, 120); the menu's opening animation lifts it 3 px
    const rect = (x: number, y: number) => ({ x, y, left: x, top: y }) as DOMRect;
    const spy = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: HTMLElement) {
        return this === menu ? rect(40, 117) : rect(40, 120);
      });
    placeFixed(menu, 100, 200);
    spy.mockRestore();
    expect(menu.style.left).toBe('60px');
    expect(menu.style.top).toBe('80px');
    expect(wrap.children.length).toBe(1); // the probe is gone
    wrap.remove();
  });
});
