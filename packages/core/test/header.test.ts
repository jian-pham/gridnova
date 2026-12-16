import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type Grid } from '../src';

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
