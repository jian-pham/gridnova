import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type Grid, type GridOptions } from '../src';

interface Row {
  id: number;
  name: string;
  city: string;
  qty: number;
}

let host: HTMLElement;
let grid: Grid<Row>;

function make(options: Partial<GridOptions<Row>> = {}): Grid<Row> {
  host = document.createElement('div');
  document.body.appendChild(host);
  return createGrid<Row>(host, {
    columns: [
      { field: 'name' },
      { header: 'Place', children: [{ field: 'city' }] },
      { field: 'qty', type: 'number' },
    ],
    rowData: [
      { id: 1, name: 'Ann', city: 'Hanoi', qty: 1 },
      { id: 2, name: 'Bob', city: 'Hue', qty: 2 },
    ],
    getRowId: (r) => r.id,
    sidePanel: true,
    ...options,
  });
}

afterEach(() => {
  grid?.destroy();
  host?.remove();
});

const root = () => host.querySelector<HTMLElement>('.gn-root')!;
const q = <E extends HTMLElement>(sel: string) => host.querySelector<E>(sel)!;
const items = () =>
  [...host.querySelectorAll<HTMLElement>('.gn-side-item')].map(
    (i) => i.querySelector('.gn-side-name')!.textContent,
  );
const shown = () =>
  grid
    .getColumns()
    .filter((c) => !c.hidden)
    .map((c) => c.colId);

describe('side panel', () => {
  it('opens from its tabs and narrows the grid', () => {
    grid = make();
    expect(root().classList.contains('gn-has-side')).toBe(true);
    expect(root().classList.contains('gn-side-open')).toBe(false);
    const tabs = [...host.querySelectorAll<HTMLElement>('.gn-side-tab')];
    expect(tabs.map((t) => t.textContent)).toEqual(['Columns', 'Filters']);
    tabs[0].click();
    expect(grid.getOpenSidePanel()).toBe('columns');
    expect(root().classList.contains('gn-side-open')).toBe(true);
    expect(items()).toEqual(['name', 'Place › city', 'qty']);
    q('.gn-side-tab').click(); // the same tab closes it
    expect(grid.getOpenSidePanel()).toBeNull();
  });

  it('shows, hides, finds and groups columns', () => {
    grid = make({ sidePanel: { open: 'columns' } });
    const box = () => q<HTMLInputElement>('[data-col-id="city"] .gn-side-check');
    box().checked = false;
    box().dispatchEvent(new Event('change'));
    expect(shown()).toEqual(['name', 'qty']);
    expect(box().checked).toBe(false); // the list redrew with the new state
    const search = q<HTMLInputElement>('.gn-side-search');
    search.value = 'na';
    search.dispatchEvent(new Event('input'));
    expect(items()).toEqual(['name']);
    search.value = '';
    search.dispatchEvent(new Event('input'));
    q('[data-col-id="name"] .gn-side-group').click();
    expect(grid.getGroupBy()).toEqual(['name']);
    expect(
      [...host.querySelectorAll('.gn-side-chip')].map((c) => c.firstChild!.textContent),
    ).toEqual(['name']);
    q('.gn-side-chip-remove').click();
    expect(grid.getGroupBy()).toEqual([]);
  });

  it('reorders columns by dragging, hidden ones included', () => {
    grid = make({ sidePanel: { open: 'columns' } });
    grid.setColumnVisible('city', false);
    const rows = [...host.querySelectorAll<HTMLElement>('.gn-side-item')];
    rows.forEach((r, i) => {
      r.getBoundingClientRect = () => ({ top: i * 28, height: 28, bottom: i * 28 + 28 }) as DOMRect;
    });
    const grip = q('[data-col-id="qty"] .gn-side-grip');
    grip.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
    document.dispatchEvent(new MouseEvent('pointermove', { clientY: 5 }));
    document.dispatchEvent(new MouseEvent('pointerup', {}));
    expect(grid.getColumns().map((c) => c.colId)).toEqual(['qty', 'name', 'city']);
  });

  it('lists filters and clears them', () => {
    grid = make({ sidePanel: { open: 'filters', panels: ['filters'] } });
    expect([...host.querySelectorAll('.gn-side-tab')]).toHaveLength(1);
    grid.setColumnFilter('city', { op: 'equals', value: 'Hue' });
    expect(q('.gn-side-filter.gn-active .gn-side-name').textContent).toBe('Place › city');
    q('.gn-side-filter.gn-active .gn-side-chip-remove').click();
    expect(grid.getFilterModel()).toEqual({});
    grid.setColumnFilter('qty', { op: 'gt', value: 1 });
    q('.gn-side-clear').click();
    expect(grid.getDisplayedRowCount()).toBe(2);
    expect(host.querySelector('.gn-side-filter.gn-active')).toBeNull();
  });
});
