import { afterEach, describe, expect, it } from 'vitest';
import { getWorkbookBytes, importWorkbook, linkSheets, type Grid, type GridOptions } from '../src';
import { cleanup, make, raw, type Row } from './helpers/roundtrip';

afterEach(cleanup);

describe('importWorkbook (70)', () => {
  function books() {
    const rates = make({
      columns: [{ field: 'item' }, { field: 'rate', type: 'number', formulas: true }],
      rowData: [
        { id: 1, item: 'vat', rate: 0.1 },
        { id: 2, item: 'fee', rate: '=B1*2' },
      ],
    });
    const orders = make({
      rowData: [
        { id: 1, item: 'a', qty: 10, price: 2, total: "=B1*C1*(1+'Q1 rates'!B1)" },
        { id: 2, item: 'b', qty: 1, price: 1, total: "=SUM('Q1 rates'!B1:B2)" },
      ],
    });
    linkSheets({ Orders: orders, 'Q1 rates': rates });
    return getWorkbookBytes([
      { grid: orders, sheetName: 'Orders' },
      { grid: rates, sheetName: 'Q1 rates' },
    ]);
  }

  it('imports each sheet into a grid a factory makes, cross-sheet references working', async () => {
    const bytes = books();
    const made: Grid<Row>[] = [];
    const out = await importWorkbook(bytes, (sheet) => {
      const grid = make({
        columns: sheet.headers.map((h) => ({
          field: String(h),
          type: h === 'item' ? 'text' : 'number',
          formulas: true,
        })) as GridOptions<Row>['columns'],
      });
      made.push(grid);
      return grid;
    });
    expect(out.sheets.map((s) => [s.name, s.result?.added])).toEqual([
      ['Orders', 2],
      ['Q1 rates', 2],
    ]);
    expect(out.links?.sheets().map((s) => s.name)).toEqual(['Orders', 'Q1 rates']);
    const [orders, rates] = made;
    expect(raw(orders, 'total')).toEqual(["=B1*C1*(1+'Q1 rates'!B1)", "=SUM('Q1 rates'!B1:B2)"]);
    expect(raw(rates, 'rate')).toEqual([0.1, '=B1*2']);
    const ids = orders.getRowData().map((r) => String(r.id));
    expect(orders.getValue(ids[0], 'total')).toBeCloseTo(22);
    expect(orders.getValue(ids[1], 'total')).toBeCloseTo(0.3);
    out.links?.dispose();
  });

  it('imports into the sheets of a workbook by name, and leaves out sheets without one', async () => {
    const bytes = books();
    const orders = make();
    const rates = make({
      columns: [{ field: 'item' }, { field: 'rate', type: 'number', formulas: true }],
    });
    const links = linkSheets({ Orders: orders, Other: rates });
    const out = await importWorkbook(bytes, links);
    expect(out.links).toBeNull();
    expect(out.sheets.map((s) => s.result !== null)).toEqual([true, false]);
    // `Q1 rates` is no sheet of this workbook: the value stays
    expect(raw(orders, 'total')).toEqual([22, 0.30000000000000004]);
    links.dispose();
  });
});
