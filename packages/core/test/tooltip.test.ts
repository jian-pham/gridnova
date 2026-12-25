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

  it('takes the user to the first cell the server refused, with its message', async () => {
    const outside = document.body.appendChild(document.createElement('button'));
    outside.focus();
    grid = make({ editable: true, pagination: true, pageSize: 1 });
    grid.setValue(1, 'name', 'Al');
    grid.setValue(2, 'note', 'x');
    const errors = [
      { rowId: 'gone', colId: 'name', message: 'Not displayed' },
      { rowId: 2, colId: 'note', message: 'Note refused' },
      { rowId: 1, colId: 'name', message: 'Name refused' },
    ];
    // the first in the answer that can be shown, on another page
    expect((await grid.save(() => ({ errors }))).reason).toBe('server');
    vi.advanceTimersByTime(50);
    expect(grid.getFocusedCell()).toMatchObject({ rowId: '2', colId: 'note' });
    expect(tip()!.textContent).toBe('Note refused');
    expect(tip()!.classList.contains('gn-tooltip-error')).toBe(true);
    expect(document.activeElement).not.toBe(outside);

    // left where the user is
    grid.setFocusedCell(0, 'qty');
    expect(tip()).toBeNull();
    outside.focus();
    await grid.save(() => ({ errors }), { focus: false });
    vi.advanceTimersByTime(50);
    expect(grid.getFocusedCell()?.colId).toBe('qty');
    expect(tip()).toBeNull();
    expect(document.activeElement).toBe(outside);

    // the user went elsewhere while the server was thinking: the keyboard stays there
    const other = document.body.appendChild(document.createElement('input'));
    await grid.save(() => {
      other.focus();
      return { errors };
    });
    expect(document.activeElement).toBe(other);
    outside.remove();
    other.remove();
  });

  it('goes on to the next error when one is corrected, not after other edits', () => {
    grid = make({ editable: true });
    grid.showErrors([
      { rowId: 2, colId: 'qty', message: 'Too many' },
      { rowId: 1, message: 'Changed by somebody else' },
      { rowId: 1, colId: 'note', message: 'Too short' },
    ]);
    const type = (text: string, key: string) => {
      const f = grid.getFocusedCell()!;
      grid.startEditing(f.rowIndex, f.colIndex);
      const input = host.querySelector<HTMLInputElement>('.gn-editor input, input.gn-editor')!;
      input.value = text;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
      vi.advanceTimersByTime(50);
    };
    const at = () => `${grid.getFocusedCell()?.rowId}:${grid.getFocusedCell()?.colId}`;
    type('3', 'Enter');
    expect([at(), tip()!.textContent]).toEqual(['1:name', 'Changed by somebody else']);
    type('Al', 'Tab');
    expect([at(), tip()!.textContent]).toEqual(['1:note', 'Too short']);
    // unchanged, so still wrong: Enter goes down as always
    grid.startEditing(0, 1);
    type('short', 'Enter');
    expect(at()).toBe('2:note');
    type('other', 'Tab');
    expect(at()).toBe('2:qty');
    grid.setFocusedCell(0, 'note');
    type('long enough', 'Enter');
    expect(at()).toBe('2:note');
    expect(tip()).toBeNull();
  });

  it('showErrors marks cells for a save of your own; a row error shows on its first cell', () => {
    grid = make({ editable: true });
    grid.showErrors([
      { rowId: 2, message: 'Changed by somebody else' },
      { rowId: 1, colId: 'note', message: 'Too short' },
    ]);
    vi.advanceTimersByTime(50);
    expect(grid.getFocusedCell()).toMatchObject({ rowId: '2', colId: 'name' });
    expect(tip()!.textContent).toBe('Changed by somebody else');
    expect(cell(0, 'note').getAttribute('aria-invalid')).toBe('true');
    // editing the cell settles it
    grid.setValue(1, 'note', 'longer');
    expect(cell(0, 'note').hasAttribute('aria-invalid')).toBe(false);
  });

  it('goes with the rows it was about', () => {
    grid = make({ editable: true });
    grid.showErrors([{ rowId: 1, colId: 'name', message: 'Too short' }]);
    vi.advanceTimersByTime(50);
    expect(tip()).not.toBeNull();
    // the focus is on the same place of the new rows, so it does not change
    grid.setRowData([{ id: 9, name: 'New', note: '', qty: 0 }]);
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
