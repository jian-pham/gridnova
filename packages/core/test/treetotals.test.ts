import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type Grid } from '../src';

interface Item {
  id: number;
  name: string;
  cost?: number;
  hours?: number;
  children?: Item[];
}

let host: HTMLElement;
let grid: Grid<Item>;

function make(): Grid<Item> {
  host = document.createElement('div');
  document.body.appendChild(host);
  return createGrid<Item>(host, {
    columns: [
      { field: 'name' },
      { field: 'cost', type: 'number', aggregate: 'sum' },
      { field: 'hours', type: 'number', aggregate: 'max' },
    ],
    rowData: [
      {
        id: 1,
        name: 'Project',
        cost: 999, // its own value is replaced by the total
        children: [
          {
            id: 2,
            name: 'Design',
            children: [
              { id: 3, name: 'Sketch', cost: 100, hours: 4 },
              { id: 4, name: 'Review', cost: 50, hours: 2 },
            ],
          },
          { id: 5, name: 'Build', cost: 300, hours: 10 },
        ],
      },
    ],
    getRowId: (r) => r.id,
    treeData: { aggregateParents: true, defaultExpanded: true },
    editable: true,
  });
}

afterEach(() => {
  grid?.destroy();
  host?.remove();
});

const text = (r: number, c: number) =>
  host.querySelector(`.gn-row[data-r="${r}"] .gn-cell[aria-colindex="${c + 1}"]`)?.textContent;

describe('tree parent totals', () => {
  it('show the totals of the rows below', () => {
    grid = make();
    expect(text(0, 1)).toBe('450');
    expect(text(0, 2)).toBe('10');
    expect(text(1, 1)).toBe('150'); // Design
    expect(text(2, 1)).toBe('100'); // a leaf keeps its value
    // the footer counts leaves only, not parents again
    expect(host.querySelector('.gn-footer')!.textContent).toContain('450');
  });

  it('are read-only and follow edits', () => {
    grid = make();
    expect(grid.startEditing(0, 1)).toBe(false);
    grid.setValue(3, 'cost', 200);
    expect(text(1, 1)).toBe('250');
    expect(text(0, 1)).toBe('550');
  });

  it('count only rows that pass the filters', () => {
    grid = make();
    grid.setFilterModel({ cost: { op: 'gt', value: 60 } });
    expect(text(0, 1)).toBe('400'); // Sketch and Build
  });

  it('are exported and sorted by', () => {
    grid = make();
    expect(grid.getCsv()).toContain('Project,450,10');
    grid.setSortModel([{ colId: 'cost', dir: 'asc' }]);
    // Design (150) now comes before Build (300) under Project
    const names = grid.getDisplayedRows().map((r) => r.name);
    expect(names.indexOf('Design')).toBeLessThan(names.indexOf('Build'));
  });

  it('follow edits without working the tree out again', () => {
    grid = make();
    const before = grid.getDisplayedRows();
    grid.setValue(3, 'hours', 12); // a max that rises moves along
    expect(text(1, 2)).toBe('12');
    expect(text(0, 2)).toBe('12');
    expect(grid.getDisplayedRows()).toEqual(before);
    grid.setValue(3, 'hours', 1); // a max that falls needs the other rows again
    expect(text(1, 2)).toBe('2');
    expect(text(0, 2)).toBe('10');
    grid.undo();
    grid.undo();
    expect(text(1, 2)).toBe('4');
    expect(text(0, 2)).toBe('10');
    expect(host.querySelector('.gn-footer')!.textContent).toContain('450');
  });

  it('follow edits while sorted', () => {
    grid = make();
    grid.setSortModel([{ colId: 'cost', dir: 'asc' }]);
    grid.setValue(3, 'cost', 500); // Design (550) now comes after Build (300)
    const names = grid.getDisplayedRows().map((r) => r.name);
    expect(names.indexOf('Design')).toBeGreaterThan(names.indexOf('Build'));
    expect(grid.getCsv()).toContain('Project,850,10');
  });
});
