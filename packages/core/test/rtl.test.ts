import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type Grid } from '../src';

interface Row {
  id: number;
  a: string;
  b: string;
  c: string;
}

let host: HTMLElement;
let grid: Grid<Row>;

function make(rtl: boolean): Grid<Row> {
  host = document.createElement('div');
  document.body.appendChild(host);
  return createGrid<Row>(host, {
    columns: [{ field: 'a', width: 100 }, { field: 'b', width: 100 }, { field: 'c' }],
    rowData: [{ id: 1, a: 'x', b: 'y', c: 'z' }],
    getRowId: (r) => r.id,
    rtl,
  });
}

afterEach(() => {
  grid?.destroy();
  host?.remove();
});

const root = () => host.querySelector<HTMLElement>('.gn-root')!;
const key = (k: string) =>
  root().dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));

describe('right to left', () => {
  it('marks the root, and is off by default', () => {
    grid = make(true);
    expect(root().classList.contains('gn-rtl')).toBe(true);
    grid.destroy();
    host.remove();
    grid = make(false);
    expect(root().classList.contains('gn-rtl')).toBe(false);
  });

  it('turns the arrow keys around', () => {
    grid = make(true);
    grid.setFocusedCell(0, 1);
    key('ArrowLeft');
    expect(grid.getFocusedCell()!.colId).toBe('c');
    key('ArrowRight');
    key('ArrowRight');
    expect(grid.getFocusedCell()!.colId).toBe('a');
  });

  it('widens a column when its edge is dragged to the left', () => {
    grid = make(true);
    const handle = host.querySelector<HTMLElement>('.gn-header-leaf[data-col-id="a"] .gn-resize')!;
    handle.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 500 }));
    document.dispatchEvent(new MouseEvent('mousemove', { clientX: 460 }));
    document.dispatchEvent(new MouseEvent('mouseup', { clientX: 460 }));
    expect(grid.getColumns().find((c) => c.colId === 'a')!.width).toBe(140);
  });
});
