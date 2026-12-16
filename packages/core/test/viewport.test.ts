import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type Grid, type GridOptions, type ViewportRange } from '../src';

interface Row {
  id: number;
  sym: string;
  price: number;
}

let host: HTMLElement;
let grid: Grid<Row>;

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

function make(options: Partial<GridOptions<Row>> = {}): Grid<Row> {
  host = document.createElement('div');
  document.body.appendChild(host);
  return createGrid<Row>(host, {
    columns: [
      { field: 'sym', editable: true },
      { field: 'price', type: 'number', aggregate: 'sum' },
    ],
    rowData: Array.from({ length: 200 }, (_, i) => ({ id: i + 1, sym: `S${i + 1}`, price: 10 })),
    getRowId: (r) => r.id,
    viewportDebounce: 5,
    ...options,
  });
}

afterEach(() => {
  grid?.destroy();
  host?.remove();
});

describe('live viewport data', () => {
  it('subscribes for the rows in view and applies what is pushed', async () => {
    const subs: ViewportRange<Row>[] = [];
    const offs: number[] = [];
    let push!: (c: Array<Partial<Row>>) => void;
    grid = make({
      flashChanges: true,
      viewportSource: {
        subscribe(range, p) {
          subs.push(range);
          push = p;
          const n = subs.length;
          return () => offs.push(n);
        },
      },
    });
    await tick(20);
    expect(subs).toHaveLength(1);
    expect(subs[0].firstRow).toBe(0);
    expect(subs[0].rowIds[0]).toBe('1');
    expect(subs[0].rowIds.length).toBeGreaterThan(5);
    expect(subs[0].rowIds.length).toBeLessThan(200);
    expect(subs[0].rows[0].sym).toBe('S1');

    const changed: number[] = [];
    grid.on('cellValueChanged', () => changed.push(1));
    // several pushes in one frame are merged
    push([{ id: 1, price: 11 }]);
    push([
      { id: 1, price: 12 },
      { id: 2, price: 5 },
    ]);
    await tick(40);
    expect(grid.getNode(1)!.data.price).toBe(12);
    expect(grid.getNode(2)!.data.price).toBe(5);
    expect(changed).toEqual([]); // not the user's changes
    expect(grid.hasChanges()).toBe(false);
    // the footer total moved
    expect(host.querySelector('.gn-footer')!.textContent).toContain('1,997');
    // the cell flashed (flashChanges)
    expect(host.querySelector('.gn-flash-up, .gn-flash-down, [class*="gn-flash"]')).not.toBeNull();

    // the view moves: the old subscription ends, a new one starts; old pushes are ignored
    const old = push;
    grid.setFilterModel({ sym: { op: 'contains', value: '5' } });
    await tick(20);
    expect(subs).toHaveLength(2);
    expect(offs).toEqual([1]);
    expect(subs[1].rowIds[0]).toBe('5');
    old([{ id: 5, price: 99 }]);
    await tick(40);
    expect(grid.getNode(5)!.data.price).toBe(10);

    grid.destroy();
    expect(offs).toEqual([1, 2]);
  });

  it('holds values for a row being edited until the editor closes', async () => {
    let push!: (c: Array<Partial<Row>>) => void;
    grid = make({
      viewportSource: {
        subscribe(_range, p) {
          push = p;
        },
      },
    });
    await tick(20);
    grid.startEditing(0, 0);
    push([{ id: 1, price: 50 }]);
    await tick(40);
    expect(grid.getNode(1)!.data.price).toBe(10);
    grid.stopEditing();
    await tick(10);
    expect(grid.getNode(1)!.data.price).toBe(50);
  });

  it('setOptions({ viewportSource: undefined }) unsubscribes', async () => {
    let offs = 0;
    grid = make({ viewportSource: { subscribe: () => () => offs++ } });
    await tick(20);
    grid.setOptions({ viewportSource: undefined });
    expect(offs).toBe(1);
  });
});
