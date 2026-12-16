import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type Grid } from '../src';

interface Row {
  id: number;
  region: string;
  city: string;
}

let host: HTMLElement;
let grid: Grid<Row>;

afterEach(() => {
  grid?.destroy();
  host?.remove();
});

describe('merged cells in two columns', () => {
  it('stack earlier merges above merges that start inside them', () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    const cities = ['A', 'A', 'B', 'B', 'B', 'C', 'C', 'C'];
    grid = createGrid<Row>(host, {
      columns: [
        { field: 'region', merge: true },
        { field: 'city', merge: true },
      ],
      rowData: cities.map((city, i) => ({ id: i, region: i < 6 ? 'North' : 'East', city })),
      getRowId: (r) => r.id,
    });
    const z = (r: number) =>
      Number(
        host.querySelector<HTMLElement>(`.gn-pane-center .gn-row[data-r="${r}"]`)?.style.zIndex ||
          0,
      );
    // anchors: 0 (region North, city A), 2 (city B), 5 (city C), 6 (region East)
    expect(z(0)).toBeGreaterThan(z(2));
    expect(z(2)).toBeGreaterThan(z(5));
    expect(z(5)).toBeGreaterThan(z(6));
    expect(z(6)).toBeGreaterThan(0);
    expect(z(1)).toBe(0);
    const top = Number(
      host.querySelector<HTMLElement>('.gn-root')!.style.getPropertyValue('--gn-merge-z'),
    );
    expect(top).toBeGreaterThanOrEqual(z(0));
  });
});

describe('focus outline on a merged cell', () => {
  it('covers the whole merged cell', () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    grid = createGrid<Row>(host, {
      columns: [{ field: 'region', merge: true }, { field: 'city' }],
      rowData: ['N', 'N', 'N', 'E'].map((region, i) => ({ id: i, region, city: `c${i}` })),
      getRowId: (r) => r.id,
    });
    grid.setFocusedCell(1, 'region');
    const box = [...host.querySelectorAll<HTMLElement>('.gn-range-box')].find((b) => !b.hidden)!;
    expect(box.classList.contains('gn-range-single')).toBe(true);
    expect(box.style.height).toBe(`${3 * 34}px`);
  });
});
