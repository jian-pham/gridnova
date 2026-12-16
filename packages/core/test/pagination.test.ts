import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGrid, type Grid, type GridOptions } from '../src';

interface Row {
  id: number;
  name: string;
  team: string;
  qty: number;
}

const rows = (n = 45): Row[] =>
  Array.from({ length: n }, (_, i) => ({
    id: i + 1,
    name: `R${i + 1}`,
    team: i % 3 === 0 ? 'A' : 'B',
    qty: i + 1,
  }));

let host: HTMLElement;
let grid: Grid<Row>;

function make(options: Partial<GridOptions<Row>> = {}): Grid<Row> {
  host = document.createElement('div');
  document.body.appendChild(host);
  return createGrid<Row>(host, {
    columns: [
      { field: 'name' },
      { field: 'team' },
      { field: 'qty', type: 'number', aggregate: 'sum' },
    ],
    rowData: rows(),
    getRowId: (r) => r.id,
    pagination: true,
    pageSize: 20,
    rowNumbers: true,
    ...options,
  });
}

afterEach(() => {
  grid?.destroy();
  host?.remove();
});

const pager = () => host.querySelector<HTMLElement>('.gn-pager')!;
const q = <E extends HTMLElement>(cls: string) => pager().querySelector<E>(`.${cls}`)!;
const firstName = () => grid.getNodeAt(0)?.data.name;
const rowNo = (r: number) =>
  host.querySelector(`.gn-body .gn-row[data-r="${r}"] .gn-cell[data-c="0"]`)?.textContent;

describe('pagination', () => {
  it('shows one page at a time with a page bar', () => {
    grid = make();
    expect(pager().hidden).toBe(false);
    expect(host.querySelectorAll('.gn-body .gn-pane-center .gn-row')).toHaveLength(20);
    expect(grid.getPageCount()).toBe(3);
    expect(q('gn-pager-range').textContent).toBe('1–20 of 45');
    expect(q<HTMLInputElement>('gn-pager-input').value).toBe('1');
    expect(q('gn-pager-of').textContent).toBe('of 3');
    expect(q<HTMLButtonElement>('gn-pager-prev').disabled).toBe(true);

    q('gn-pager-next').click();
    expect(grid.getPage()).toBe(1);
    expect(firstName()).toBe('R21');
    expect(rowNo(0)).toBe('21'); // row numbers continue across pages
    q('gn-pager-last').click();
    expect(q('gn-pager-range').textContent).toBe('41–45 of 45');
    expect(q<HTMLButtonElement>('gn-pager-next').disabled).toBe(true);
    expect(grid.getNodeAt(5)).toBeUndefined();

    const input = q<HTMLInputElement>('gn-pager-input');
    input.value = '2';
    input.dispatchEvent(new Event('change'));
    expect(grid.getPage()).toBe(1);
    input.value = '99';
    input.dispatchEvent(new Event('change'));
    expect(grid.getPage()).toBe(2); // clamped to the last page

    // the footer total and getDisplayedRows still cover every page
    expect(grid.getDisplayedRowCount()).toBe(45);
    expect(host.querySelector('.gn-footer')!.textContent).toContain('1,035');
  });

  it('changes the page size and keeps the first row in view', () => {
    grid = make();
    const onPage = vi.fn();
    grid.on('pageChanged', onPage);
    grid.setPage(1); // rows 21–40
    const size = q<HTMLSelectElement>('gn-pager-select');
    expect([...size.options].map((o) => o.value)).toEqual(['20', '50', '100', '500']);
    size.value = '50';
    size.dispatchEvent(new Event('change'));
    expect(grid.getPageSize()).toBe(50);
    expect(grid.getPage()).toBe(0);
    grid.setPageSize(10);
    expect(grid.getPage()).toBe(0);
    grid.setPage(3);
    expect(firstName()).toBe('R31');
    expect(onPage).toHaveBeenLastCalledWith(
      expect.objectContaining({ page: 3, pageSize: 10, pageCount: 5, rowCount: 45 }),
    );
  });

  it('goes back to the first page on sort and filter, and clamps when rows go', () => {
    grid = make();
    grid.setPage(2);
    grid.setSortModel([{ colId: 'qty', dir: 'desc' }]);
    expect(grid.getPage()).toBe(0);
    expect(firstName()).toBe('R45');
    grid.setPage(2);
    grid.setQuickFilter('R1');
    expect(grid.getPage()).toBe(0);
    grid.setQuickFilter('');
    grid.setPage(2);
    grid.deleteRows(
      rows()
        .slice(20)
        .map((r) => r.id),
    );
    grid.setOptions({ hideDeletedRows: true });
    expect(grid.getPageCount()).toBe(1);
    expect(grid.getPage()).toBe(0);
  });

  it('jumps to the page of a new row, an undone edit or an invalid cell', () => {
    grid = make({
      editable: true,
      columns: [{ field: 'name', required: true }, { field: 'team' }, { field: 'qty' }],
    });
    grid.setValue(42, 'name', '');
    expect(grid.getPage()).toBe(0);
    grid.validate();
    expect(grid.getPage()).toBe(2);
    expect(grid.getFocusedCell()).toMatchObject({ rowId: '42', colId: 'name', rowIndex: 1 });
    grid.setPage(0);
    grid.undo();
    expect(grid.getPage()).toBe(2);
    grid.setPage(0);
    grid.addRows([{ id: 99, name: 'new', team: 'A', qty: 0 }], { index: -1 });
    expect(grid.getPage()).toBe(2);
    expect(grid.getFocusedCell()?.rowId).toBe('99');
  });

  it('exports every page, keeps the page in the state, and turns off', () => {
    grid = make();
    grid.setPage(1);
    expect(grid.getCsv().split('\n')).toHaveLength(46);
    expect(grid.getState(['page', 'pageSize'])).toEqual({ page: 1, pageSize: 20 });
    grid.setState({ page: 2 });
    expect(firstName()).toBe('R41');
    grid.setOptions({ pagination: false });
    expect(pager().hidden).toBe(true);
    expect(grid.getPageCount()).toBe(1);
    expect(firstName()).toBe('R1');
  });

  it('hides the size choice with pageSizes: []', () => {
    grid = make({ pageSizes: [] });
    expect(q('gn-pager-size').hidden).toBe(true);
  });
});
