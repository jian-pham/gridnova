import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type Grid, type GridOptions } from '../src';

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

const root = () => host.querySelector<HTMLElement>('.gn-root')!;
const attr = (sel: string, name: string) =>
  [...host.querySelectorAll(sel)].map((e) => e.getAttribute(name));

describe('accessibility', () => {
  it('tells the full size of the grid and where each row and cell is', () => {
    grid = make({ pagination: true, pageSize: 2 });
    grid.setPage(1);
    const r = root();
    expect(r.getAttribute('role')).toBe('grid');
    expect(r.getAttribute('aria-label')).toBe('Orders');
    // header + 5 rows + totals row
    expect(r.getAttribute('aria-rowcount')).toBe('7');
    expect(r.getAttribute('aria-colcount')).toBe('2');
    // rows of page 2 are rows 4 and 5 (row 1 is the header), in both panes
    expect(attr('.gn-body .gn-row', 'aria-rowindex').sort()).toEqual(['4', '4', '5', '5']);
    expect(attr('.gn-body .gn-cell', 'aria-colindex').sort()).toEqual(['1', '1', '2', '2']);
    const header = host.querySelector('.gn-header')!;
    expect(header.getAttribute('role')).toBe('row');
    expect(attr('.gn-header-leaf', 'aria-colindex')).toEqual(['1', '2']);
    expect(attr('.gn-pane', 'role').every((v) => v === 'presentation')).toBe(true);
    const footer = host.querySelector('.gn-footer')!;
    expect(footer.getAttribute('aria-rowindex')).toBe('7');
    expect(attr('.gn-footer-cell', 'role')).toEqual(['gridcell', 'gridcell']);
  });

  it('points at the focused cell and marks the selected range', () => {
    grid = make();
    grid.setFocusedCell(2, 1);
    const id = root().getAttribute('aria-activedescendant')!;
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
    expect(root().getAttribute('aria-multiselectable')).toBe('true');
  });

  it('is a tree grid with levels for tree data', () => {
    grid = make({
      columns: [{ field: 'name', tree: true }],
      rowData: [{ id: 1, name: 'A', qty: 0, children: [{ id: 2, name: 'A1', qty: 0 }] }],
      treeData: { defaultExpanded: true },
    });
    expect(root().getAttribute('role')).toBe('treegrid');
    expect(attr('.gn-body .gn-row', 'aria-level')).toEqual(['1', '2']);
    expect(attr('.gn-body .gn-row', 'aria-expanded')).toEqual(['true', null]);
  });
});
