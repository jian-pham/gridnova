import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createGrid, type Grid, type GridOptions } from '../src';

interface Row {
  id: number;
  name: string;
  group: string;
}

let host: HTMLElement;
let grid: Grid<Row> | undefined;
let calls: Array<{ row: HTMLElement; from: string; to: string; anim: Partial<Animation> }>;
let reduce = false;

beforeEach(() => {
  calls = [];
  reduce = false;
  // jsdom has neither the Web Animations API nor media queries
  (HTMLElement.prototype as unknown as { animate: unknown }).animate = function (
    this: HTMLElement,
    frames: Array<{ transform: string }>,
  ) {
    const anim: Partial<Animation> = {};
    calls.push({ row: this, from: frames[0].transform, to: frames[1].transform, anim });
    return anim as Animation;
  };
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: reduce && q.includes('reduce') }));
  host = document.createElement('div');
  document.body.appendChild(host);
});

afterEach(() => {
  grid?.destroy();
  grid = undefined;
  host.remove();
  delete (HTMLElement.prototype as unknown as { animate?: unknown }).animate;
  vi.unstubAllGlobals();
});

const rows = (n: number): Row[] =>
  Array.from({ length: n }, (_, i) => ({
    id: i,
    name: `r${String(i).padStart(3, '0')}`,
    group: i % 2 ? 'odd' : 'even',
  }));

function make(options: Partial<GridOptions<Row>> = {}): Grid<Row> {
  grid = createGrid<Row>(host, {
    columns: [{ field: 'name' }, { field: 'group' }],
    rowData: rows(4),
    getRowId: (r) => r.id,
    animateRows: true,
    ...options,
  });
  calls = [];
  return grid;
}

/** Center-pane animations as "from → to" offsets. */
const moves = () =>
  calls
    .filter((c) => c.row.parentElement?.classList.contains('gn-pane-center'))
    .map((c) => `${c.row.dataset.r}: ${c.from} → ${c.to}`);

describe('animateRows', () => {
  it('does nothing by default', () => {
    const g = make({ animateRows: undefined });
    g.setSortModel([{ colId: 'name', dir: 'desc' }]);
    expect(calls).toEqual([]);
  });

  it('slides the rows to their place after a sort', () => {
    const g = make();
    g.setSortModel([{ colId: 'name', dir: 'desc' }]);
    // r003 went from the 4th row (102px) to the first, and so on
    expect(moves()).toEqual([
      '0: translateY(102px) → translateY(0px)',
      '1: translateY(68px) → translateY(34px)',
      '2: translateY(34px) → translateY(68px)',
      '3: translateY(0px) → translateY(102px)',
    ]);
  });

  it('keeps a sliding row opaque and on top until it lands', () => {
    const g = make();
    g.setSortModel([{ colId: 'name', dir: 'desc' }]);
    const { row, anim } = calls[0];
    expect(row.classList.contains('gn-row-moving')).toBe(true);
    anim.onfinish!.call(anim as Animation, {} as AnimationPlaybackEvent);
    expect(row.classList.contains('gn-row-moving')).toBe(false);
  });

  it('moves the row in every pane', () => {
    const g = make({ rowNumbers: true });
    g.setSortModel([{ colId: 'name', dir: 'desc' }]);
    const panes = calls.filter((c) => c.row.dataset.r === '0').map((c) => c.row.parentElement);
    expect(panes.map((p) => p?.className)).toEqual([
      'gn-pane gn-pane-left',
      'gn-pane gn-pane-center',
    ]);
  });

  it('slides the rows after a filter and leaves rows that kept their place', () => {
    const g = make();
    g.setFilterModel({ group: { op: 'equals', value: 'odd' } });
    // r001 and r003 move up; nothing else is left
    expect(moves()).toEqual([
      '0: translateY(34px) → translateY(0px)',
      '1: translateY(102px) → translateY(34px)',
    ]);
  });

  it('slides the rows under a new row down', () => {
    const g = make({ newRowPosition: 'top' });
    g.addRows([{ id: 99, name: 'new', group: 'odd' }]);
    // the new row itself just appears
    expect(moves()).toEqual([
      '1: translateY(0px) → translateY(34px)',
      '2: translateY(34px) → translateY(68px)',
      '3: translateY(68px) → translateY(102px)',
      '4: translateY(102px) → translateY(136px)',
    ]);
  });

  it('slides the rows after a group closes', () => {
    const g = make({ groupBy: ['group'], groupDefaultExpanded: true });
    // [even, r000, r002, odd, r001, r003]
    g.toggleNode(g.getNodeAt(0)!, false);
    // the odd group and its rows move up under the closed group
    expect(moves()).toEqual([
      '1: translateY(102px) → translateY(34px)',
      '2: translateY(136px) → translateY(68px)',
      '3: translateY(170px) → translateY(102px)',
    ]);
  });

  it('does not slide rows from or to the buffer drawn outside the view', () => {
    // without layout 30 rows are in view, and 6 more are drawn below as a buffer
    const g = make({ rowData: rows(40) });
    g.setSortModel([{ colId: 'name', dir: 'desc' }]);
    const slid = moves().map((m) => Number(m.split(':')[0]));
    // r035 (buffer) to row 4 would cross the whole view; r005 to row 34 would leave it
    expect(slid).not.toContain(4);
    expect(slid).not.toContain(34);
    // r010 to row 29: in view on both ends
    expect(slid).toContain(29);
  });

  it('does not animate rows that come from outside the viewport', () => {
    const g = make({ rowData: rows(200) });
    g.setSortModel([{ colId: 'name', dir: 'desc' }]);
    // without layout 30 rows (+ 6 buffer) are drawn: the last rows were never on screen
    expect(moves()).toEqual([]);
  });

  it('stays still when the system asks for reduced motion', () => {
    reduce = true;
    const g = make();
    g.setSortModel([{ colId: 'name', dir: 'desc' }]);
    expect(calls).toEqual([]);
  });
});
