import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createGrid, type ColumnDef, type Grid, type GridOptions } from '../src';

interface Row {
  id: number;
  name: string;
  city: string;
  phone: string;
  qty: number;
}

let host: HTMLElement;
let grid: Grid<Row> | undefined;
let viewport = 1000;
const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');

beforeEach(() => {
  viewport = 1000;
  // jsdom has no layout: give the grid's scroller a width
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    get(this: HTMLElement) {
      return this.classList.contains('gn-scroller') || this.classList.contains('gn-root')
        ? viewport
        : 0;
    },
  });
  host = document.createElement('div');
  document.body.appendChild(host);
});

afterEach(() => {
  grid?.destroy();
  grid = undefined;
  host.remove();
  if (original) Object.defineProperty(HTMLElement.prototype, 'clientWidth', original);
});

const columns: ColumnDef<Row>[] = [
  { field: 'name', width: 200 },
  { field: 'city', width: 200 },
  { field: 'phone', width: 200 },
  { field: 'qty', width: 100, type: 'number' },
];

const rows: Row[] = [
  { id: 1, name: 'Ann', city: 'Hanoi', phone: '0901', qty: 3 },
  { id: 2, name: 'Bob', city: 'Hue', phone: '0902', qty: 5 },
];

function make(options: Partial<GridOptions<Row>> = {}): Grid<Row> {
  grid = createGrid<Row>(host, {
    columns,
    rowData: rows,
    getRowId: (r) => r.id,
    responsive: true,
    ...options,
  });
  return grid;
}

/** Shows the grid at a new width, as the resize observer would. */
function resize(g: Grid<Row>, width: number): void {
  viewport = width;
  g.refresh();
}

const headers = () =>
  [...host.querySelectorAll<HTMLElement>('.gn-header .gn-header-cell[data-c]')].map(
    (c) => c.dataset.colId ?? c.textContent,
  );
const toggles = () => host.querySelectorAll<HTMLElement>('.gn-expand-toggle');

describe('responsive columns', () => {
  it('changes nothing while the columns fit', () => {
    const g = make();
    expect(g.getResponsiveHidden()).toEqual([]);
    expect(host.querySelector('.gn-cell-expand')).toBeNull();
    expect(g.getColumns().map((c) => c.colId)).toEqual(['name', 'city', 'phone', 'qty']);
  });

  it('is off by default: narrow grids scroll', () => {
    viewport = 300;
    const g = make({ responsive: undefined });
    expect(g.getResponsiveHidden()).toEqual([]);
    expect(host.querySelectorAll('.gn-pane-center .gn-row')[0].children.length).toBe(4);
  });

  it('hides the last columns first when no column has a priority', () => {
    viewport = 560;
    const g = make();
    // 700 px of columns: qty (100) and phone (200) go, the + column (32) comes
    expect(g.getResponsiveHidden()).toEqual(['phone', 'qty']);
    expect(toggles().length).toBe(2);
    // the user did not hide them
    expect(g.getColumns().every((c) => !c.hidden)).toBe(true);
    resize(g, 1000);
    expect(g.getResponsiveHidden()).toEqual([]);
    expect(toggles().length).toBe(0);
  });

  it('hides the lowest hidingPriority first, never the last data column', () => {
    viewport = 450;
    const g = make({
      columns: [
        { field: 'name', width: 200, hidingPriority: 0 },
        { field: 'city', width: 200, hidingPriority: 2 },
        { field: 'phone', width: 200, hidingPriority: 1 },
        { field: 'qty', width: 100 },
      ],
    });
    // name holds the toggles and stays; qty has no priority and stays
    expect(g.getResponsiveHidden()).toEqual(['city', 'phone']);
    resize(g, 100);
    expect(g.getResponsiveHidden()).toEqual(['city', 'phone']);
    resize(g, 600);
    expect(g.getResponsiveHidden()).toEqual(['phone']);
  });

  it('keeps one data column whatever the width', () => {
    viewport = 50;
    const g = make();
    expect(g.getResponsiveHidden()).toEqual(['city', 'phone', 'qty']);
  });

  it('shows the hidden values under the row when its + is pressed', () => {
    viewport = 560;
    const g = make();
    const seen: Array<{ open: boolean }> = [];
    g.on('rowDetailToggled', (e) => seen.push({ open: e.open }));
    const toggle = toggles()[0];
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(toggle.getAttribute('aria-label')).toBe('Show more');
    toggle.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    expect(seen).toEqual([{ open: true }]);
    const panel = host.querySelector<HTMLElement>('.gn-detail')!;
    expect(panel.getAttribute('aria-label')).toBe('Hidden columns');
    const items = [...panel.querySelectorAll('.gn-responsive-item')].map((i) => [
      i.querySelector('dt')!.textContent,
      i.querySelector('dd')!.textContent,
    ]);
    expect(items).toEqual([
      ['phone', '0901'],
      ['qty', '3'],
    ]);
    expect(toggles()[0].getAttribute('aria-expanded')).toBe('true');
    expect(toggles()[0].getAttribute('aria-label')).toBe('Show less');
  });

  it('opens and closes from the keyboard on the + cell', () => {
    viewport = 560;
    const g = make();
    g.setFocusedCell(0, '__expand');
    const root = host.querySelector<HTMLElement>('.gn-scroller')!;
    const key = (k: string) =>
      root.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
    key('Enter');
    expect(g.isDetailOpen(1)).toBe(true);
    key(' ');
    expect(g.isDetailOpen(1)).toBe(false);
    key('ArrowRight');
    expect(g.isDetailOpen(1)).toBe(true);
    key('ArrowLeft');
    expect(g.isDetailOpen(1)).toBe(false);
  });

  it('updates the values after an edit, and the list after a resize', () => {
    viewport = 560;
    const g = make();
    g.setDetailOpen(1, true);
    g.setValue(1, 'qty', 42);
    const value = () =>
      host.querySelector('.gn-responsive-item[data-col-id="qty"] dd')?.textContent ?? null;
    expect(value()).toBe('42');
    resize(g, 680);
    expect(g.getResponsiveHidden()).toEqual(['qty']);
    expect(host.querySelectorAll('.gn-responsive-item').length).toBe(1);
    resize(g, 1000);
    expect(host.querySelector('.gn-detail')).toBeNull();
  });

  it('fires responsiveColumnsChanged when the hidden set changes', async () => {
    viewport = 560;
    const g = make();
    const seen: string[][] = [];
    g.on('responsiveColumnsChanged', (e) => seen.push(e.hidden));
    await Promise.resolve();
    resize(g, 680);
    await Promise.resolve();
    resize(g, 690); // same set: no event
    await Promise.resolve();
    expect(seen).toEqual([['phone', 'qty'], ['qty']]);
  });

  it('exports and quick-filters the hidden columns too', () => {
    viewport = 560;
    const g = make();
    expect(g.getCsv().split('\r\n')[0]).toBe('name,city,phone,qty');
    g.setQuickFilter('0902');
    expect(g.getDisplayedRowCount()).toBe(1);
  });

  it('leaves columns the user hid alone', () => {
    viewport = 560;
    const g = make();
    g.setColumnVisible('phone', false);
    expect(g.getResponsiveHidden()).toEqual([]);
    expect(g.getColumns().find((c) => c.colId === 'phone')!.hidden).toBe(true);
  });

  it('can be turned off with setOptions', () => {
    viewport = 560;
    const g = make();
    g.setOptions({ responsive: false });
    expect(g.getResponsiveHidden()).toEqual([]);
    expect(toggles().length).toBe(0);
    expect(headers().length).toBe(4);
  });

  it('keeps master–detail content under the hidden values', () => {
    viewport = 560;
    const g = make({
      detailRenderer: ({ data }) => `Orders of ${data.name}`,
      detailHeight: 120,
    });
    g.setDetailOpen(1, true);
    const panel = host.querySelector<HTMLElement>('.gn-detail')!;
    expect(panel.querySelectorAll('.gn-responsive-item').length).toBe(2);
    const content = panel.querySelector<HTMLElement>('.gn-detail-content')!;
    expect(content.textContent).toBe('Orders of Ann');
    expect(content.style.height).toBe('120px');
    resize(g, 1000);
    // all columns fit again: the panel holds the content only, and the toggle is back in name
    const again = host.querySelector<HTMLElement>('.gn-detail')!;
    expect(again.querySelector('.gn-responsive-detail')).toBeNull();
    expect(again.textContent).toBe('Orders of Ann');
    expect(host.querySelector('.gn-cell .gn-detail-toggle')).not.toBeNull();
  });
});
