import type { Meta, StoryObj } from '@storybook/html-vite';
import type { ColumnDef } from 'gridnova';
import { mount, params, type Row } from '../support';
import { numberColumn } from './sheet-data';

// The guide is merge-cells.mdx; these are the demos it shows.
const meta: Meta = { title: 'Spreadsheet/Merge cells' };
export default meta;

/** A report with a title over every column and half-year headings over two quarters. */
function report(): Row[] {
  const rows: Row[] = [
    { id: 'title', label: 'Sales report 2026' },
    { id: 'head', label: 'Region', q1: 'First half', q3: 'Second half' },
  ];
  ['North', 'South', 'East', 'West'].forEach((region, i) => {
    const n = rows.length + 1;
    rows.push({
      id: region,
      label: region,
      q1: 400 + ((i * 130) % 300),
      q2: 300 + ((i * 170) % 250),
      q3: 450 + ((i * 90) % 280),
      q4: 380 + ((i * 210) % 260),
      total: `=SUM(B${n}:E${n})`,
    });
  });
  return rows;
}

const reportColumns: ColumnDef<Row>[] = [
  { field: 'label', header: 'Label', width: 140 },
  numberColumn('q1', 'Q1'),
  numberColumn('q2', 'Q2'),
  numberColumn('q3', 'Q3'),
  numberColumn('q4', 'Q4'),
  numberColumn('total', 'Total'),
];

export const Basic: StoryObj = {
  parameters: params(
    'The title runs over every column, each half-year heading over two quarters. A merged box shows and edits the value of its top-left cell. Select a range and right-click: Merge cells, or Unmerge cells on a merged box.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: reportColumns,
        rowData: report(),
        getRowId: (r) => r.id,
        editable: true,
        enableRangeSelection: true,
        spreadsheet: true,
        mergeCells: [
          { rowId: 'title', colId: 'label', rowSpan: 1, colSpan: 6 },
          { rowId: 'head', colId: 'q1', rowSpan: 1, colSpan: 2 },
          { rowId: 'head', colId: 'q3', rowSpan: 1, colSpan: 2 },
        ],
        cellFormats: [
          { rowId: 'title', colId: 'label', format: { bold: true, align: 'center' } },
          { rowId: 'head', colId: 'q1', format: { bold: true, align: 'center' } },
          { rowId: 'head', colId: 'q3', format: { bold: true, align: 'center' } },
        ],
      });
    }),
};

export const FromCode: StoryObj = {
  name: 'From code',
  parameters: params(
    'Select a range and press Merge selection; mergeCells and unmergeCells work on the selected range by default. The log shows mergedCellsChanged and getMergedCells.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: reportColumns,
        rowData: report(),
        getRowId: (r) => r.id,
        editable: true,
        enableRangeSelection: true,
        spreadsheet: true,
      });
      s.button(bar, 'Merge selection', () => s.log(`mergeCells → ${grid.mergeCells()}`));
      s.button(bar, 'Unmerge selection', () => s.log(`unmergeCells → ${grid.unmergeCells()}`));
      s.button(bar, 'Merge the title row', () =>
        s.log(
          `mergeCells → ${grid.mergeCells({ startRow: 0, endRow: 0, startCol: 0, endCol: 5 })}`,
        ),
      );
      s.button(bar, 'Unmerge all', () => grid.setMergedCells([]));
      s.button(bar, 'getMergedCells → log', () => s.log(JSON.stringify(grid.getMergedCells())));
      grid.on('mergedCellsChanged', (e) => s.log(`mergedCellsChanged ${e.merges.length} areas`));
    }),
};
