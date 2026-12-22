// CSV holds data: it leaves group rows out by default, so a CSV file imports back as the
// data rows it came from. The data rows of collapsed groups are written too.
import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type Grid, type GridOptions } from '../src';

interface Row {
  id: number;
  item: string;
  region: string;
  qty: number;
}

const rows = (): Row[] => [
  { id: 1, item: 'pen', region: 'North', qty: 3 },
  { id: 2, item: 'cup', region: 'South', qty: 4 },
  { id: 3, item: 'mug', region: 'North', qty: 5 },
];

const columns: GridOptions<Row>['columns'] = [
  { field: 'item' },
  { field: 'region' },
  { field: 'qty', type: 'number', aggregate: 'sum' },
];

const grids: Grid<Row>[] = [];
afterEach(() => {
  grids.splice(0).forEach((g) => {
    const host = g.elements.root.parentElement;
    g.destroy();
    host?.remove();
  });
});

function make(options: Partial<GridOptions<Row>> = {}): Grid<Row> {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const grid = createGrid<Row>(host, {
    columns,
    rowData: rows(),
    getRowId: (r) => r.id,
    groupBy: ['region'],
    ...options,
  });
  grids.push(grid);
  return grid;
}

const lines = (csv: string) => csv.split('\r\n');

describe('CSV export of grouped rows', () => {
  it('leaves group rows out by default, with every data row', () => {
    const grid = make({ groupDefaultExpanded: true });
    expect(lines(grid.getCsv())).toEqual([
      'item,region,qty',
      'pen,North,3',
      'mug,North,5',
      'cup,South,4',
    ]);
  });

  it('writes the data rows of collapsed groups', () => {
    const grid = make();
    expect(lines(grid.getCsv()).slice(1)).toEqual(['pen,North,3', 'mug,North,5', 'cup,South,4']);
  });

  it('writes the data rows of nested groups, open or not', () => {
    const grid = make({ groupBy: ['region', 'item'], groupDefaultExpanded: 1 });
    // in the grid's order: the item groups are sorted
    expect(lines(grid.getCsv()).slice(1)).toEqual(['mug,North,5', 'pen,North,3', 'cup,South,4']);
  });

  it('writes the group rows with includeGroupRows: true, as before', () => {
    const grid = make({ groupDefaultExpanded: true });
    const out = lines(grid.getCsv({ includeGroupRows: true }));
    expect(out).toHaveLength(6);
    expect(out[1]).toBe('North (2),,8');
  });

  it('keeps the rows of a pivot, which are its data', () => {
    const grid = make({
      groupBy: undefined,
      pivot: { rows: ['region'], values: [{ field: 'qty' }] },
    });
    expect(grid.getCsv()).toContain('North');
    expect(lines(grid.getCsv()).length).toBeGreaterThan(2);
  });

  it('imports back as the data rows it came from', async () => {
    const grid = make({ groupDefaultExpanded: true });
    const back = make({ groupBy: undefined, rowData: [] });
    await back.importFile(new File([grid.getCsv()], 'rows.csv'));
    expect(back.getRowData().map((r) => r.item)).toEqual(['pen', 'mug', 'cup']);
  });

  it('leaves the data rows of collapsed groups in other exports with includeGroupRows: false', () => {
    const grid = make();
    expect(grid.getPrintHtml({ includeGroupRows: false })).toContain('mug');
  });
});
