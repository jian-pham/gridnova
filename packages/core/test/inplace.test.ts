import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGrid, type ColumnDef, type Grid, type GridOptions } from '../src';

// Round 5, item 78: pushed values update rows with merged cells, autoHeight cells, rowStyle
// and mounted (framework) content in place, keeping the row and cell elements.

interface Row {
  id: number;
  region: string;
  name: string;
  qty: number;
}

let host: HTMLElement;
let grid: Grid<Row>;

const rows = (): Row[] => [
  { id: 1, region: 'North', name: 'Ann', qty: 10 },
  { id: 2, region: 'North', name: 'Bob', qty: 20 },
  { id: 3, region: 'South', name: 'Cid', qty: 30 },
];

function make(columns: ColumnDef<Row>[], extra: Partial<GridOptions<Row>> = {}) {
  host = document.createElement('div');
  document.body.appendChild(host);
  grid = createGrid<Row>(host, { columns, rowData: rows(), getRowId: (r) => r.id, ...extra });
}

afterEach(() => {
  grid?.destroy();
  host?.remove();
});

const cellEl = (r: number, c: number) =>
  host.querySelector<HTMLElement>(`.gn-body .gn-row[data-r="${r}"] .gn-cell[data-c="${c}"]`)!;
const rowEl = (r: number) =>
  host.querySelector<HTMLElement>(`.gn-pane-center .gn-row[data-r="${r}"]`)!;
const core = () => (grid as any).core;

describe('pushed values in place', () => {
  it('keeps rows with merged cells while the merges stay', () => {
    make([
      { field: 'region', merge: true },
      { field: 'qty', type: 'number' },
    ]);
    const merged = cellEl(0, 0);
    expect(merged.classList.contains('gn-cell-merged')).toBe(true);
    const qty = cellEl(1, 1);
    const row = rowEl(1);
    grid.applyTransaction({ update: [{ id: 2, qty: 25 }] });
    expect(cellEl(0, 0)).toBe(merged);
    expect(cellEl(1, 1)).toBe(qty);
    expect(rowEl(1)).toBe(row);
    expect(qty.textContent).toBe('25');
    expect(cellEl(1, 0).classList.contains('gn-cell-merged-cont')).toBe(true);
  });

  it('builds the rows again when a value splits a merge', () => {
    make([
      { field: 'region', merge: true },
      { field: 'qty', type: 'number' },
    ]);
    const row = rowEl(1);
    grid.applyTransaction({ update: [{ id: 2, region: 'East' }] });
    expect(rowEl(1)).not.toBe(row);
    expect(cellEl(0, 0).classList.contains('gn-cell-merged')).toBe(false);
    expect(cellEl(1, 0).textContent).toBe('East');
  });

  it('writes rowStyle into the kept row elements, and takes old properties off', () => {
    make([{ field: 'name' }, { field: 'qty', type: 'number' }], {
      rowStyle: (n) =>
        n.data.qty > 15 ? { background: 'red', height: '99px' } : { color: 'blue' },
    });
    const row = rowEl(0);
    expect(row.style.color).toBe('blue');
    const height = row.style.height;
    grid.applyTransaction({ update: [{ id: 1, qty: 50 }] });
    expect(rowEl(0)).toBe(row);
    expect(row.style.color).toBe('');
    expect(row.style.background).toBe('red');
    grid.applyTransaction({ update: [{ id: 1, qty: 1 }] });
    expect(rowEl(0)).toBe(row);
    expect(row.style.background).toBe('');
    // the grid's own height comes back where the style had overridden it
    expect(row.style.height).toBe(height);
    expect(row.style.color).toBe('blue');
  });

  it('measures autoHeight rows again only when their text changed', () => {
    make([
      { field: 'name', autoHeight: true },
      { field: 'qty', type: 'number' },
    ]);
    const measure = vi.spyOn(core().body as any, 'measure');
    const row = rowEl(0);
    grid.applyTransaction({ update: [{ id: 1, qty: 11 }] });
    expect(measure).not.toHaveBeenCalled();
    grid.applyTransaction({ update: [{ id: 1, name: 'Ann Marie' }] });
    expect(measure).toHaveBeenCalledTimes(1);
    expect(rowEl(0)).toBe(row);
    expect(cellEl(0, 0).textContent).toBe('Ann Marie');
  });

  it('hands a new value to mounted content that can update itself', () => {
    const mounted: string[] = [];
    const updated: string[] = [];
    const cleaned: string[] = [];
    make([
      {
        field: 'qty',
        renderer: (p) => ({
          mount: (el: HTMLElement) => {
            el.textContent = String(p.value);
            mounted.push(String(p.value));
            return () => cleaned.push(String(p.value));
          },
          update: (el: HTMLElement) => {
            el.textContent = String(p.value);
            updated.push(String(p.value));
            return true;
          },
        }),
      },
    ]);
    const cell = cellEl(1, 0);
    const mount = cell.querySelector('.gn-mount')!;
    mounted.length = 0;
    grid.applyTransaction({ update: [{ id: 2, qty: 25 }] });
    expect(cellEl(1, 0)).toBe(cell);
    expect(cell.querySelector('.gn-mount')).toBe(mount);
    expect(mount.textContent).toBe('25');
    expect(updated).toEqual(['25']);
    expect(mounted).toEqual([]);
    expect(cleaned).toEqual([]);
    // the first cleanup still runs when the cell goes
    grid.destroy();
    expect(cleaned).toEqual(['10', '20', '30']);
  });

  it('mounts anew, in the same cell, content that cannot update', () => {
    const cleaned: string[] = [];
    make([
      {
        field: 'qty',
        renderer: (p) => ({
          mount: (el: HTMLElement) => {
            el.textContent = String(p.value);
            return () => cleaned.push(String(p.value));
          },
        }),
      },
    ]);
    const cell = cellEl(1, 0);
    grid.applyTransaction({ update: [{ id: 2, qty: 25 }] });
    expect(cellEl(1, 0)).toBe(cell);
    expect(cell.textContent).toBe('25');
    expect(cleaned).toEqual(['20']);
  });
});
