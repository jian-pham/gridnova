import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath, URL as NodeURL } from 'node:url';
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
  host
    .querySelector('.gn-scroller')!
    .dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));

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

describe('right to left with the theme stylesheet', () => {
  // found by the browser tests (apps/e2e): jsdom does no layout, so these check the rules
  const css = readFileSync(
    // Node's URL: jsdom's own does not pass fileURLToPath
    fileURLToPath(new NodeURL('../src/styles/gridnova.css', import.meta.url)),
    'utf8',
  );
  let style: HTMLStyleElement;
  let page: HTMLElement;
  beforeEach(() => {
    style = document.createElement('style');
    style.textContent = css;
    document.head.appendChild(style);
    // an Arabic or Hebrew page
    page = document.createElement('div');
    page.dir = 'rtl';
    page.style.direction = 'rtl';
    document.body.appendChild(page);
  });
  afterEach(() => {
    style.remove();
    page.remove();
  });
  const inPage = (rtl: boolean) => {
    host = document.createElement('div');
    page.appendChild(host);
    return createGrid<Row>(host, {
      columns: [{ field: 'a' }],
      rowData: [{ id: 1, a: 'x', b: 'y', c: 'z' }],
      rtl,
    });
  };

  it('lays the scroller out left to right, so the panes are not flipped twice', () => {
    // the page's direction reached the scroller: the mirrored panes flipped back, left-pinned
    // columns sat on the left and scrolled away, and scrollLeft went negative
    for (const rtl of [true, false]) {
      grid = inPage(rtl);
      const scroller = host.querySelector<HTMLElement>('.gn-scroller')!;
      expect(getComputedStyle(scroller).direction).toBe('ltr');
      grid.destroy();
      host.remove();
    }
  });

  it('puts the resize handle on the left edge of a header, where the column ends', () => {
    // it sat on the right edge (where the column starts) yet dragging it left widened the
    // column: the edge moved away from the mouse
    grid = inPage(true);
    const handle = host.querySelector<HTMLElement>('.gn-header-leaf .gn-resize')!;
    const s = getComputedStyle(handle);
    // inside the cell: the cell clips what sticks out, and Firefox gives the edge pixel itself
    // to the header pane
    expect(s.left).toBe('0px');
    expect(s.right).toBe('auto');
  });
});
