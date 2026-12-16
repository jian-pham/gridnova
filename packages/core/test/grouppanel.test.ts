import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type Grid } from '../src';

interface Row {
  id: number;
  region: string;
  product: string;
  qty: number;
}

let host: HTMLElement;
let grid: Grid<Row>;

function make(): Grid<Row> {
  host = document.createElement('div');
  document.body.appendChild(host);
  return createGrid<Row>(host, {
    columns: [
      { field: 'region', header: 'Region' },
      { field: 'product', header: 'Product' },
      { field: 'qty', header: 'Qty', type: 'number', aggregate: 'sum' },
    ],
    rowData: [
      { id: 1, region: 'North', product: 'Pen', qty: 1 },
      { id: 2, region: 'South', product: 'Cup', qty: 2 },
    ],
    getRowId: (r) => r.id,
    groupPanel: true,
  });
}

afterEach(() => {
  grid?.destroy();
  host?.remove();
});

const panel = () => host.querySelector<HTMLElement>('.gn-group-panel')!;
const chips = () => [...host.querySelectorAll('.gn-group-chip-label')].map((c) => c.textContent);
const leaf = (id: string) =>
  host.querySelector<HTMLElement>(`.gn-header-leaf[data-col-id="${id}"]`)!;

/** Drags a header to a point; the panel is the strip y 0–38. */
function dragHeader(id: string, x: number, y: number) {
  panel().getBoundingClientRect = () =>
    ({ left: 0, right: 800, top: 0, bottom: 38, width: 800, height: 38 }) as DOMRect;
  leaf(id).dispatchEvent(
    new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 300, clientY: 60 }),
  );
  document.dispatchEvent(new MouseEvent('mousemove', { clientX: x, clientY: y }));
  const over = panel().classList.contains('gn-group-panel-over');
  document.dispatchEvent(new MouseEvent('mouseup', { clientX: x, clientY: y }));
  return over;
}

describe('group panel', () => {
  it('shows a hint, then groups by headers dropped on it', () => {
    grid = make();
    expect(panel().hidden).toBe(false);
    expect(host.querySelector('.gn-root')!.classList.contains('gn-has-group-panel')).toBe(true);
    expect(panel().textContent).toContain('Drag a column header here');

    expect(dragHeader('region', 100, 20)).toBe(true);
    expect(grid.getGroupBy()).toEqual(['region']);
    dragHeader('product', 100, 20);
    expect(grid.getGroupBy()).toEqual(['region', 'product']);
    expect(chips()).toEqual(['Region', 'Product']);
    expect(host.querySelectorAll('.gn-group-chip-sep')).toHaveLength(1);
    dragHeader('region', 100, 20); // already grouped: nothing changes
    expect(grid.getGroupBy()).toEqual(['region', 'product']);
  });

  it('ungroups with × and follows setGroupBy', () => {
    grid = make();
    grid.setGroupBy(['product', 'region']);
    expect(chips()).toEqual(['Product', 'Region']);
    host.querySelector<HTMLButtonElement>('.gn-group-chip-remove')!.click();
    expect(grid.getGroupBy()).toEqual(['region']);
  });

  it('reorders chips by dragging, and ungroups when dropped off the bar', () => {
    grid = make();
    grid.setGroupBy(['region', 'product']);
    const chip = (id: string) =>
      host.querySelector<HTMLElement>(`.gn-group-chip[data-id="${id}"]`)!;
    panel().getBoundingClientRect = () => ({ left: 0, right: 800, top: 0, bottom: 38 }) as DOMRect;
    chip('region').getBoundingClientRect = () => ({ left: 10, width: 80 }) as DOMRect;
    chip('product').getBoundingClientRect = () => ({ left: 110, width: 80 }) as DOMRect;
    const drag = (id: string, x: number, y: number) => {
      chip(id).dispatchEvent(
        new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 150, clientY: 20 }),
      );
      document.dispatchEvent(new MouseEvent('pointermove', { clientX: x, clientY: y }));
      document.dispatchEvent(new MouseEvent('pointerup', { clientX: x, clientY: y }));
    };
    drag('product', 20, 20); // before Region
    expect(grid.getGroupBy()).toEqual(['product', 'region']);
    chip('region').getBoundingClientRect = () => ({ left: 110, width: 80 }) as DOMRect;
    drag('region', 150, 200); // far below the bar
    expect(grid.getGroupBy()).toEqual(['product']);
  });

  it('still moves columns when dropped on the header', () => {
    grid = make();
    expect(dragHeader('qty', 0, 60)).toBe(false);
    expect(grid.getGroupBy()).toEqual([]);
  });
});
