import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createGrid, type ColumnDef, type Grid, type GridOptions } from '../src';

type Row = Record<string, number>;

let host: HTMLElement;
let grid: Grid<Row> | undefined;
const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');

/** Pixels per character and per line of the fake text layout below. */
const CHAR = 8;
const LINE = 16;
const PAD = 12;

beforeEach(() => {
  // jsdom has no layout: a header cell measured at height auto is as tall as its text
  // wrapped to the cell's width (padding 10px on each side)
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
    configurable: true,
    get(this: HTMLElement) {
      if (!this.classList.contains('gn-header-cell') || this.style.height !== 'auto') return 0;
      const width = parseFloat(this.style.width) - 20;
      const text = this.querySelector('.gn-header-label')?.textContent ?? '';
      const lines = Math.max(1, Math.ceil((text.length * CHAR) / width));
      return lines * LINE + PAD;
    },
  });
  host = document.createElement('div');
  document.body.appendChild(host);
});

afterEach(() => {
  grid?.destroy();
  grid = undefined;
  host.remove();
  if (original) Object.defineProperty(HTMLElement.prototype, 'offsetHeight', original);
});

function make(columns: ColumnDef<Row>[], options: Partial<GridOptions<Row>> = {}): Grid<Row> {
  grid?.destroy();
  grid = createGrid<Row>(host, {
    columns,
    rowData: [{ a: 1, b: 2, c: 3 }],
    fitColumns: false,
    ...options,
  });
  return grid;
}

const headerHeight = () => parseFloat(host.querySelector<HTMLElement>('.gn-header')!.style.height);
const leaf = (colId: string) =>
  host.querySelector<HTMLElement>(`.gn-header-leaf[data-col-id="${colId}"]`)!;
const box = (cell: HTMLElement) => ({
  top: parseFloat(cell.style.top),
  height: parseFloat(cell.style.height),
});

// 'Quantity ordered by the customer' is 32 characters: 256px of text
const LONG = 'Quantity ordered by the customer';

describe('wrapHeaderText and autoHeaderHeight', () => {
  it('keeps one line of the default height when not asked', () => {
    make([
      { field: 'a', header: LONG, width: 100 },
      { field: 'b', width: 100 },
    ]);
    expect(headerHeight()).toBe(38);
    expect(leaf('a').classList.contains('gn-header-wrap')).toBe(false);
    expect(box(leaf('a')).height).toBe(38);
  });

  it('wraps the text in the same height with wrapHeaderText alone', () => {
    make([{ field: 'a', header: LONG, width: 100, wrapHeaderText: true }, { field: 'b' }]);
    expect(leaf('a').classList.contains('gn-header-wrap')).toBe(true);
    expect(leaf('a').classList.contains('gn-header-autoheight')).toBe(false);
    expect(headerHeight()).toBe(38);
  });

  it('grows the header row to the tallest header', () => {
    // 80px of text per line: 4 lines → 4 * 16 + 12 = 76
    make([
      { field: 'a', header: LONG, width: 100, autoHeaderHeight: true },
      { field: 'b', header: 'Short', width: 100, autoHeaderHeight: true },
      { field: 'c', width: 100 },
    ]);
    expect(leaf('a').classList.contains('gn-header-wrap')).toBe(true);
    expect(headerHeight()).toBe(76);
    // every header of the row takes the row's height
    for (const id of ['a', 'b', 'c']) expect(box(leaf(id))).toEqual({ top: 0, height: 76 });
  });

  it('never goes below headerHeight', () => {
    make([{ field: 'a', header: 'A', width: 100, autoHeaderHeight: true }], {
      headerHeight: 44,
    });
    expect(headerHeight()).toBe(44);
  });

  it('follows the column width', () => {
    const g = make([{ field: 'a', header: LONG, width: 100, autoHeaderHeight: true }]);
    expect(headerHeight()).toBe(76);
    g.setColumnWidth('a', 300); // 280px of text per line: one line
    expect(headerHeight()).toBe(38);
    g.setColumnWidth('a', 150); // 130px: two lines → 44
    expect(headerHeight()).toBe(44);
  });

  it('grows a group row on its own, and the column headers move under it', () => {
    make([
      {
        header: 'Figures reported by the regional offices',
        autoHeaderHeight: true,
        children: [
          { field: 'a', width: 100 },
          { field: 'b', width: 100 },
        ],
      },
      { field: 'c', width: 100 },
    ]);
    const group = host.querySelector<HTMLElement>('.gn-header-group')!;
    // 40 characters = 320px over 180px → 2 lines → 44
    expect(box(group)).toEqual({ top: 0, height: 44 });
    expect(box(leaf('a'))).toEqual({ top: 44, height: 38 });
    // a column without a group spans both rows
    expect(box(leaf('c'))).toEqual({ top: 0, height: 82 });
    expect(headerHeight()).toBe(82);
  });

  it('gives a column without groups the leaf row what its groups do not cover', () => {
    make([
      { header: 'G', children: [{ field: 'a', width: 100 }] },
      { field: 'c', header: LONG, width: 100, autoHeaderHeight: true },
    ]);
    // c needs 76 over two rows: the group row keeps 38, the leaf row takes 38 → no growth
    expect(headerHeight()).toBe(76);
    make([
      { header: 'G', children: [{ field: 'a', width: 100 }] },
      { field: 'c', header: `${LONG} ${LONG}`, width: 100, autoHeaderHeight: true },
    ]);
    // 65 characters = 520px → 7 lines → 124: the leaf row takes 124 - 38 = 86
    expect(headerHeight()).toBe(124);
    expect(box(leaf('a'))).toEqual({ top: 38, height: 86 });
    expect(box(leaf('c'))).toEqual({ top: 0, height: 124 });
  });

  it('takes the flags from defaultColumn, for groups too', () => {
    make(
      [
        {
          header: 'Figures reported by the regional offices',
          children: [{ field: 'a', header: LONG, width: 100 }],
        },
      ],
      { defaultColumn: { autoHeaderHeight: true } },
    );
    const group = host.querySelector<HTMLElement>('.gn-header-group')!;
    expect(group.classList.contains('gn-header-autoheight')).toBe(true);
    // group: 320px over 80px → 4 lines → 76; leaf: 76
    expect(headerHeight()).toBe(152);
  });

  it('puts the filter row and the pinned rows under the grown header', () => {
    make([{ field: 'a', header: LONG, width: 100, autoHeaderHeight: true }], {
      filterRow: true,
      pinnedTopRowData: [{ a: 0 }],
    });
    expect(headerHeight()).toBe(76 + 38);
    const filter = host.querySelector<HTMLElement>('.gn-filter-cell')!;
    expect(box(filter)).toEqual({ top: 76, height: 38 });
    const pinned = host.querySelector<HTMLElement>('.gn-pinned-top')!;
    expect(pinned.style.top).toBe(`${76 + 38}px`);
  });
});
