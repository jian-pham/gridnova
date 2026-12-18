import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, rewriteReferences, type Grid, type GridOptions } from '../src';

interface Row {
  id: number;
  item: string;
  qty: number;
  price: number;
  total?: unknown;
  [key: string]: unknown;
}

const hosts: HTMLElement[] = [];
const grids: Grid<Row>[] = [];

const rows = (): Row[] => [
  { id: 1, item: 'pen', qty: 3, price: 2, total: '=B1*C1' },
  { id: 2, item: 'book', qty: 1, price: 12, total: '=B2*C2' },
  { id: 3, item: 'cup', qty: 4, price: 5, total: 9 },
  { id: 4, item: 'sum', qty: 0, price: 0, total: '=SUM(D1:D3)' },
];

function host(): HTMLElement {
  const h = document.createElement('div');
  document.body.appendChild(h);
  hosts.push(h);
  return h;
}

function make(options: Partial<GridOptions<Row>> = {}): Grid<Row> {
  const grid = createGrid<Row>(host(), {
    columns: [
      { field: 'item' },
      { field: 'qty', type: 'number', formulas: true },
      { field: 'price', type: 'number', formulas: true },
      { field: 'total', type: 'number', formulas: true },
    ],
    rowData: rows(),
    getRowId: (r) => r.id,
    editable: true,
    spreadsheet: true,
    ...options,
  });
  grids.push(grid);
  return grid;
}

afterEach(() => {
  for (const g of grids.splice(0)) g.destroy();
  for (const h of hosts.splice(0)) h.remove();
});

const cellText = (h: HTMLElement, rowId: number, colId: string) =>
  h.querySelector<HTMLElement>(`.gn-row[data-row-id="${rowId}"] .gn-cell[data-col-id="${colId}"]`)
    ?.textContent;

describe('named ranges', () => {
  it('reads names from the option and from defineName; columns win', () => {
    const grid = make({
      names: { Qtys: 'B1:B4', TaxRate: '0.5' },
      rowData: [
        { id: 1, item: 'a', qty: 2, price: 3, total: '=SUM(Qtys)*TaxRate' },
        { id: 2, item: 'b', qty: 4, price: 1, total: '=qty*Missing' },
      ],
    });
    expect(grid.getValue(1, 'total')).toBe(3);
    // an unknown name reads as an empty field
    expect(grid.getValue(2, 'total')).toBe(0);
    grid.defineName('Missing', '=10');
    expect(grid.getValue(2, 'total')).toBe(40);
    expect(grid.getNames()).toEqual({ Qtys: 'B1:B4', TaxRate: '0.5', Missing: '=10' });
    expect(() => grid.defineName('B2', '1')).toThrow();
  });

  it('catches a name that uses itself', () => {
    const grid = make({
      names: { Loop: 'Loop+1' },
      rowData: [{ id: 1, item: 'a', qty: 2, price: 3, total: '=Loop' }],
    });
    expect(grid.getValue(1, 'total')).toBe('#CYCLE!');
  });

  it('goes to a named range from the name box', () => {
    const grid = make({ names: { Prices: 'C2:C3' } });
    const box = hosts[0].querySelector<HTMLInputElement>('.gn-sheet-name')!;
    box.value = 'Prices';
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(grid.getSelectedRange()).toMatchObject({ startRow: 1, endRow: 2 });
  });
});

describe('arrays and spilling', () => {
  it('works cell by cell on ranges', () => {
    const grid = make({
      rowData: [
        { id: 1, item: 'a', qty: 2, price: 3, total: '=SUM(B1:B2*C1:C2)' },
        { id: 2, item: 'b', qty: 4, price: 5, total: null },
      ],
    });
    expect(grid.getValue(1, 'total')).toBe(26);
  });

  it('spills a range result into the empty cells below and to the right', () => {
    const grid = make({
      rowData: [
        { id: 1, item: 'a', qty: '=SEQUENCE(3, 2)' as unknown as number, price: null as never },
        { id: 2, item: 'b', qty: null as never, price: null as never },
        { id: 3, item: 'c', qty: null as never, price: null as never },
      ],
    });
    expect(grid.getValue(1, 'qty')).toBe(1);
    expect(grid.getValue(1, 'price')).toBe(2);
    expect(grid.getValue(2, 'qty')).toBe(3);
    expect(grid.getValue(3, 'price')).toBe(6);
    expect(cellText(hosts[0], 3, 'price')).toBe('6');
    // a value in the way blocks the spill
    grid.setValue(2, 'price', 99);
    expect(grid.getValue(1, 'qty')).toBe('#SPILL!');
    expect(grid.getValue(2, 'qty')).toBeNull();
  });

  it('gives #SPILL! past the last row', () => {
    const grid = make({
      rowData: [{ id: 1, item: 'a', qty: '=SEQUENCE(2)' as unknown as number, price: 0 }],
    });
    expect(grid.getValue(1, 'qty')).toBe('#SPILL!');
  });
});

describe('serial dates', () => {
  it('reads dates as Excel serial numbers with dateSerials', () => {
    const cols = [
      { field: 'd', type: 'date' as const },
      { field: 'n', type: 'number' as const, formulas: true },
      { field: 'e', type: 'date' as const, formulas: true },
    ];
    const data = [{ d: new Date(2024, 0, 1), n: '=A1*1', e: '=45293' }];
    const off = createGrid(host(), { columns: cols, rowData: structuredClone(data) });
    const on = createGrid(host(), {
      columns: cols,
      rowData: structuredClone(data),
      dateSerials: true,
    });
    grids.push(off as never, on as never);
    expect(on.getValue(on.getNodeAt(0)!.id, 'n')).toBe(45292);
    expect((on.getValue(on.getNodeAt(0)!.id, 'e') as Date).getDate()).toBe(2);
    expect(on.evaluateFormula('YEAR(45292)', data[0])).toBe(2024);
    expect(off.getValue(off.getNodeAt(0)!.id, 'n')).toBe(new Date(2024, 0, 1).getTime());
  });
});

describe('inserting and deleting columns', () => {
  it('inserts a column and moves formulas that point past it', () => {
    const grid = make();
    const id = grid.insertColumn('qty', 'left');
    expect(id).toBe('col1');
    expect(grid.getColumns().map((c) => c.colId)).toEqual([
      'item',
      'col1',
      'qty',
      'price',
      'total',
    ]);
    const data = grid.getRowData();
    expect(data[0].total).toBe('=C1*D1');
    expect(data[3].total).toBe('=SUM(E1:E3)');
    expect(grid.getValue(1, 'total')).toBe(6);
    expect(grid.getValue(4, 'total')).toBe(27);
  });

  it('deletes a column: references to it give #REF!, ranges over it shrink', () => {
    const grid = make({
      rowData: [
        { id: 1, item: 'a', qty: 2, price: 3, total: '=B1*C1' },
        { id: 2, item: 'b', qty: 2, price: 3, total: '=SUM(A2:C2)' },
      ],
    });
    expect(grid.removeColumn('qty')).toBe(true);
    const data = grid.getRowData();
    expect(data[0].total).toBe('=#REF!*B1');
    expect(data[1].total).toBe('=SUM(A2:B2)');
    expect(grid.getValue(1, 'total')).toBe('#REF!');
  });

  it('offers insert, delete, merge and freeze in the cell menu', () => {
    const grid = make();
    const h = hosts[0];
    const cell = h.querySelector<HTMLElement>(
      '.gn-row[data-row-id="2"] .gn-cell[data-col-id="price"]',
    )!;
    cell.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 5, clientY: 5 }));
    const ids = [...document.querySelectorAll<HTMLElement>('.gn-menu-item')].map(
      (e) => e.dataset.id,
    );
    expect(ids).toEqual(
      expect.arrayContaining([
        'insertColumnLeft',
        'insertColumnRight',
        'deleteColumn',
        'freezePanes',
      ]),
    );
    grid.closeMenu();
  });
});

describe('merged cells', () => {
  it('merges a range into one cell that keeps the first value', () => {
    const grid = make();
    const h = hosts[0];
    expect(grid.mergeCells({ startRow: 0, endRow: 1, startCol: 1, endCol: 2 })).toBe(true);
    expect(grid.getMergedCells()).toEqual([
      {
        rowId: '1',
        colId: 'item',
        rowSpan: 2,
        colSpan: 2,
        rowIds: ['1', '2'],
        colIds: ['item', 'qty'],
      },
    ]);
    const anchor = h.querySelector<HTMLElement>(
      '.gn-row[data-row-id="1"] .gn-cell[data-col-id="item"]',
    )!;
    expect(anchor.classList.contains('gn-cell-merged')).toBe(true);
    expect(anchor.getAttribute('aria-colspan')).toBe('2');
    // the covered cells are not drawn on their own, and are read-only
    expect(h.querySelector('.gn-row[data-row-id="1"] .gn-cell[data-col-id="qty"]')).toBeNull();
    grid.setFocusedCell(1, 'qty');
    expect(grid.startEditing(1, 2)).toBe(false);
    expect(grid.unmergeCells({ startRow: 1, endRow: 1, startCol: 2, endCol: 2 })).toBe(true);
    expect(grid.getMergedCells()).toEqual([]);
  });

  it('grows a selection over a merged area and copies covered cells blank', () => {
    const grid = make({ mergeCells: [{ rowId: 1, colId: 'qty', rowSpan: 2, colSpan: 2 }] });
    grid.setSelectedRange({ startRow: 1, endRow: 1, startCol: 3, endCol: 3 });
    grid.setSelectedRange({ startRow: 0, endRow: 1, startCol: 2, endCol: 3 });
    expect(grid.getSelectionText()).toBe('3\t\n\t');
  });

  it('writes merged areas to Excel', () => {
    const grid = make({ mergeCells: [{ rowId: 2, colId: 'item', rowSpan: 2, colSpan: 3 }] });
    const sheet = grid.getExcelSheet();
    expect(sheet.merges).toEqual([{ row: 1, col: 0, rows: 2, cols: 3 }]);
  });
});

describe('freeze panes', () => {
  it('freezes rows into a sticky band and pins columns', () => {
    const grid = make();
    const h = hosts[0];
    // display column 3 is price: the row numbers come first
    grid.freezePanes({ rowIndex: 2, colIndex: 3 });
    expect(grid.getFreeze()).toEqual({ rows: 2, columns: 2 });
    const band = h.querySelector<HTMLElement>('.gn-frozen-rows')!;
    expect(band.style.display).toBe('');
    expect(band.querySelectorAll('.gn-pane-left .gn-row').length).toBe(2);
    expect(h.querySelector('.gn-body .gn-row[data-row-id="1"]')).toBeNull();
    expect(
      grid
        .getColumns()
        .filter((c) => c.pinned === 'left')
        .map((c) => c.colId),
    ).toEqual(['item', 'qty']);
    // a click in the band reaches the cell
    const cell = band.querySelector<HTMLElement>('.gn-cell[data-col-id="price"]')!;
    cell.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    expect(grid.getFocusedCell()).toMatchObject({ rowId: '1', colId: 'price' });
    grid.freezePanes(null);
    expect(band.style.display).toBe('none');
    expect(grid.getColumns().some((c) => c.pinned)).toBe(false);
  });

  it('keeps frozen columns after columns are inserted', () => {
    const grid = make({ freeze: { columns: 1 } });
    grid.insertColumn('price', 'right');
    expect(grid.getColumns().find((c) => c.colId === 'item')?.pinned).toBe('left');
  });
});

describe('rewriteReferences', () => {
  it('rewrites addresses and ranges, keeping text, names and functions', () => {
    const out = rewriteReferences('SUM(B1:B3) + "B1" + Sheet2!$B$2 + LOG10(B4)', (r) =>
      r.from.col === 1
        ? { ...r, from: { ...r.from, col: 2 }, to: r.to && { ...r.to, col: 2 } }
        : null,
    );
    expect(out).toBe('SUM(C1:C3) + "B1" + Sheet2!$C$2 + LOG10(C4)');
  });
});
