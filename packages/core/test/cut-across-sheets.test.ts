import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, linkSheets, type Grid } from '../src';

/**
 * Cutting cells in one sheet of a workbook and pasting them in another moves them, as in
 * Excel: references in every linked sheet that pointed at the cut cells follow them.
 */

type Row = Record<string, unknown> & { id: number };

const hosts: HTMLElement[] = [];
const grids: Grid<any>[] = [];

afterEach(() => {
  for (const g of grids.splice(0)) g.destroy();
  for (const h of hosts.splice(0)) h.remove();
});

function sheet(rowData: Row[]): Grid<Row> {
  const h = document.createElement('div');
  document.body.appendChild(h);
  hosts.push(h);
  const grid = createGrid<Row>(h, {
    columns: [
      { field: 'a', formulas: true },
      ...['b', 'c', 'd'].map((field) => ({ field, type: 'number' as const, formulas: true })),
    ],
    rowData,
    getRowId: (r) => r.id,
    editable: true,
    spreadsheet: { rowNumbers: false },
  });
  grids.push(grid);
  return grid;
}

const core = (grid: Grid<any>) => (grid as any).core;
const col = (grid: Grid<Row>, field: string) => grid.getRowData().map((r) => r[field] ?? null);

/** Cuts a range of `from` as Ctrl+X does (cleared) and pastes it at a cell of `to`. */
function cutPaste(
  from: Grid<Row>,
  range: { startRow: number; endRow: number; startCol: number; endCol: number },
  to: Grid<Row>,
  at: { row: number; col: number; endRow?: number; endCol?: number },
): void {
  from.setSelectedRange(range);
  const text = from.getSelectionText();
  core(from).clipboard.remember(text, true);
  from.clearRange();
  to.setSelectedRange({
    startRow: at.row,
    endRow: at.endRow ?? at.row,
    startCol: at.col,
    endCol: at.endCol ?? at.col,
  });
  to.pasteText(text);
}

function book() {
  const orders = sheet([
    { id: 1, a: 'pen', b: 3, c: 2, d: '=B1*C1' },
    { id: 2, a: 'book', b: 1, c: 12, d: '=B2*C2' },
    { id: 3, a: 'cup', b: 4, c: 5, d: '=SUM(B1:B2)' },
  ]);
  const summary = sheet([
    { id: 1, a: '=Orders!B1+1', b: null, c: '=SUM(Orders!B1:B2)', d: '=SUM(Orders!B1:B3)' },
    { id: 2, a: null, b: null, c: null, d: null },
    { id: 3, a: null, b: null, c: null, d: null },
  ]);
  const notes = sheet([{ id: 1, a: '=Orders!$B$2*2', b: '=Orders!C1', c: null, d: null }]);
  const links = linkSheets({ Orders: orders, Summary: summary, Notes: notes });
  return { orders, summary, notes, links };
}

describe('a cut in one sheet pasted in another', () => {
  it('points every reference to the cut cells at where they went', () => {
    const { orders, summary, notes, links } = book();
    // Orders B1:B2 → Summary B2:B3
    cutPaste(orders, { startRow: 0, endRow: 1, startCol: 1, endCol: 1 }, summary, {
      row: 1,
      col: 1,
    });
    expect(col(summary, 'b')).toEqual([null, 3, 1]);
    // the source sheet's own references get the target sheet's name
    expect(col(orders, 'd')).toEqual(['=Summary!B2*C1', '=Summary!B3*C2', '=SUM(Summary!B2:B3)']);
    expect(orders.getValue(1, 'd')).toBe(6);
    expect(orders.getValue(3, 'd')).toBe(4);
    // references in the target sheet lose the sheet name; a range moved whole moves
    expect(col(summary, 'a')[0]).toBe('=B2+1');
    expect(col(summary, 'c')[0]).toBe('=SUM(B2:B3)');
    // a range only partly cut stays (Excel does the same)
    expect(col(summary, 'd')[0]).toBe('=SUM(Orders!B1:B3)');
    // a third sheet follows too, $ kept
    expect(col(notes, 'a')[0]).toBe('=Summary!$B$3*2');
    expect(col(notes, 'b')[0]).toBe('=Orders!C1');
    expect(notes.getValue(1, 'a')).toBe(2);
    links.dispose();
  });

  it('is one undo step of the target grid; its own rewrites are edits, the others are not', () => {
    const { orders, summary, notes, links } = book();
    cutPaste(orders, { startRow: 0, endRow: 1, startCol: 1, endCol: 1 }, summary, {
      row: 1,
      col: 1,
    });
    // the paste (rows 2 and 3) and the rewritten formula of row 1
    expect(summary.getChanges().changed.map((r) => r.id)).toEqual([1, 2, 3]);
    // the cut cleared rows 1 and 2 of Orders; the rewritten row 3 is not marked
    expect(orders.getChanges().changed.map((r) => r.id)).toEqual([1, 2]);
    expect(notes.getChanges().changed).toEqual([]);
    summary.undo();
    expect(col(summary, 'b')).toEqual([null, null, null]);
    expect(col(summary, 'a')[0]).toBe('=Orders!B1+1');
    expect(col(summary, 'c')[0]).toBe('=SUM(Orders!B1:B2)');
    expect(col(orders, 'd')).toEqual(['=B1*C1', '=B2*C2', '=SUM(B1:B2)']);
    expect(col(notes, 'a')[0]).toBe('=Orders!$B$2*2');
    expect(summary.getChanges().changed).toEqual([]);
    expect(summary.canUndo).toBe(false);
    summary.redo();
    expect(col(orders, 'd')[0]).toBe('=Summary!B2*C1');
    expect(col(summary, 'a')[0]).toBe('=B2+1');
    // the cut itself is an undo step of the source grid: the values come back there
    summary.undo();
    orders.undo();
    expect(col(orders, 'b')).toEqual([3, 1, 4]);
    expect(orders.getValue(1, 'd')).toBe(6);
    links.dispose();
  });

  it('pasted formulas that read other cut cells read them where they went', () => {
    const { orders, summary, links } = book();
    // Orders B1:D1 (D1 = B1*C1) → Summary B2:D2
    cutPaste(orders, { startRow: 0, endRow: 0, startCol: 1, endCol: 3 }, summary, {
      row: 1,
      col: 1,
    });
    expect(summary.getRowData()[1]).toMatchObject({ b: 3, c: 2, d: '=B2*C2' });
    expect(summary.getValue(2, 'd')).toBe(6);
    links.dispose();
  });

  it('rewrites the workbook names and the target grid names, undone with the rest', () => {
    const { orders, summary, links } = book();
    links.defineName('First', '=Orders!B1');
    summary.defineName('Pair', '=Orders!B1:B2');
    cutPaste(orders, { startRow: 0, endRow: 1, startCol: 1, endCol: 1 }, summary, {
      row: 1,
      col: 1,
    });
    expect(links.getNames().First).toBe('=Summary!B2');
    expect(summary.getNames().Pair).toBe('=B2:B3');
    summary.undo();
    expect(links.getNames().First).toBe('=Orders!B1');
    expect(summary.getNames().Pair).toBe('=Orders!B1:B2');
    links.dispose();
  });

  it("rewrites the source grid's own names too, undone with the rest", () => {
    const { orders, summary, links } = book();
    orders.defineName('Firsts', '=B1:B2');
    orders.defineName('Rest', '=B3');
    // a formula of the source reads its own name
    orders.setValue(3, 'a', '=SUM(Firsts)');
    expect(orders.getValue(3, 'a')).toBe(4);
    cutPaste(orders, { startRow: 0, endRow: 1, startCol: 1, endCol: 1 }, summary, {
      row: 1,
      col: 1,
    });
    // a name of the source grid points at the target sheet by name; one not cut stays
    expect(orders.getNames()).toEqual({ Firsts: '=Summary!B2:B3', Rest: '=B3' });
    expect(orders.getValue(3, 'a')).toBe(4);
    summary.undo();
    expect(orders.getNames()).toEqual({ Firsts: '=B1:B2', Rest: '=B3' });
    summary.redo();
    expect(orders.getNames().Firsts).toBe('=Summary!B2:B3');
    summary.undo();
    orders.undo(); // the cut: the values come back
    expect(orders.getValue(3, 'a')).toBe(4);
    links.dispose();
  });

  it('a single cut cell pasted over a range moves to the first cell', () => {
    const { orders, summary, notes, links } = book();
    cutPaste(orders, { startRow: 0, endRow: 0, startCol: 2, endCol: 2 }, summary, {
      row: 1,
      col: 2,
      endRow: 2,
    });
    expect(col(notes, 'b')[0]).toBe('=Summary!C2');
    expect(col(orders, 'd')[0]).toBe('=B1*Summary!C2');
    links.dispose();
  });

  it('leaves the references alone for a copy, and for grids outside the workbook', () => {
    const { orders, summary, links } = book();
    orders.setSelectedRange({ startRow: 0, endRow: 1, startCol: 1, endCol: 1 });
    const text = orders.getSelectionText();
    core(orders).clipboard.remember(text);
    summary.setSelectedRange({ startRow: 1, endRow: 1, startCol: 1, endCol: 1 });
    summary.pasteText(text);
    expect(col(orders, 'd')[0]).toBe('=B1*C1');
    expect(col(summary, 'a')[0]).toBe('=Orders!B1+1');
    const outside = sheet([{ id: 1 }, { id: 2 }]);
    cutPaste(orders, { startRow: 0, endRow: 1, startCol: 1, endCol: 1 }, outside, {
      row: 0,
      col: 1,
    });
    expect(col(outside, 'b')).toEqual([3, 1]);
    expect(col(orders, 'd')[0]).toBe('=B1*C1');
    links.dispose();
  });
});
