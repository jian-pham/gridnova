import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type Grid } from '../src';

let grid: Grid<{ id: number }> | undefined;
afterEach(() => grid?.destroy());

describe('scrollbarGutter', () => {
  it('marks the root only while it is stable, also after another option changes', () => {
    const host = document.createElement('div');
    grid = createGrid<{ id: number }>(host, { columns: [{ field: 'id' }], rowData: [{ id: 1 }] });
    const stable = () => host.querySelector('.gn-stable-gutter') !== null;
    expect(stable()).toBe(false);
    grid.setOptions({ scrollbarGutter: 'stable' });
    expect(stable()).toBe(true);
    grid.setOptions({ density: 'compact' });
    expect(stable()).toBe(true);
    grid.setOptions({ scrollbarGutter: 'auto' });
    expect(stable()).toBe(false);
  });
});
