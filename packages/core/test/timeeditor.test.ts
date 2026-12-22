import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type Grid, type GridOptions } from '../src';
import { parseTimeText } from '../src/editing/timeEditor';

interface Row {
  id: number;
  start: string | Date | null;
  stamp?: string | null;
}

let host: HTMLElement;
let grid: Grid<Row>;

function make(extra: Partial<GridOptions<Row>> = {}) {
  host = document.createElement('div');
  document.body.appendChild(host);
  grid = createGrid<Row>(host, {
    locale: 'en-US',
    columns: [
      { field: 'start', header: 'Start', editor: 'time', timeInput: { hour12: false } },
      { field: 'stamp', header: 'Stamp', editor: 'time', timeInput: { hour12: true, step: 15 } },
    ],
    rowData: [
      { id: 1, start: '09:30', stamp: '2024-01-15T09:30:00' },
      { id: 2, start: new Date(2024, 2, 2, 18, 0), stamp: null },
      { id: 3, start: null, stamp: null },
    ],
    getRowId: (r) => r.id,
    editable: true,
    ...extra,
  });
}

afterEach(() => {
  grid?.destroy();
  host?.remove();
  document.querySelectorAll('.gn-time-list').forEach((c) => c.remove());
});

const box = () => host.querySelector<HTMLInputElement>('.gn-editor-time-input')!;
const list = () => document.querySelector<HTMLElement>('.gn-time-list');
const key = (k: string) =>
  box().dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
const type = (text: string) => {
  box().value = text;
  box().dispatchEvent(new Event('input', { bubbles: true }));
};

describe('parseTimeText', () => {
  it('reads 24-hour, bare and AM / PM times', () => {
    expect(parseTimeText('14:30')).toBe(14 * 60 + 30);
    expect(parseTimeText('1430')).toBe(14 * 60 + 30);
    expect(parseTimeText('930')).toBe(9 * 60 + 30);
    expect(parseTimeText('9')).toBe(9 * 60);
    expect(parseTimeText('2:30 PM')).toBe(14 * 60 + 30);
    expect(parseTimeText('12am')).toBe(0);
    expect(parseTimeText('12:15 p.m.')).toBe(12 * 60 + 15);
    expect(parseTimeText('09:30:45')).toBe(9 * 60 + 30);
  });

  it('refuses what names no time', () => {
    expect(parseTimeText('')).toBeNull();
    expect(parseTimeText('24:00')).toBeNull();
    expect(parseTimeText('9:75')).toBeNull();
    expect(parseTimeText('13 PM')).toBeNull();
    expect(parseTimeText('soon')).toBeNull();
  });
});

describe('time editor', () => {
  it('shows the time in the cell, without the day of a Date', () => {
    make();
    const text = (r: number, c: number) =>
      host.querySelector<HTMLElement>(`[aria-rowindex="${r + 2}"] [aria-colindex="${c + 1}"]`)
        ?.textContent;
    expect(text(0, 0)).toBe('09:30');
    expect(text(1, 0)).toBe('18:00');
    expect(text(0, 1)).toBe('9:30 AM');
  });

  it('opens a list of times on the grid root, the current one marked', () => {
    make();
    grid.startEditing(0, 0);
    expect(box().value).toBe('09:30');
    expect(list()!.parentElement).toBe(grid.root);
    const options = list()!.querySelectorAll('.gn-time-option');
    expect(options.length).toBe(48);
    expect(list()!.querySelector('.gn-active')!.textContent).toBe('09:30');
    expect(list()!.querySelector('.gn-current')!.textContent).toBe('09:30');
  });

  it('saves a typed time as HH:mm text', () => {
    make();
    grid.startEditing(0, 0);
    type('2:05 pm');
    expect(list()!.querySelector('.gn-active')!.textContent).toBe('14:30');
    key('Enter');
    expect(grid.getValue(1, 'start')).toBe('14:05');
  });

  it('keeps the day of a Date and of ISO date-time text', () => {
    make();
    grid.startEditing(1, 0);
    type('07:45');
    key('Enter');
    expect(grid.getValue(2, 'start')).toEqual(new Date(2024, 2, 2, 7, 45));
    grid.startEditing(0, 1);
    type('10:00 PM');
    key('Enter');
    expect(grid.getValue(1, 'stamp')).toBe('2024-01-15T22:00:00');
  });

  it('moves in the list with the arrows and picks with a click', () => {
    make();
    grid.startEditing(0, 0);
    key('ArrowDown');
    expect(box().value).toBe('10:00');
    key('PageUp');
    expect(box().value).toBe('09:00');
    key('Enter');
    expect(grid.getValue(1, 'start')).toBe('09:00');
    grid.startEditing(2, 0);
    list()!.querySelectorAll<HTMLElement>('.gn-time-option')[3].click();
    expect(grid.getValue(3, 'start')).toBe('01:30');
  });

  it('keeps the old value for text that names no time, and clears on empty', () => {
    make();
    grid.startEditing(0, 0);
    type('25:00');
    expect(box().getAttribute('aria-invalid')).toBe('true');
    key('Enter');
    expect(grid.getValue(1, 'start')).toBe('09:30');
    grid.startEditing(0, 0);
    type('');
    key('Enter');
    expect(grid.getValue(1, 'start')).toBeNull();
  });

  it('closes the list on the first Escape and cancels on the next', () => {
    make();
    grid.startEditing(0, 0);
    type('11:00');
    key('Escape');
    expect(list()).toBeNull();
    expect(box()).not.toBeNull();
    key('Escape');
    expect(host.querySelector('.gn-editor-time')).toBeNull();
    expect(grid.getValue(1, 'start')).toBe('09:30');
  });

  it('lists only times between min and max', () => {
    make({
      columns: [
        { field: 'start', editor: 'time', timeInput: { min: '08:00', max: '12:00', step: 60 } },
      ],
    });
    grid.startEditing(0, 0);
    const labels = [...list()!.querySelectorAll('.gn-time-option')].map((o) => o.textContent);
    expect(labels.length).toBe(5);
    type('13:00');
    expect(box().getAttribute('aria-invalid')).toBe('true');
  });
});
