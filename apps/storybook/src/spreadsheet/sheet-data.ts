/**
 * Demo sheets for the spreadsheet pages: a small budget with typed formulas, and a long
 * ledger to scroll past frozen panes.
 */
import type { ColumnDef } from 'gridnova';
import { MONTHS, type Row } from '../support';

const ITEMS = ['Rent', 'Salaries', 'Software', 'Travel', 'Marketing', 'Training'];

/** A number column that takes typed formulas. */
export const numberColumn = (field: string, header: string, width = 100): ColumnDef<Row> => ({
  field,
  header,
  type: 'number',
  width,
  formulas: true,
  numberFormat: { maximumFractionDigits: 2 },
});

/** The budget's columns: Item in A, quarters in B–E, Total in F. */
export const budgetColumns: ColumnDef<Row>[] = [
  { field: 'item', header: 'Item', width: 130 },
  numberColumn('q1', 'Q1'),
  numberColumn('q2', 'Q2'),
  numberColumn('q3', 'Q3'),
  numberColumn('q4', 'Q4'),
  numberColumn('total', 'Total', 110),
];

/** A budget: quarters in B–E, `=SUM(B1:E1)` in F, a totals row at the end. */
export function budget(): Row[] {
  const rows: Row[] = ITEMS.map((item, i) => {
    const n = i + 1;
    return {
      id: n,
      item,
      q1: 1000 + ((i * 370) % 900),
      q2: 1100 + ((i * 530) % 800),
      q3: 900 + ((i * 290) % 1000),
      q4: 1200 + ((i * 410) % 700),
      total: `=SUM(B${n}:E${n})`,
    };
  });
  const last = ITEMS.length;
  rows.push({
    id: last + 1,
    item: 'Total',
    q1: `=SUM(B1:B${last})`,
    q2: `=SUM(C1:C${last})`,
    q3: `=SUM(D1:D${last})`,
    q4: `=SUM(E1:E${last})`,
    total: `=SUM(F1:F${last})`,
  });
  return rows;
}

/** The ledger's columns: Account, a column per month, Total. */
export function ledgerColumns(): ColumnDef<Row>[] {
  return [
    { field: 'account', header: 'Account', width: 130 },
    ...MONTHS.map((m) => numberColumn(m.toLowerCase(), m, 90)),
    numberColumn('total', 'Total', 110),
  ];
}

/** `count` accounts with a figure per month and `=SUM(B1:M1)` in the last column. */
export function ledger(count: number): Row[] {
  return Array.from({ length: count }, (_, i) => {
    const n = i + 1;
    const row: Row = { id: n, account: `Account ${String(n).padStart(3, '0')}` };
    MONTHS.forEach((m, j) => (row[m.toLowerCase()] = 100 + ((n * 37 + j * 53) % 900)));
    row.total = `=SUM(B${n}:M${n})`;
    return row;
  });
}
