import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type ColumnDef, type Grid } from '../src';

type Row = Record<string, number>;
let host: HTMLElement;
let grid: Grid<Row>;

afterEach(() => {
  grid.destroy();
  host.remove();
});

describe('group header highlight', () => {
  it('follows the selected range', () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    grid = createGrid<Row>(host, {
      columns: [
        { field: 'a' },
        { header: 'G', children: [{ field: 'b' }, { field: 'c' }] },
        { field: 'd' },
      ],
      rowData: [
        { a: 1, b: 2, c: 3, d: 4 },
        { a: 5, b: 6, c: 7, d: 8 },
      ],
    });
    const group = host.querySelector<HTMLElement>('.gn-header-group')!;
    expect(group.textContent).toBe('G');

    grid.setSelectedRange({ startRow: 0, endRow: 1, startCol: 0, endCol: 3 });
    expect(group.classList.contains('gn-header-active')).toBe(true);

    grid.setSelectedRange({ startRow: 0, endRow: 1, startCol: 2, endCol: 3 });
    expect(group.classList.contains('gn-header-active')).toBe(false);
    expect(group.classList.contains('gn-header-partial')).toBe(true);

    grid.setSelectedRange({ startRow: 0, endRow: 1, startCol: 3, endCol: 3 });
    expect(group.classList.contains('gn-header-partial')).toBe(false);
  });
});

describe('row hover', () => {
  it('marks the row in every pane', () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    grid = createGrid<Row>(host, {
      columns: [{ field: 'a', pinned: 'left' }, { field: 'b' }, { field: 'c', pinned: 'right' }],
      rowData: [
        { a: 1, b: 2, c: 3 },
        { a: 4, b: 5, c: 6 },
      ],
      rowNumbers: true,
    });
    const hovered = () =>
      [...host.querySelectorAll<HTMLElement>('.gn-row-hover')].map((r) => r.dataset.r);
    const centerCell = host.querySelector('.gn-pane-center .gn-row[data-r="1"] .gn-cell')!;
    centerCell.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    expect(hovered()).toEqual(['1', '1', '1']);
    host.querySelector('.gn-body')!.dispatchEvent(new MouseEvent('mouseleave'));
    expect(hovered()).toEqual([]);
  });

  const hoverGrid = () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    grid = createGrid<Row>(host, {
      columns: [{ field: 'a' }, { field: 'b' }],
      rowData: [
        { a: 1, b: 2 },
        { a: 3, b: 4 },
        { a: 5, b: 6 },
      ],
      enableRangeSelection: true,
    });
    const hovered = () =>
      [...host.querySelectorAll<HTMLElement>('.gn-row-hover')].map((r) => r.dataset.r);
    const over = (r: number) =>
      host
        .querySelector(`.gn-row[data-r="${r}"] .gn-cell`)!
        .dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    return { hovered, over };
  };

  it('hides the tint while a cell range is selected', () => {
    const { hovered, over } = hoverGrid();
    over(1);
    expect(hovered()).toEqual(['1']);
    grid.setSelectedRange({ startRow: 0, endRow: 2, startCol: 0, endCol: 1 });
    expect(hovered()).toEqual([]);
    over(2);
    expect(hovered()).toEqual([]);
    grid.setSelectedRange(null);
    expect(hovered()).toEqual(['2']);
  });

  it('hides the tint after a navigation key until the mouse moves', () => {
    const { hovered, over } = hoverGrid();
    over(1);
    host
      .querySelector('.gn-grid, [role="grid"]')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(hovered()).toEqual([]);
    over(2);
    expect(hovered()).toEqual([]);
    const move = new MouseEvent('mousemove', { bubbles: true });
    Object.defineProperty(move, 'movementX', { value: 3 });
    host.querySelector('.gn-body')!.dispatchEvent(move);
    expect(hovered()).toEqual(['2']);
  });
});

describe('sorting from the header', () => {
  it('keeps the header cells and the rows, and swaps only the sort marks', () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    grid = createGrid<Row>(host, {
      columns: [{ field: 'a' }, { field: 'b' }],
      rowData: [
        { a: 2, b: 1 },
        { a: 1, b: 2 },
        { a: 3, b: 3 },
      ],
    });
    const header = (c: string) =>
      host.querySelector<HTMLElement>(`.gn-header-leaf[data-col-id="${c}"]`)!;
    const a = header('a');
    const b = header('b');
    const rows = [...host.querySelectorAll('.gn-pane-center .gn-row')];
    grid.setSortModel([{ colId: 'a', dir: 'asc' }]);
    expect(header('a')).toBe(a);
    expect(a.querySelector('.gn-sort-asc')).not.toBeNull();
    expect(a.getAttribute('aria-sort')).toBe('ascending');
    expect([...host.querySelectorAll('.gn-pane-center .gn-row')].sort()).toEqual(rows.sort());
    const shown = () =>
      [...host.querySelectorAll<HTMLElement>('.gn-pane-center .gn-row')]
        .sort((x, y) => Number(x.dataset.r) - Number(y.dataset.r))
        .map((r) => r.querySelector('.gn-cell')!.textContent);
    expect(shown()).toEqual(['1', '2', '3']);
    grid.setSortModel([{ colId: 'b', dir: 'desc' }]);
    expect(header('b')).toBe(b);
    expect(a.querySelector('.gn-sort')).toBeNull();
    expect(a.hasAttribute('aria-sort')).toBe(false);
    expect(b.querySelector('.gn-sort-desc')).not.toBeNull();
    expect(b.querySelector('.gn-sort')!.previousElementSibling?.className).toBe('gn-header-label');
    expect(shown()).toEqual(['3', '1', '2']);
  });
});

describe('sorting from a group header', () => {
  const make = (columns: ColumnDef<Row>[]) => {
    host = document.createElement('div');
    document.body.appendChild(host);
    grid = createGrid<Row>(host, {
      columns,
      rowData: [
        { a: 2, b: 1, c: 3 },
        { a: 1, b: 2, c: 1 },
      ],
    });
  };
  const group = () => host.querySelector<HTMLElement>('.gn-header-group')!;
  const click = (init: MouseEventInit = {}) =>
    group()
      .querySelector('.gn-header-label')!
      .dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...init }));

  it('sorts by the first column that can sort, like a click on that column', () => {
    make([
      { field: 'a' },
      { header: 'G', children: [{ field: 'b', sortable: false }, { field: 'c' }] },
    ]);
    expect(group().classList).toContain('gn-sortable');
    click();
    expect(grid.getSortModel()).toEqual([{ colId: 'c', dir: 'asc' }]);
    click();
    expect(grid.getSortModel()).toEqual([{ colId: 'c', dir: 'desc' }]);
    grid.setSortModel([{ colId: 'a', dir: 'asc' }]);
    click({ shiftKey: true });
    expect(grid.getSortModel()).toEqual([
      { colId: 'a', dir: 'asc' },
      { colId: 'c', dir: 'asc' },
    ]);
  });

  it('does not sort when the click handler prevents it or the group is not sortable', () => {
    make([{ header: 'G', children: [{ field: 'b' }, { field: 'c' }] }]);
    const off = grid.on('headerGroupClick', (e) => e.event.preventDefault());
    click();
    expect(grid.getSortModel()).toEqual([]);
    off();
    grid.destroy();
    host.remove();
    make([{ header: 'G', sortable: false, children: [{ field: 'b' }] }]);
    expect(group().classList).not.toContain('gn-sortable');
    click();
    expect(grid.getSortModel()).toEqual([]);
  });
});

describe('row-number header', () => {
  it('selects every cell, painting the special columns too', () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    grid = createGrid<Row>(host, {
      columns: [{ field: 'a' }, { field: 'b' }],
      rowData: [
        { a: 1, b: 2 },
        { a: 3, b: 4 },
        { a: 5, b: 6 },
      ],
      checkboxColumn: true,
      rowNumbers: true,
      statusColumn: true,
      enableRangeSelection: true,
    });
    const corner = host.querySelector<HTMLElement>('.gn-header-leaf[data-col-id="__rownum"]')!;
    expect(corner.textContent).toBe('#');
    corner.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    // the range holds the data columns only, so copy and fill never touch the special ones
    expect(grid.getSelectedRange()).toMatchObject({
      startRow: 0,
      endRow: 2,
      startCol: 3,
      endCol: 4,
    });
    for (const special of ['check', 'rownum', 'status']) {
      const cells = [...host.querySelectorAll(`.gn-cell-${special}`)];
      expect(cells.length).toBe(3);
      expect(cells.every((c) => c.matches('.gn-cell-range, .gn-cell-range-active'))).toBe(true);
    }
    const active = [...host.querySelectorAll<HTMLElement>('.gn-header-leaf.gn-header-active')];
    expect(active.map((h) => h.dataset.colId)).toEqual([
      '__check',
      '__rownum',
      '__status',
      'a',
      'b',
    ]);
  });
});

describe('moving a column out of its header group', () => {
  it('keeps its own group header, splitting the groups', () => {
    // jsdom has no layout: read rects from the inline left / width styles
    const proto = HTMLElement.prototype as any;
    const original = proto.getBoundingClientRect;
    proto.getBoundingClientRect = function (this: HTMLElement) {
      const left = parseFloat(this.style.left) || 0;
      const width = parseFloat(this.style.width) || 0;
      return { left, right: left + width, width, top: 0, bottom: 30, height: 30 };
    };
    try {
      host = document.createElement('div');
      document.body.appendChild(host);
      grid = createGrid<Row>(host, {
        columns: [
          { field: 'code', pinned: 'left' },
          { header: 'Customer', children: [{ field: 'name', width: 170 }, { field: 'region' }] },
          { header: 'Line', children: [{ field: 'product' }, { field: 'qty', width: 80 }] },
        ],
        rowData: [{}],
        rowNumbers: true,
      });
      const leaf = (id: string) =>
        host.querySelector<HTMLElement>(`.gn-header-leaf[data-col-id="${id}"]`)!;
      const x = parseFloat(leaf('region').style.left) + 20; // left half of Region
      leaf('qty').dispatchEvent(
        new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 500 }),
      );
      document.dispatchEvent(new MouseEvent('mousemove', { clientX: x }));
      document.dispatchEvent(new MouseEvent('mouseup', { clientX: x }));

      expect(grid.getColumns().map((c) => c.colId)).toEqual([
        'code',
        'name',
        'qty',
        'region',
        'product',
      ]);
      const groups = [...host.querySelectorAll<HTMLElement>('.gn-pane-center .gn-header-group')];
      expect(groups.map((g) => g.textContent)).toEqual(['Customer', 'Line', 'Customer', 'Line']);
    } finally {
      proto.getBoundingClientRect = original;
    }
  });
});
