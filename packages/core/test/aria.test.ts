import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type Grid, type GridOptions, progressRenderer } from '../src';

interface Row {
  id: number;
  name: string;
  qty: number;
  children?: Row[];
}

let host: HTMLElement;
let grid: Grid<Row>;

const rows = (n: number): Row[] =>
  Array.from({ length: n }, (_, i) => ({ id: i + 1, name: `R${i + 1}`, qty: i }));

function make(options: Partial<GridOptions<Row>> = {}): Grid<Row> {
  host = document.createElement('div');
  document.body.appendChild(host);
  return createGrid<Row>(host, {
    columns: [
      { field: 'name', pinned: 'left' },
      { field: 'qty', aggregate: 'sum' },
    ],
    rowData: rows(5),
    getRowId: (r) => r.id,
    ariaLabel: 'Orders',
    ...options,
  });
}

afterEach(() => {
  grid?.destroy();
  host?.remove();
});

/** The element with role grid: the scroller, which has the keyboard focus. */
const gridEl = () => host.querySelector<HTMLElement>('.gn-scroller')!;
const attr = (sel: string, name: string) =>
  [...host.querySelectorAll(sel)].map((e) => e.getAttribute(name));

describe('accessibility', () => {
  it('tells the full size of the grid and where each row and cell is', () => {
    grid = make({ pagination: true, pageSize: 2 });
    grid.setPage(1);
    const r = gridEl();
    expect(r.getAttribute('role')).toBe('grid');
    expect(r.getAttribute('aria-label')).toBe('Orders');
    // header + 5 rows + totals row
    expect(r.getAttribute('aria-rowcount')).toBe('7');
    expect(r.getAttribute('aria-colcount')).toBe('2');
    // rows of page 2 are rows 4 and 5 (row 1 is the header), in both panes
    expect(attr('.gn-body .gn-row', 'aria-rowindex').sort()).toEqual(['4', '4', '5', '5']);
    expect(attr('.gn-body .gn-cell', 'aria-colindex').sort()).toEqual(['1', '1', '2', '2']);
    const header = host.querySelector('.gn-header')!;
    expect(header.getAttribute('role')).toBe('rowgroup');
    expect(attr('.gn-header .gn-header-row', 'role')).toEqual(['row', 'row']);
    expect(attr('.gn-header .gn-header-row', 'aria-rowindex')).toEqual(['1', '1']);
    expect(attr('.gn-header-leaf', 'aria-colindex')).toEqual(['1', '2']);
    expect(attr('.gn-pane', 'role').every((v) => v === 'presentation')).toBe(true);
    const footer = host.querySelector('.gn-footer')!;
    expect(footer.getAttribute('aria-rowindex')).toBe('7');
    expect(attr('.gn-footer-cell', 'role')).toEqual(['gridcell', 'gridcell']);
  });

  it('gives column groups and the filter row header rows of their own', () => {
    grid = make({
      columns: [
        { field: 'name', pinned: 'left' },
        {
          header: 'Stock',
          children: [
            { header: 'Counts', children: [{ field: 'qty', aggregate: 'sum' }, { field: 'id' }] },
            { field: 'name', colId: 'label' },
          ],
        },
      ],
      filterRow: true,
    });
    const r = gridEl();
    // two group levels, the column headers, the filter row, 5 rows, the totals row
    expect(r.getAttribute('aria-rowcount')).toBe('10');
    const rowsOf = (level: string) => [
      ...host.querySelectorAll<HTMLElement>(`.gn-header-row[aria-rowindex="${level}"]`),
    ];
    // the pinned column has no groups: only the center pane has the group rows
    expect(rowsOf('1')).toHaveLength(1);
    const stock = rowsOf('1')[0].querySelector('.gn-header-group')!;
    expect(stock.getAttribute('role')).toBe('columnheader');
    expect(stock.textContent).toBe('Stock');
    expect(stock.getAttribute('aria-colindex')).toBe('2');
    expect(stock.getAttribute('aria-colspan')).toBe('3');
    const counts = rowsOf('2')[0].querySelector('.gn-header-group')!;
    expect(counts.textContent).toBe('Counts');
    expect(counts.getAttribute('aria-colindex')).toBe('2');
    expect(counts.getAttribute('aria-colspan')).toBe('2');
    // every pane has the column header row and the filter row
    expect(rowsOf('3')).toHaveLength(2);
    expect(
      rowsOf('3').flatMap((row) => [...row.children].map((c) => c.getAttribute('aria-colindex'))),
    ).toEqual(['1', '2', '3', '4']);
    expect(
      rowsOf('4').flatMap((row) => [...row.children].map((c) => c.getAttribute('role'))),
    ).toEqual(['gridcell', 'gridcell', 'gridcell', 'gridcell']);
    expect(attr('.gn-body .gn-row[data-r="0"]', 'aria-rowindex')).toEqual(['5', '5']);
    expect(host.querySelector('.gn-footer')!.getAttribute('aria-rowindex')).toBe('10');
  });

  it('points at the focused cell and marks the selected range', () => {
    grid = make();
    grid.setFocusedCell(2, 1);
    const id = gridEl().getAttribute('aria-activedescendant')!;
    const cell = document.getElementById(id)!;
    expect(cell.textContent).toBe('2');
    expect(cell.getAttribute('aria-colindex')).toBe('2');
    grid.setFocusedCell(3, 0);
    expect(document.getElementById(id)!.textContent).toBe('R4');
    expect(host.querySelectorAll(`[id="${id}"]`)).toHaveLength(1);
    grid.setSelectedRange({ startRow: 0, endRow: 1, startCol: 0, endCol: 1 });
    expect(host.querySelectorAll('.gn-cell[aria-selected="true"]')).toHaveLength(4);
  });

  it('marks selected rows', () => {
    grid = make({ rowSelection: 'multiple' });
    grid.selectRows([2]);
    expect(attr('.gn-row[aria-selected="true"]', 'aria-rowindex')).toEqual(['3', '3']);
    expect(gridEl().getAttribute('aria-multiselectable')).toBe('true');
  });

  it('is a tree grid with levels for tree data', () => {
    grid = make({
      columns: [{ field: 'name', tree: true }],
      rowData: [{ id: 1, name: 'A', qty: 0, children: [{ id: 2, name: 'A1', qty: 0 }] }],
      treeData: { defaultExpanded: true },
    });
    expect(gridEl().getAttribute('role')).toBe('treegrid');
    expect(attr('.gn-body .gn-row', 'aria-level')).toEqual(['1', '2']);
    expect(attr('.gn-body .gn-row', 'aria-expanded')).toEqual(['true', null]);
    // the row says it is open; the drawn arrow is hidden
    expect(attr('.gn-body .gn-toggle:not(.gn-toggle-leaf)', 'aria-hidden')).toEqual(['true']);
    expect(attr('.gn-body .gn-toggle', 'aria-expanded')).toEqual([null, null]);
  });

  it('keeps the grid role on the focused scroller, with the chrome outside it', () => {
    grid = make({ groupPanel: true, pagination: true, pageSize: 2 });
    const root = host.querySelector<HTMLElement>('.gn-root')!;
    expect(root.hasAttribute('role')).toBe(false);
    expect(gridEl().tabIndex).toBe(0);
    expect(gridEl().querySelector('.gn-group-panel, .gn-pager, .gn-status-chip')).toBeNull();
    // root.focus() still lands on the grid
    root.focus();
    expect(document.activeElement).toBe(gridEl());
  });

  it('names check boxes, progress bars and editors', () => {
    grid = make({
      columns: [
        { field: 'name', editable: true },
        { field: 'qty', header: 'Done', renderer: progressRenderer() },
        { field: 'paid' as never, header: 'Paid', type: 'boolean' },
      ],
      rowSelection: 'multiple',
      checkboxColumn: true,
      filterRow: true,
    });
    expect(attr('.gn-header-check .gn-checkbox', 'aria-label')).toEqual(['Select all rows']);
    expect(attr('.gn-body .gn-row[data-r="0"] .gn-cell-check .gn-checkbox', 'aria-label')).toEqual([
      'Select row',
    ]);
    expect(attr('.gn-body .gn-row[data-r="0"] .gn-bool', 'aria-label')).toEqual(['Paid']);
    expect(attr('.gn-body .gn-row[data-r="0"] .gn-progress', 'aria-label')).toEqual(['Done']);
    expect(new Set(attr('.gn-filter-cell', 'role'))).toEqual(new Set(['gridcell']));
    grid.startEditing(0, 1);
    expect(
      host.querySelector('.gn-editor input, input.gn-editor')!.getAttribute('aria-label'),
    ).toBe('name');
  });
});
