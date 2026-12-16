import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type Grid } from '../src';

interface Row {
  id: number;
  name: string;
  city: string;
}

let host: HTMLElement;
let grid: Grid<Row>;

const data = (): Row[] => [
  { id: 1, name: 'Minh', city: 'Hanoi' },
  { id: 2, name: 'Mai', city: 'Hue' },
  { id: 3, name: 'Minh Anh', city: 'Danang' },
  { id: 4, name: 'Nam', city: 'Minh Hai' },
  { id: 5, name: 'Lan', city: 'Hanoi' },
];

function make(options: { hideDeletedRows?: boolean } = {}): Grid<Row> {
  host = document.createElement('div');
  document.body.appendChild(host);
  return createGrid<Row>(host, {
    columns: [{ field: 'name' }, { field: 'city' }],
    rowData: data(),
    getRowId: (r) => r.id,
    ...options,
  });
}

afterEach(() => {
  grid.destroy();
  host.remove();
});

const ids = () => grid.getDisplayedRows().map((r) => r.id);
const type = (text: string) => {
  for (let i = 1; i <= text.length; i++) grid.setQuickFilter(text.slice(0, i));
};

describe('quick filter while typing', () => {
  it('gives the same rows as a fresh search', () => {
    grid = make();
    type('minh d');
    expect(ids()).toEqual([3]);
    grid.setQuickFilter('minh'); // backspace widens the search again
    expect(ids()).toEqual([1, 3, 4]);
    grid.setQuickFilter('m');
    expect(ids()).toEqual([1, 2, 3, 4]);
  });

  it('finds a row edited between keys', () => {
    grid = make();
    type('mi');
    expect(ids()).toEqual([1, 3, 4]);
    grid.setValue(5, 'name', 'Minh Lan');
    type('minh');
    expect(ids()).toEqual([1, 3, 4, 5]);
  });

  it('finds rows added, and drops rows deleted, between keys', () => {
    grid = make({ hideDeletedRows: true });
    type('mi');
    grid.addRows([{ id: 6, name: 'Mike', city: 'Hue' }]);
    grid.deleteRows([1]);
    grid.setQuickFilter('mik');
    expect(ids()).toEqual([6]);
    grid.setQuickFilter('mi');
    expect(ids()).toEqual([6, 3, 4]); // no row focused: the new row went on top
  });

  it('starts over when a column filter changes', () => {
    grid = make();
    grid.setColumnFilter('city', { op: 'equals', value: 'Hanoi' });
    type('m');
    expect(ids()).toEqual([1]);
    grid.setColumnFilter('city', null);
    grid.setQuickFilter('mi');
    expect(ids()).toEqual([1, 3, 4]);
  });

  it('sees rows changed in place after refreshCells', () => {
    grid = make();
    type('mi');
    grid.getRowData().find((r) => r.id === 2)!.name = 'Mila';
    grid.refreshCells();
    grid.setQuickFilter('mil');
    expect(ids()).toEqual([2]);
  });
});
