import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createGrid, type Grid, type GridOptions } from '../src';

interface Row {
  id: number;
  region: string;
  product: string;
  qty: number;
}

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
});

// region A: rows 1–10, region B: rows 11–20; products alternate within a region
const rows: Row[] = Array.from({ length: 20 }, (_, i) => ({
  id: i + 1,
  region: i < 10 ? 'A' : 'B',
  product: i % 10 < 5 ? 'p' : 'q',
  qty: i,
}));

function make(options: Partial<GridOptions<Row>> = {}): Grid<Row> {
  grid = createGrid<Row>(host, {
    columns: [
      { field: 'region' },
      { field: 'product' },
      { field: 'qty', type: 'number', aggregate: 'sum' },
    ],
    rowData: rows,
    getRowId: (r) => r.id,
    groupBy: ['region'],
    groupDefaultExpanded: true,
    stickyGroupRows: true,
    ...options,
  });
  return grid;
}

const RH = 34;
const layer = () => host.querySelector<HTMLElement>('.gn-sticky-groups')!;
const stuck = () =>
  [...layer().querySelectorAll<HTMLElement>('.gn-pane-center > .gn-row')].map((r) => ({
    r: Number(r.dataset.r),
    y: r.style.transform,
  }));

function scrollTo(g: Grid<Row>, y: number): void {
  g.elements.scroller.scrollTop = y;
  g.refresh();
}

describe('stickyGroupRows', () => {
  it('is off by default', () => {
    const g = make({ stickyGroupRows: undefined });
    scrollTo(g, RH * 3);
    expect(layer().style.display).toBe('none');
    expect(stuck()).toEqual([]);
  });

  it('shows nothing while the group row is in its own place', () => {
    const g = make();
    scrollTo(g, 0);
    expect(layer().style.display).toBe('none');
    // display: [A, 1..10, B, 11..20]; B at 11 * 34 exactly at the top is in place
    scrollTo(g, RH * 11);
    expect(stuck()).toEqual([]);
  });

  it('keeps the group row of the rows in view under the header', () => {
    const g = make();
    scrollTo(g, RH * 3);
    expect(layer().style.display).toBe('');
    expect(layer().getAttribute('aria-hidden')).toBe('true');
    expect(stuck()).toEqual([{ r: 0, y: 'translateY(0px)' }]);
    const row = layer().querySelector<HTMLElement>('.gn-pane-center > .gn-row')!;
    expect(row.classList.contains('gn-row-group')).toBe(true);
    expect(row.textContent).toContain('A');
    // the layer sits under the header and takes no room
    expect(layer().style.top).toBe('38px');
    expect(layer().style.marginBottom).toBe(`-${RH}px`);
    scrollTo(g, RH * 11 + 5);
    expect(stuck()).toEqual([{ r: 11, y: 'translateY(0px)' }]);
  });

  it('is pushed up by the next group', () => {
    const g = make();
    // row 10 (the last of A) is at the top, 10px of it scrolled away: A ends 24px below
    scrollTo(g, RH * 10 + 10);
    expect(stuck()).toEqual([{ r: 0, y: 'translateY(-10px)' }]);
  });

  it('stacks the parents of nested groups', () => {
    const g = make({ groupBy: ['region', 'product'] });
    // [A(0), p(1), 1..5, q(7), 6..10, B(13), …]
    scrollTo(g, RH * 3);
    expect(stuck().map((s) => s.r)).toEqual([0, 1]);
    expect(stuck()[1].y).toBe(`translateY(${RH}px)`);
    scrollTo(g, RH * 8);
    expect(stuck().map((s) => s.r)).toEqual([0, 7]);
  });

  it('collapses the group on click and keeps its row in place', () => {
    const g = make();
    scrollTo(g, RH * 5);
    const row = layer().querySelector<HTMLElement>('.gn-pane-center > .gn-row')!;
    row.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(g.getNodeAt(0)!.expanded).toBe(false);
    expect(g.elements.scroller.scrollTop).toBe(0);
    expect(g.getDisplayedRowCount()).toBe(2 + 10);
    expect(layer().style.display).toBe('none');
  });

  it('keeps a row scrolled into view below the sticky rows', () => {
    const g = make({ groupBy: ['region', 'product'] });
    scrollTo(g, RH * 12);
    g.ensureVisible(4);
    // two sticky rows (A and p) cover the top of the body
    expect(g.elements.scroller.scrollTop).toBe(RH * 4 - RH * 2);
  });

  it('works with tree data', () => {
    const tree = [
      {
        id: 1,
        name: 'root',
        children: Array.from({ length: 10 }, (_, i) => ({ id: 10 + i, name: `child ${i}` })),
      },
      { id: 2, name: 'other' },
    ];
    grid?.destroy();
    const g = createGrid<Record<string, unknown>>(host, {
      columns: [{ field: 'name' }],
      rowData: tree,
      getRowId: (r) => r.id as number,
      treeData: { defaultExpanded: true },
      stickyGroupRows: true,
    });
    g.elements.scroller.scrollTop = RH * 4;
    g.refresh();
    expect(stuck().map((s) => s.r)).toEqual([0]);
    expect(layer().textContent).toContain('root');
    g.destroy();
  });
});
