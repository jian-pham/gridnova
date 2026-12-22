import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createGrid, type Grid, type GridOptions, type ListItemParams } from '../src';

interface Row {
  id: number;
  name: string;
  city: string;
  qty: number;
}

let host: HTMLElement;
let grid: Grid<Row> | undefined;
let viewport = 1000;
const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');

beforeEach(() => {
  viewport = 1000;
  // jsdom has no layout: give the grid a width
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

const rows: Row[] = [
  { id: 1, name: 'Ann', city: 'Hanoi', qty: 3 },
  { id: 2, name: 'Bob', city: 'Hue', qty: 5 },
  { id: 3, name: 'Cid', city: 'Hanoi', qty: 1 },
];

const card = ({ data }: ListItemParams<Row>) => {
  const box = document.createElement('div');
  box.className = 'card';
  box.textContent = `${data.name} · ${data.city}`;
  return box;
};

function make(options: Partial<GridOptions<Row>> = {}): Grid<Row> {
  grid = createGrid<Row>(host, {
    columns: [{ field: 'name' }, { field: 'city' }, { field: 'qty', type: 'number' }],
    rowData: rows,
    getRowId: (r) => r.id,
    listView: { renderer: card },
    ...options,
  });
  return grid;
}

// in row order: rows keep their elements when a sort moves them, so the DOM order may differ
const cards = () =>
  [...host.querySelectorAll<HTMLElement>('.gn-cell-list .card')]
    .sort((a, b) => rowOf(a) - rowOf(b))
    .map((c) => c.textContent);
const rowOf = (e: Element) => Number(e.closest<HTMLElement>('.gn-row')!.dataset.r);
const root = () => host.querySelector<HTMLElement>('.gn-root')!;
const centerRows = () => [
  ...host.querySelectorAll<HTMLElement>('.gn-body .gn-pane-center .gn-row'),
];

describe('list view', () => {
  it('shows every row as a card without a breakpoint', () => {
    const g = make();
    expect(g.isListView()).toBe(true);
    expect(cards()).toEqual(['Ann · Hanoi', 'Bob · Hue', 'Cid · Hanoi']);
    expect(root().classList.contains('gn-list-view')).toBe(true);
    expect(host.querySelector<HTMLElement>('.gn-header')!.style.display).toBe('none');
    // one cell per row, 3 table rows tall
    expect(centerRows()[0].children.length).toBe(1);
    expect(centerRows()[1].style.transform).toBe('translateY(102px)');
  });

  it('is off without the option', () => {
    const g = make({ listView: undefined });
    expect(g.isListView()).toBe(false);
    expect(host.querySelector('.gn-cell-list')).toBeNull();
  });

  it('switches at the breakpoint as the grid is resized', async () => {
    viewport = 400;
    const g = make({ listView: { renderer: card, breakpoint: 600, rowHeight: 80 } });
    const seen: boolean[] = [];
    g.on('listViewChanged', (e) => seen.push(e.active));
    expect(g.isListView()).toBe(true);
    expect(centerRows()[1].style.transform).toBe('translateY(80px)');
    viewport = 800;
    g.refresh();
    expect(g.isListView()).toBe(false);
    expect(host.querySelector('.gn-cell-list')).toBeNull();
    expect(host.querySelector<HTMLElement>('.gn-header')!.style.display).toBe('');
    expect(centerRows()[0].children.length).toBe(3);
    await Promise.resolve();
    viewport = 500;
    g.refresh();
    await Promise.resolve();
    expect(g.isListView()).toBe(true);
    expect(seen).toEqual([true, false, true]);
  });

  it('keeps sorting and filtering', () => {
    const g = make();
    g.setSortModel([{ colId: 'qty', dir: 'asc' }]);
    expect(cards()).toEqual(['Cid · Hanoi', 'Ann · Hanoi', 'Bob · Hue']);
    g.setQuickFilter('hue');
    expect(cards()).toEqual(['Bob · Hue']);
  });

  it('selects rows with a click and with the checkbox column', () => {
    const g = make({ checkboxColumn: true });
    expect(host.querySelectorAll('.gn-pane-left .gn-cell-check').length).toBe(3);
    const second = host.querySelectorAll<HTMLElement>('.gn-cell-list')[1];
    second.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    expect(g.getFocusedCell()?.rowIndex).toBe(1);
    const box = host.querySelectorAll<HTMLElement>('.gn-pane-left .gn-cell-check')[2];
    box.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    expect(g.getSelectedRows().map((r) => r.id)).toEqual([3]);
  });

  it('moves between cards with the arrow keys', () => {
    const g = make();
    g.setFocusedCell(0, 0);
    host
      .querySelector('.gn-scroller')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(g.getFocusedCell()?.rowIndex).toBe(1);
  });

  it('shows group rows with their toggle, at the table row height', () => {
    make({ groupBy: ['city'], groupDefaultExpanded: true });
    const groups = host.querySelectorAll('.gn-row-group .gn-cell-list');
    expect([...groups].map((c) => c.querySelector('.gn-group-label')!.textContent)).toEqual([
      'Hanoi',
      'Hue',
    ]);
    expect(groups[0].querySelector('.gn-toggle')).not.toBeNull();
    // the group row is 34 px, then a 102 px card
    expect(centerRows()[1].style.transform).toBe('translateY(34px)');
    expect(centerRows()[2].style.transform).toBe('translateY(136px)');
  });

  it('exports the columns, not the cards', () => {
    const g = make({ groupBy: ['city'] });
    expect(g.getCsv().split('\r\n')[0]).toBe('name,city,qty');
    expect(g.getCsv({ includeGroupRows: true }).split('\r\n')[1]).toBe('Hanoi (2),,');
  });

  it('measures cards with rowHeight auto', () => {
    make({ listView: { renderer: card, rowHeight: 'auto' } });
    // jsdom measures nothing: the cards keep the estimate
    expect(host.querySelectorAll('.gn-cell-list').length).toBe(3);
  });

  it('turns on and off with setOptions', () => {
    const g = make({ listView: undefined });
    g.setOptions({ listView: { renderer: card } });
    expect(cards().length).toBe(3);
    g.setOptions({ listView: undefined });
    expect(g.isListView()).toBe(false);
    expect(centerRows()[0].children.length).toBe(3);
  });
});
