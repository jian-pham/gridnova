import type { Meta, StoryObj } from '@storybook/html-vite';
import type { ColumnDef } from 'gridnova';
import { mount, params, type Row } from '../support';

// The guide is serial-dates.mdx; these are the demos it shows.
const meta: Meta = { title: 'Spreadsheet/Serial dates' };
export default meta;

const columns: ColumnDef<Row>[] = [
  { field: 'date', header: 'Date (A)', type: 'date', width: 120 },
  { field: 'what', header: 'What', width: 170 },
  { field: 'number', header: 'In a number column', type: 'number', width: 170, formulas: true },
  { field: 'asDate', header: 'In a date column', type: 'date', width: 150, formulas: true },
];

const rows = (): Row[] => [
  { id: 1, date: '2024-01-01', what: '=A1*1', number: '=A1*1', asDate: '=A1+30' },
  { id: 2, date: '2026-12-22', what: '=YEAR(45292)', number: '=YEAR(45292)', asDate: '=45292' },
  { id: 3, date: '2026-03-15', what: '=A3-A1', number: '=A3-A1', asDate: '=EOMONTH(A3, 0)' },
];

export const Basic: StoryObj<{ dateSerials: boolean }> = {
  args: { dateSerials: true },
  parameters: params(
    'With dateSerials, dates in formulas are Excel serial numbers (days since 1899-12-30): =A1*1 is 45292, =YEAR(45292) is 2024, and a number a formula gives in a date column shows as a date. Turn it off in Controls to compare.',
    [{ dateSerials: false }],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>(
        {
          columns,
          rowData: rows(),
          getRowId: (r) => r.id,
          editable: true,
          spreadsheet: true,
          dateSerials: args.dateSerials,
        },
        { height: 200 },
      );
    }),
};
