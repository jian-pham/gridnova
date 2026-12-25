import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createGrid, type Grid, type GridOptions } from '../src';

interface Row {
  id: number;
  qty: number;
}

let host: HTMLElement;
let grid: Grid<Row>;

function make(extra: Partial<GridOptions<Row>> = {}) {
  host = document.createElement('div');
  document.body.appendChild(host);
  grid = createGrid<Row>(host, {
    columns: [{ field: 'qty', type: 'number', rules: [{ type: 'max', value: 10 }] }],
    rowData: [
      { id: 1, qty: 1 },
      { id: 2, qty: 2 },
    ],
    getRowId: (r) => r.id,
    editable: true,
    ...extra,
  });
}

const shakes = () => host.querySelector('.gn-root')!.classList.contains('gn-shake');

/** Whether it shook since the last time; lets the shake end. */
function shook(): boolean {
  const did = shakes();
  vi.advanceTimersByTime(400);
  expect(shakes()).toBe(false);
  return did;
}

function type(text: string): boolean {
  grid.setFocusedCell(0, 'qty');
  grid.startEditing();
  host.querySelector<HTMLInputElement>('.gn-editor')!.value = text;
  return grid.stopEditing();
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  grid.destroy();
  host.remove();
  vi.useRealTimers();
});

describe('shakeOnRefusal', () => {
  it('shakes when the editor refuses a value, not when it takes one', () => {
    make();
    expect(type('5')).toBe(true);
    expect(shook()).toBe(false);
    expect(type('50')).toBe(false);
    expect(shook()).toBe(true);
  });

  it('shakes when full-row editing refuses the row', () => {
    make({ editType: 'row' });
    expect(type('50')).toBe(false);
    expect(shook()).toBe(true);
  });

  it('shakes when a paste is rejected, not when a write from code is', () => {
    make({ validationMode: 'blocking' });
    grid.setValue(1, 'qty', 50);
    expect(grid.getValue(1, 'qty')).toBe(1);
    expect(shook()).toBe(false);
    grid.setSelectedRange({ startRow: 0, startCol: 0, endRow: 0, endCol: 0 });
    grid.pasteText('50');
    expect(shook()).toBe(true);
  });

  it('shakes when a check takes the user to an error, not when it only counts them', () => {
    make();
    grid.setValue(1, 'qty', 50);
    grid.validate({ focus: false });
    expect(shook()).toBe(false);
    grid.validate();
    expect(shook()).toBe(true);
    grid.showErrors([{ rowId: 2, colId: 'qty', message: 'Taken' }], { focus: false });
    expect(shook()).toBe(false);
    grid.showErrors([{ rowId: 2, colId: 'qty', message: 'Taken' }]);
    expect(shook()).toBe(true);
  });

  it('shakes when a save is refused or fails, not when it works or the app cancels it', async () => {
    make();
    grid.setValue(1, 'qty', 50);
    await grid.save(async () => undefined, { focus: false });
    expect(shook()).toBe(true);
    grid.setValue(1, 'qty', 5);
    await grid.save(async () => {
      throw new Error('offline');
    });
    expect(shook()).toBe(true);
    const off = grid.on('beforeSave', (e) => e.cancel());
    expect((await grid.save(async () => undefined)).reason).toBe('cancelled');
    expect(shook()).toBe(false);
    off();
    expect((await grid.save(async () => undefined)).ok).toBe(true);
    expect(shook()).toBe(false);
  });

  it('shakes when a protected cell refuses a change', () => {
    make({ protection: true });
    grid.setFocusedCell(0, 'qty');
    host
      .querySelector('.gn-scroller')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'x', bubbles: true, cancelable: true }));
    expect(shook()).toBe(true);
  });

  it('is off with false, where shake() still shakes', () => {
    make({ shakeOnRefusal: false });
    expect(type('50')).toBe(false);
    expect(shook()).toBe(false);
    grid.shake();
    expect(shook()).toBe(true);
  });

  it('lets a shake end when more is refused meanwhile, and when an option changes', () => {
    make();
    grid.shake();
    vi.advanceTimersByTime(300);
    grid.shake();
    grid.setOptions({ density: 'compact' });
    expect(shakes()).toBe(true);
    vi.advanceTimersByTime(100);
    expect(shakes()).toBe(false);
  });
});
