/** Grids and files for the Excel round trip tests (import of formulas, workbooks, formats). */
import { createGrid, type Grid, type GridOptions } from '../../src';
import { zip } from '../../src/export/zip';

export interface Row {
  id?: number;
  item?: string;
  qty?: number;
  price?: number;
  total?: unknown;
  [key: string]: unknown;
}

const hosts: HTMLElement[] = [];
const grids: Grid<Row>[] = [];

export const columns: GridOptions<Row>['columns'] = [
  { field: 'item', formulas: true },
  { field: 'qty', type: 'number', formulas: true },
  { field: 'price', type: 'number', formulas: true },
  { field: 'total', type: 'number', formulas: true },
];

let nextId = 100;
export function make(options: Partial<GridOptions<Row>> = {}): Grid<Row> {
  const host = document.createElement('div');
  document.body.appendChild(host);
  hosts.push(host);
  const grid = createGrid<Row>(host, {
    columns,
    rowData: [],
    getRowId: (r) => (r.id ??= nextId++),
    editable: true,
    ...options,
  });
  grids.push(grid);
  return grid;
}

/** Destroys the grids `make` made (for `afterEach`). */
export function cleanup(): void {
  grids.splice(0).forEach((g) => g.destroy());
  hosts.splice(0).forEach((h) => h.remove());
}

export const source = (): Row[] => [
  { id: 1, item: 'pen', qty: 3, price: 2, total: '=B1*C1' },
  { id: 2, item: 'book', qty: 1, price: 12, total: '=qty*price' },
  { id: 3, item: 'cup', qty: 4, price: 5, total: '=ROUND(B3*C3/3, 2)' },
  { id: 4, item: 'sum', qty: 0, price: 0, total: '=SUM(D1:D3)' },
];

export const file = (bytes: Uint8Array) => new File([bytes as BlobPart], 'book.xlsx');
export const raw = (grid: Grid<Row>, field: string) => grid.getRowData().map((r) => r[field]);

const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PKG = 'http://schemas.openxmlformats.org/package/2006/relationships';

/** A one-sheet workbook with this sheet part (and styles when given). */
export function workbook(sheet: string, styles?: string): Uint8Array {
  return zip([
    {
      name: 'xl/workbook.xml',
      data: `<workbook xmlns="${NS}" xmlns:r="${REL}"><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      data: `<Relationships xmlns="${PKG}"><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
    },
    ...(styles
      ? [{ name: 'xl/styles.xml', data: `<styleSheet xmlns="${NS}">${styles}</styleSheet>` }]
      : []),
    { name: 'xl/worksheets/sheet1.xml', data: `<worksheet xmlns="${NS}">${sheet}</worksheet>` },
  ]);
}
