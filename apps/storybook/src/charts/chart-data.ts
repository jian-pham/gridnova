/**
 * Demo data for the chart pages: monthly sales of three regions and a margin, and a helper
 * that puts a grid and a chart box under it.
 */
import type { ColumnDef, Grid } from 'gridnova';
import { MONTHS, type Row, type Scope } from '../support';

export const SALES: Row[] = MONTHS.map((month, i) => ({
  id: i + 1,
  month,
  north: 120 + ((i * 37) % 80),
  south: 90 + ((i * 53) % 90),
  east: 60 + ((i * 29) % 70),
  margin: Math.round((0.12 + ((i * 7) % 10) / 100) * 1000) / 1000,
}));

export const salesColumns: ColumnDef<Row>[] = [
  { field: 'month', header: 'Month', width: 90 },
  { field: 'north', header: 'North', type: 'number', width: 90 },
  { field: 'south', header: 'South', type: 'number', width: 90 },
  { field: 'east', header: 'East', type: 'number', width: 90 },
  {
    field: 'margin',
    header: 'Margin',
    type: 'number',
    width: 90,
    numberFormat: { style: 'percent' },
  },
];

/** Every row, Month to East: the range most stories chart. */
export const REGIONS_RANGE = { startRow: 0, endRow: 11, startCol: 0, endCol: 3 };

/** The sales grid (editable, so the chart can be seen following edits). */
export function salesGrid(s: Scope, height = 240): Grid<Row> {
  return s.grid<Row>(
    {
      columns: salesColumns,
      rowData: SALES.map((r) => ({ ...r })),
      getRowId: (r) => r.id,
      editable: true,
      enableRangeSelection: true,
    },
    { height },
  );
}

/** A box under the grid for a chart to draw into. */
export function chartBox(s: Scope, height = 320): HTMLElement {
  const box = document.createElement('div');
  box.style.height = `${height}px`;
  s.root.appendChild(box);
  return box;
}
