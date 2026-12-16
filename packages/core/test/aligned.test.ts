import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createGrid, type ColumnDef, type Grid, type GridOptions } from '../src';

interface Row {
  id: number;
  a: string;
  b: string;
  c: string;
  total?: number;
}

const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
let hosts: HTMLElement[] = [];
let grids: Grid<Row>[] = [];

beforeEach(() => {
  // jsdom has no layout: give every grid's scroller a width
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    get(this: HTMLElement) {
      return this.classList.contains('gn-scroller') ? 800 : 0;
    },
  });
});

afterEach(() => {
  for (const g of grids) g.destroy();
  for (const h of hosts) h.remove();
  grids = [];
  hosts = [];
  if (original) Object.defineProperty(HTMLElement.prototype, 'clientWidth', original);
});

const columns: ColumnDef<Row>[] = [
  { field: 'a', width: 100 },
  { field: 'b', width: 200 },
  { field: 'c', width: 100 },
];

function make(options: Partial<GridOptions<Row>> = {}): Grid<Row> {
  const host = document.createElement('div');
  document.body.appendChild(host);
  hosts.push(host);
  const grid = createGrid<Row>(host, {
    columns,
    rowData: [{ id: 1, a: 'x', b: 'y', c: 'z' }],
    getRowId: (r) => r.id,
    fitColumns: false,
    ...options,
  });
  grids.push(grid);
  return grid;
}

const layout = (g: Grid<Row>) =>
  g
    .getColumns()
    .map(
      (c) => `${c.colId}:${c.width}${c.hidden ? ':hidden' : ''}${c.pinned ? `:${c.pinned}` : ''}`,
    );
const order = (g: Grid<Row>) =>
  g
    .getColumns()
    .filter((c) => !c.hidden)
    .map((c) => c.colId);

describe('aligned grids', () => {
  it('takes the layout of the first grid listed when it joins', () => {
    const main = make();
    main.setColumnWidth('b', 260);
    const totals = make({
      alignedGrids: [main],
      columns: columns.map((c) => ({ ...c, width: 50 })),
    });
    expect(layout(totals)).toEqual(['a:100', 'b:260', 'c:100']);
    expect(layout(main)).toEqual(['a:100', 'b:260', 'c:100']);
    expect(main.getAlignedGrids()).toEqual([totals]);
    expect(totals.getAlignedGrids()).toEqual([main]);
  });

  it('follows widths both ways', () => {
    const main = make();
    const totals = make({ alignedGrids: [main] });
    main.setColumnWidth('a', 150);
    expect(layout(totals)[0]).toBe('a:150');
    totals.setColumnWidth('c', 90);
    expect(layout(main)[2]).toBe('c:90');
  });

  it('follows order, visibility and pinning for shared columns only', () => {
    const main = make();
    // the totals grid has a column of its own: it keeps its place
    const totals = make({
      alignedGrids: [main],
      columns: [...columns.slice(0, 2), { field: 'total', width: 70 }, columns[2]],
    });
    main.moveColumn('c', 0);
    expect(order(main)).toEqual(['c', 'a', 'b']);
    expect(order(totals)).toEqual(['c', 'a', 'total', 'b']);
    main.setColumnVisible('a', false);
    expect(order(totals)).toEqual(['c', 'total', 'b']);
    main.setColumnPinned('b', 'left');
    expect(totals.getColumns().find((c) => c.colId === 'b')!.pinned).toBe('left');
    expect(order(totals)[0]).toBe('b');
  });

  it('copies horizontal scroll', () => {
    const main = make();
    const totals = make({ alignedGrids: [main] });
    main.elements.scroller.scrollLeft = 120;
    main.elements.scroller.dispatchEvent(new Event('scroll'));
    expect(totals.elements.scroller.scrollLeft).toBe(120);
  });

  it('passes changes along a chain', () => {
    const a = make();
    const b = make({ alignedGrids: [a] });
    const c = make({ alignedGrids: [b] });
    a.setColumnWidth('b', 222);
    expect(layout(c)[1]).toBe('b:222');
    c.setColumnWidth('a', 111);
    expect(layout(a)[0]).toBe('a:111');
    expect(b.getAlignedGrids()).toHaveLength(2);
  });

  it('unlinks on setAlignedGrids([]) and on destroy', () => {
    const main = make();
    const totals = make({ alignedGrids: [main] });
    expect(main.root.classList.contains('gn-aligned')).toBe(true);
    main.setOptions({ theme: 'gn-theme-dark' }); // the root class survives a new theme
    expect(main.root.classList.contains('gn-aligned')).toBe(true);
    totals.setAlignedGrids([]);
    expect(main.getAlignedGrids()).toEqual([]);
    expect(main.root.classList.contains('gn-aligned')).toBe(false);
    main.setColumnWidth('a', 140);
    expect(layout(totals)[0]).toBe('a:100');
    totals.setAlignedGrids([main]);
    expect(layout(totals)[0]).toBe('a:140');
    totals.destroy();
    expect(main.getAlignedGrids()).toEqual([]);
  });

  it('copies a fit to the width, and keeps unlinked grids as they were', () => {
    const main = make({ fitColumns: true });
    expect(layout(main)).toEqual(['a:200', 'b:400', 'c:200']);
    const totals = make({ alignedGrids: [main] });
    expect(layout(totals)).toEqual(['a:200', 'b:400', 'c:200']);
    const alone = make();
    expect(layout(alone)).toEqual(['a:100', 'b:200', 'c:100']);
    expect(alone.root.classList.contains('gn-aligned')).toBe(false);
  });
});
