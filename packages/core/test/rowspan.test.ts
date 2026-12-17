import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type Grid, type GridOptions } from '../src';
import { rowSpanRuns } from '../src/model/rowspan';

interface Row {
  id: number;
  order: string;
  /** Rows the order cell spans, on the order's first row. */
  lines?: number;
  item: string;
  qty: number;
}

let host: HTMLElement;
let grid: Grid<Row>;

// two orders of three and two lines, then a single line
const data = (): Row[] => [
  { id: 1, order: 'A-1', lines: 3, item: 'bolts', qty: 1 },
  { id: 2, order: '', item: 'nuts', qty: 2 },
  { id: 3, order: '', item: 'washers', qty: 3 },
  { id: 4, order: 'B-2', lines: 2, item: 'pipe', qty: 4 },
  { id: 5, order: '', item: 'valve', qty: 5 },
  { id: 6, order: 'C-3', item: 'hose', qty: 6 },
];

function make(options: Partial<GridOptions<Row>> = {}): Grid<Row> {
  host = document.createElement('div');
  document.body.appendChild(host);
  grid = createGrid<Row>(host, {
    columns: [
      { field: 'order', rowSpan: (p) => p.row.lines ?? 1, editable: true },
      { field: 'item', editable: true },
      { field: 'qty', type: 'number', editable: true },
    ],
    rowData: data(),
    getRowId: (r) => r.id,
    ...options,
  });
  return grid;
}

afterEach(() => {
  grid?.destroy();
  host?.remove();
});

const cell = (row: number, col: number) =>
  host.querySelector<HTMLElement>(`.gn-row[data-r="${row}"] .gn-cell[data-c="${col}"]`);
const key = (k: string, init: KeyboardEventInit = {}) =>
  grid.elements.scroller.dispatchEvent(
    new KeyboardEvent('keydown', { key: k, bubbles: true, ...init }),
  );

describe('rowSpanRuns', () => {
  it('cuts spans at rows that cannot join and at the end', () => {
    const runs = rowSpanRuns(
      6,
      (i) => [3, 1, 1, 4, 1, 1][i],
      (i) => i !== 2 && i !== 5,
    );
    expect([...runs.start]).toEqual([0, 0, 2, 3, 3, 5]);
    expect([...runs.end]).toEqual([1, 1, 2, 4, 4, 5]);
  });
});

describe('row spans', () => {
  it('draws one tall cell with aria-rowspan and hides the cells under it', () => {
    make();
    const a = cell(0, 0)!;
    expect(a.textContent).toBe('A-1');
    expect(a.classList.contains('gn-cell-rowspan')).toBe(true);
    expect(a.getAttribute('aria-rowspan')).toBe('3');
    expect(a.style.height).toBe(`${3 * 34}px`);
    for (const r of [1, 2]) {
      expect(cell(r, 0)!.classList.contains('gn-cell-merged-cont')).toBe(true);
      expect(cell(r, 0)!.getAttribute('aria-hidden')).toBe('true');
    }
    expect(cell(3, 0)!.getAttribute('aria-rowspan')).toBe('2');
    expect(cell(5, 0)!.hasAttribute('aria-rowspan')).toBe(false);
  });

  it('is one focus stop: arrows land on its first row and step over it', () => {
    make();
    grid.setFocusedCell(2, 'item');
    key('ArrowLeft'); // into the span from a row it covers: steps past it, nothing left
    expect(grid.getFocusedCell()).toMatchObject({ rowIndex: 2, colIndex: 1 });
    grid.setFocusedCell(2, 'order'); // a position under the span lands on its first row
    expect(grid.getFocusedCell()).toMatchObject({ rowIndex: 0, colIndex: 0 });
    expect(cell(0, 0)!.classList.contains('gn-cell-focus')).toBe(true);
    key('ArrowDown');
    expect(grid.getFocusedCell()).toMatchObject({ rowIndex: 3, colIndex: 0 });
    key('ArrowUp'); // from below into the span
    expect(grid.getFocusedCell()).toMatchObject({ rowIndex: 0, colIndex: 0 });
  });

  it('takes a click anywhere on the span as a click on its first row', () => {
    make();
    // jsdom puts every box at 0: y = 2.5 rows is over the third row of the span
    cell(0, 0)!.dispatchEvent(
      new MouseEvent('mousedown', { bubbles: true, button: 0, clientY: 2 * 34 + 5 }),
    );
    expect(grid.getFocusedCell()).toMatchObject({ rowIndex: 0, colIndex: 0 });
  });

  it('lets Tab walk a covered row without looping back to the span', () => {
    make();
    grid.setFocusedCell(2, 'qty');
    key('Tab'); // wraps to row 3, whose first cell is the B-2 span's own row
    expect(grid.getFocusedCell()).toMatchObject({ rowIndex: 3, colIndex: 0 });
    grid.setFocusedCell(1, 'item');
    key('Tab', { shiftKey: true }); // back from item on a covered row: nothing before the span
    expect(grid.getFocusedCell()).toMatchObject({ rowIndex: 1, colIndex: 1 });
  });

  it('edits the value of its first row and Enter moves below the whole span', () => {
    make();
    grid.setFocusedCell(1, 'order');
    expect(grid.startEditing()).toBe(true);
    const input = cell(0, 0)!.querySelector<HTMLInputElement>('input.gn-editor')!;
    input.value = 'A-9';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(grid.getRowData().map((r) => r.order)).toEqual(['A-9', '', '', 'B-2', '', 'C-3']);
    expect(grid.getFocusedCell()).toMatchObject({ rowIndex: 3, colIndex: 0 });
    expect(cell(0, 0)!.textContent).toBe('A-9');
  });

  it('makes covered cells read-only for paste and clear', () => {
    make();
    grid.setSelectedRange({ startRow: 0, endRow: 2, startCol: 0, endCol: 0 });
    grid.pasteText('X');
    expect(grid.getRowData().map((r) => r.order)).toEqual(['X', '', '', 'B-2', '', 'C-3']);
  });

  it('grows a range to the whole span and copies blanks under it', () => {
    make();
    grid.setFocusedCell(1, 'item');
    key('ArrowLeft', { shiftKey: true });
    expect(grid.getSelectedRange()).toEqual({ startRow: 0, endRow: 2, startCol: 0, endCol: 1 });
    expect(grid.getSelectionText()).toBe('A-1\tbolts\n\tnuts\n\twashers');
  });

  it('keeps the span while any of its rows is in view', () => {
    const rows = Array.from({ length: 100 }, (_, i) => ({
      id: i + 1,
      order: i === 30 ? 'BIG' : `o${i}`,
      lines: i === 30 ? 20 : 1,
      item: `i${i}`,
      qty: i,
    }));
    make({ rowData: rows });
    expect(cell(30, 0)).not.toBeNull();
    // rows 0..~36 are drawn; scroll so the first drawn row is inside the span
    grid.elements.scroller.scrollTop = 45 * 34;
    grid.elements.scroller.dispatchEvent(new Event('scroll'));
    grid.scrollToRow(45);
    expect(cell(5, 0)).toBeNull();
    const big = cell(30, 0)!;
    expect(big.textContent).toBe('BIG');
    expect(big.style.height).toBe(`${20 * 34}px`);
  });

  it('stops at group rows and works in a pinned column', () => {
    make({
      columns: [
        { field: 'order', pinned: 'left', rowSpan: (p) => p.row.lines ?? 1 },
        { field: 'item' },
        { field: 'qty' },
      ],
      groupBy: ['qty'],
      groupDefaultExpanded: true,
    });
    // every group holds one row: no span may cross a group row
    expect(host.querySelectorAll('.gn-cell-rowspan')).toHaveLength(0);
    grid.setOptions({ groupBy: [] });
    const pinned = host.querySelector<HTMLElement>('.gn-pane-left .gn-cell-rowspan')!;
    expect(pinned.textContent).toBe('A-1');
  });

  it('wins over merge on the same column, and merge still works beside it', () => {
    make({
      columns: [
        { field: 'order', merge: true, rowSpan: (p) => p.row.lines ?? 1 },
        { field: 'item', merge: () => true },
      ],
    });
    expect(cell(0, 0)!.getAttribute('aria-rowspan')).toBe('3');
    expect(cell(0, 1)!.classList.contains('gn-cell-merged')).toBe(true);
    expect(cell(0, 1)!.classList.contains('gn-cell-rowspan')).toBe(false);
  });

  it('exports merged cells to Excel and blanks to CSV', () => {
    make();
    const xml = new TextDecoder().decode(grid.getExcelBytes());
    expect(xml).toContain('<mergeCell ref="A2:A4"/>');
    expect(xml).toContain('<mergeCell ref="A5:A6"/>');
    expect(
      grid
        .getCsv()
        .split('\r\n')
        .map((l) => l.split(',')[0]),
    ).toEqual(['order', 'A-1', '', '', 'B-2', '', 'C-3']);
  });

  it('prints each span once with rowspan', () => {
    make();
    const html = grid.getPrintHtml();
    expect(html).toContain('<td rowspan="3" class="a-left">A-1</td>');
    expect(html).toContain('<td rowspan="2" class="a-left">B-2</td>');
    // rows under a span have one cell fewer
    expect(html).toContain('<tr><td class="a-left">nuts</td>');
  });

  it('draws each span once in the PDF, again at the top of a new page', () => {
    const rows = Array.from({ length: 120 }, (_, i) => ({
      id: i + 1,
      order: i === 0 ? 'ALL' : '',
      lines: i === 0 ? 120 : 1,
      item: `i${i}`,
      qty: i,
    }));
    make({ rowData: rows });
    const pdf = Array.from(grid.getPdfBytes({ compress: false }), (c) =>
      String.fromCharCode(c),
    ).join('');
    const pages = (pdf.match(/\/Type \/Page /g) ?? []).length;
    expect(pages).toBeGreaterThan(1);
    // once per page, not once per row
    expect((pdf.match(/\(ALL\) Tj/g) ?? []).length).toBe(pages);
  });

  it('leaves grids without rowSpan alone', () => {
    make({ columns: [{ field: 'order' }, { field: 'item' }] });
    expect(host.querySelectorAll('.gn-cell-merged, [aria-rowspan]')).toHaveLength(0);
  });
});
