import type { Meta, StoryObj } from '@storybook/html-vite';
import type { ColumnDef } from 'gridnova';
import { mount, params, type Row } from '../support';
import { numberColumn } from './sheet-data';

// The guide is named-ranges.mdx; these are the demos it shows.
const meta: Meta = { title: 'Spreadsheet/Named ranges & arrays' };
export default meta;

const columns: ColumnDef<Row>[] = [
  { field: 'item', header: 'Item', width: 120 },
  numberColumn('price', 'Price'),
  numberColumn('qty', 'Qty', 80),
  numberColumn('result', 'Result (type =…)', 200),
];

const ITEMS: Array<[string, number, number]> = [
  ['Pen', 2, 30],
  ['Paper', 5, 12],
  ['Stapler', 14, 3],
  ['Folder', 3, 25],
  ['Tape', 4, 9],
];

const rows = (formulas: string[]): Row[] =>
  ITEMS.map(([item, price, qty], i) => ({
    id: i + 1,
    item,
    price,
    qty,
    result: formulas[i] ?? '',
  }));

export const Basic: StoryObj = {
  name: 'Named ranges',
  parameters: params(
    'Prices is B1:B5 and TaxRate the constant 0.1: =SUM(Prices) * TaxRate reads them by name. Type Prices into the name box to select its range. The buttons call defineName.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns,
        rowData: rows(['=SUM(Prices)', '=SUM(Prices) * TaxRate', '=MAX(Prices)']),
        getRowId: (r) => r.id,
        editable: true,
        spreadsheet: true,
        names: { Prices: 'B1:B5', TaxRate: '0.1' },
      });
      s.button(bar, 'TaxRate = 0.2', () => grid.defineName('TaxRate', '0.2'));
      s.button(bar, 'getNames → log', () => s.log(JSON.stringify(grid.getNames())));
    }),
};

export const Lambda: StoryObj = {
  name: 'LAMBDA in a name',
  parameters: params(
    'Tax is a name holding LAMBDA(amount, ROUND(amount * 0.07, 2)), so =Tax(B1 * C1) calls it like a function. LET names values inside one formula.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns,
        rowData: rows([
          '=Tax(B1 * C1)',
          '=Tax(B2 * C2)',
          '=LET(total, B3 * C3, total + Tax(total))',
        ]),
        getRowId: (r) => r.id,
        editable: true,
        spreadsheet: true,
        names: { Tax: 'LAMBDA(amount, ROUND(amount * 0.07, 2))' },
      });
    }),
};

export const Spill: StoryObj = {
  name: 'Arrays and spilling',
  parameters: params(
    'A formula with more than one cell of result spills into the cells below: =SORT(B1:B5) in D1 fills D1:D5. Type a value into D3: the formula gives #SPILL!. =SUM(B1:B5 * C1:C5) works cell by cell.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: [...columns, numberColumn('other', 'Other (type =…)', 200)],
        rowData: rows(['=SORT(B1:B5)']).map((r, i) =>
          i === 0 ? { ...r, other: '=SUM(B1:B5 * C1:C5)' } : { ...r, other: '' },
        ),
        getRowId: (r) => r.id,
        editable: true,
        spreadsheet: true,
      });
    }),
};
