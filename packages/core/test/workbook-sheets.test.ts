import { afterEach, describe, expect, it } from 'vitest';
import {
  createGrid,
  createWorkbook,
  linkSheets,
  type Grid,
  type GridOptions,
  type Workbook,
} from '../src';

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
let book: Workbook | null = null;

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
  book?.destroy();
  book = null;
  for (const h of hosts.splice(0)) h.remove();
});

describe('formula references across sheets', () => {
  it('reads Sheet2!A1 and quoted sheet names through linked grids', () => {
    const rates = make({
      columns: [{ field: 'item' }, { field: 'qty', type: 'number' }],
      rowData: [
        { id: 1, item: 'vat', qty: 0.1, price: 0 },
        { id: 2, item: 'fee', qty: 5, price: 0 },
      ],
    });
    const orders = make({
      rowData: [
        { id: 1, item: 'a', qty: 10, price: 2, total: '=B1*C1*(1+Rates!B1)' },
        { id: 2, item: 'b', qty: 1, price: 1, total: "=SUM('Q1 rates'!B1:B2)" },
      ],
    });
    linkSheets({ Rates: rates, Orders: orders, 'Q1 rates': rates });
    expect(orders.getValue(1, 'total')).toBeCloseTo(22);
    expect(orders.getValue(2, 'total')).toBeCloseTo(5.1);
    // a change in the other sheet works this sheet out again
    rates.setValue(1, 'qty', 0.2);
    expect(orders.getValue(1, 'total')).toBeCloseTo(24);
  });

  it('gives #REF! for an unknown sheet', () => {
    const grid = make({
      rowData: [{ id: 1, item: 'a', qty: 1, price: 1, total: '=Nope!A1' }],
    });
    expect(grid.getValue(1, 'total')).toBe('#REF!');
  });

  it('rewrites references when a sheet is renamed', () => {
    book = createWorkbook(host(), {
      sheets: [
        {
          name: 'Orders',
          options: {
            columns: [{ field: 'total', formulas: true }],
            rowData: [{ total: '=Rates!A1*2' }],
          },
        },
        { name: 'Rates', options: { columns: [{ field: 'v' }], rowData: [{ v: 4 }] } },
      ],
    });
    const orders = book.getSheet('orders')!;
    expect(orders.getValue(orders.getRowData()[0] && orders.getNodeAt(0)!.id, 'total')).toBe(8);
    expect(book.renameSheet('Rates', 'My rates')).toBe(true);
    expect(orders.getRowData()[0].total).toBe("='My rates'!A1*2");
    expect(orders.getValue(orders.getNodeAt(0)!.id, 'total')).toBe(8);
  });
});

describe('workbook', () => {
  it('shows one sheet at a time with a tab per sheet', () => {
    const h = host();
    book = createWorkbook(h, {
      sheets: [
        { name: 'A', options: { columns: [{ field: 'x' }], rowData: [{ x: 1 }] } },
        { options: { columns: [{ field: 'y' }], rowData: [{ y: 2 }] } },
      ],
      newSheet: () => ({ columns: [{ field: 'z' }], rowData: [] }),
    });
    const tabs = () => [...h.querySelectorAll('.gn-workbook-tab')].map((t) => t.textContent);
    expect(tabs()).toEqual(['A', 'Sheet2']);
    expect(book.activeSheet).toBe('A');
    const sheets = h.querySelectorAll<HTMLElement>('.gn-workbook-sheet');
    expect(sheets[0].hidden).toBe(false);
    expect(sheets[1].hidden).toBe(true);
    h.querySelectorAll<HTMLElement>('.gn-workbook-tab')[1].click();
    expect(book.activeSheet).toBe('Sheet2');
    expect(sheets[1].hidden).toBe(false);
    h.querySelector<HTMLElement>('.gn-workbook-add')!.click();
    expect(tabs()).toEqual(['A', 'Sheet2', 'Sheet3']);
    expect(book.activeSheet).toBe('Sheet3');
    expect(book.removeSheet('Sheet3')).toBe(true);
    expect(book.activeSheet).toBe('Sheet2');
    const active = () => h.querySelector('.gn-workbook-tab-active')?.textContent;
    expect(active()).toBe('Sheet2');
    expect(h.querySelectorAll('.gn-workbook-tab-active')).toHaveLength(1);
  });

  it('keeps the tab a click activated, so a double click renames that sheet', () => {
    const h = host();
    book = createWorkbook(h, {
      sheets: [
        {
          name: 'Orders',
          options: { columns: [{ field: 'x', formulas: true }], rowData: [{ x: '=Rates!A1*2' }] },
        },
        { name: 'Rates', options: { columns: [{ field: 'r' }], rowData: [{ r: 5 }] } },
      ],
    });
    const tab = h.querySelectorAll<HTMLElement>('.gn-workbook-tab')[1];
    tab.click();
    // the browser sends the double click to the element under both clicks
    expect(tab.isConnected).toBe(true);
    expect(tab.classList.contains('gn-workbook-tab-active')).toBe(true);
    tab.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    const input = h.querySelector<HTMLInputElement>('.gn-workbook-rename')!;
    input.value = 'Tax rates';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect([...h.querySelectorAll('.gn-workbook-tab')].map((t) => t.textContent)).toEqual([
      'Orders',
      'Tax rates',
    ]);
    expect(book.activeSheet).toBe('Tax rates');
    expect(book.getSheet('Orders')!.getRowData()[0].x).toBe("='Tax rates'!A1*2");
  });

  it('shares workbook names with every sheet', () => {
    book = createWorkbook(host(), {
      names: { Rate: 'Rates!$A$1' },
      sheets: [
        {
          name: 'Calc',
          options: { columns: [{ field: 'v', formulas: true }], rowData: [{ v: '=100*Rate' }] },
        },
        { name: 'Rates', options: { columns: [{ field: 'r' }], rowData: [{ r: 0.5 }] } },
      ],
    });
    const calc = book.getSheet('Calc')!;
    expect(calc.getValue(calc.getNodeAt(0)!.id, 'v')).toBe(50);
  });
});
