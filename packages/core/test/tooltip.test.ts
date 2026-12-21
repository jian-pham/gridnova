import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createGrid, type Grid, type GridOptions } from '../src';

interface Row {
  id: number;
  name: string;
  note: string;
  qty: number;
}

let host: HTMLElement;
let grid: Grid<Row>;

function make(options: Partial<GridOptions<Row>> = {}): Grid<Row> {
  host = document.createElement('div');
  document.body.appendChild(host);
  return createGrid<Row>(host, {
    columns: [
      { field: 'name', tooltip: true, headerTooltip: 'Customer name' },
      { field: 'note', tooltip: 'overflow' },
      {
        field: 'qty',
        type: 'number',
        tooltip: (p) => ((p.value as number) > 1 ? `${p.value} units` : null),
      },
    ],
    rowData: [
      { id: 1, name: 'Ann', note: 'short', qty: 1 },
      { id: 2, name: 'Bob', note: 'a very long note that does not fit', qty: 5 },
    ],
    getRowId: (r) => r.id,
    ...options,
  });
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  grid?.destroy();
  host?.remove();
  vi.useRealTimers();
});

const cell = (r: number, colId: string) => {
  const c = grid.getColumns().findIndex((x) => x.colId === colId);
  return host.querySelector<HTMLElement>(
    `.gn-body .gn-row[data-r="${r}"] .gn-cell[data-c="${c}"]`,
  )!;
};
const header = (colId: string) =>
  host.querySelector<HTMLElement>(`.gn-header-leaf[data-col-id="${colId}"]`)!;
const hover = (target: Element) =>
  target.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
const tip = () => host.querySelector<HTMLElement>('.gn-tooltip');
const cutOff = (node: HTMLElement) => {
  Object.defineProperty(node, 'scrollWidth', { configurable: true, value: 300 });
  Object.defineProperty(node, 'clientWidth', { configurable: true, value: 100 });
};

describe('tooltips', () => {
  it('shows a cell tooltip after the delay, and hides it on leave', () => {
    grid = make();
    hover(cell(0, 'name'));
    expect(tip()).toBeNull();
    vi.advanceTimersByTime(499);
    expect(tip()).toBeNull();
    vi.advanceTimersByTime(1);
    expect(tip()!.textContent).toBe('Ann');
    expect(tip()!.getAttribute('role')).toBe('tooltip');
    expect(cell(0, 'name').getAttribute('aria-describedby')).toBe(tip()!.id);

    // moving to the next cell shows its tooltip at once
    hover(cell(1, 'name'));
    expect(tip()!.textContent).toBe('Bob');
    host.querySelector('.gn-root')!.dispatchEvent(new MouseEvent('mouseleave'));
    expect(tip()).toBeNull();
    expect(cell(1, 'name').hasAttribute('aria-describedby')).toBe(false);
  });

  it('hides on Escape, with the pointer still over the cell', () => {
    grid = make();
    hover(cell(0, 'name'));
    vi.advanceTimersByTime(500);
    expect(tip()).not.toBeNull();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(tip()).toBeNull();
    expect(cell(0, 'name').hasAttribute('aria-describedby')).toBe(false);
  });

  it("'overflow' shows only cut-off text; a function picks the text", () => {
    grid = make({ tooltipDelay: 0 });
    hover(cell(1, 'note'));
    expect(tip()).toBeNull();
    cutOff(cell(1, 'note'));
    hover(cell(0, 'name'));
    hover(cell(1, 'note'));
    expect(tip()!.textContent).toBe('a very long note that does not fit');
    hover(cell(0, 'qty'));
    expect(tip()).toBeNull();
    hover(cell(1, 'qty'));
    expect(tip()!.textContent).toBe('5 units');
  });

  it('shows header tooltips, and cut-off header text', () => {
    grid = make({ tooltipDelay: 0 });
    hover(header('name'));
    expect(tip()!.textContent).toBe('Customer name');
    hover(header('note'));
    expect(tip()).toBeNull();
    cutOff(header('note').querySelector('.gn-header-label')!);
    hover(header('qty'));
    hover(header('note'));
    expect(tip()!.textContent).toBe('note');
  });

  it('shows validation messages on hover and on keyboard focus', () => {
    grid = make({
      columns: [{ field: 'name', required: true }, { field: 'note' }, { field: 'qty' }],
      editable: true,
    });
    grid.setValue(2, 'name', '');
    grid.validate({ focus: false });
    const bad = cell(1, 'name');
    expect(bad.getAttribute('aria-invalid')).toBe('true');
    expect(bad.title).toBe('');
    hover(bad);
    vi.advanceTimersByTime(500);
    expect(tip()!.classList.contains('gn-tooltip-error')).toBe(true);
    host.querySelector('.gn-root')!.dispatchEvent(new MouseEvent('mouseleave'));

    grid.focus();
    grid.setFocusedCell(1, 'name');
    expect(tip()!.textContent).toBeTruthy();
    expect(tip()!.classList.contains('gn-tooltip-error')).toBe(true);
    grid.setFocusedCell(0, 'name');
    expect(tip()).toBeNull();
  });

  it('hides on mousedown and while editing, and has no tooltip without the option', () => {
    grid = make({ tooltipDelay: 0, editable: true });
    hover(cell(0, 'name'));
    expect(tip()).not.toBeNull();
    cell(0, 'name').dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(tip()).toBeNull();
    grid.destroy();

    grid = make({ tooltipDelay: 0, columns: [{ field: 'name' }] });
    hover(cell(0, 'name'));
    expect(tip()).toBeNull();
  });
});

describe('the message of a refused save', () => {
  it('shows by itself on the first invalid cell', async () => {
    grid = make({
      columns: [{ field: 'name', required: true }, { field: 'note' }, { field: 'qty' }],
      editable: true,
    });
    grid.setValue(2, 'name', '');
    const result = await grid.save(() => undefined);
    expect(result.reason).toBe('invalid');
    expect(tip()).toBeNull(); // not before the grid has scrolled to the cell
    vi.advanceTimersToNextFrame();
    expect(tip()!.textContent).toBe('name is required');
    expect(tip()!.classList.contains('gn-tooltip-error')).toBe(true);
    expect(cell(1, 'name').getAttribute('aria-describedby')).toBe(tip()!.id);
  });

  it('stays hidden when the user moved on, or with focus: false', () => {
    grid = make({
      columns: [{ field: 'name', required: true }, { field: 'note' }, { field: 'qty' }],
      editable: true,
    });
    grid.setValue(2, 'name', '');
    grid.validate();
    grid.setFocusedCell(0, 'note');
    vi.advanceTimersToNextFrame();
    expect(tip()).toBeNull();
    grid.validate({ focus: false });
    vi.advanceTimersToNextFrame();
    expect(tip()).toBeNull();
  });
});
