import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type Grid, type GridOptions } from '../src';
import { parseTimeText, timeEditor } from '../src/editing/timeEditor';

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
      { id: 2, start: new Date(2024, 2, 2, 18, 0, 5), stamp: null },
      { id: 3, start: null, stamp: '23:45:00' },
    ],
    getRowId: (r) => r.id,
    editable: true,
    ...extra,
  });
}

afterEach(() => {
  grid?.destroy();
  host?.remove();
});

const parts = () => [...host.querySelectorAll<HTMLInputElement>('.gn-time-part')];
const shown = () => parts().map((x) => x.value);
const period = () => host.querySelector<HTMLButtonElement>('.gn-time-period');
const key = (k: string, target: HTMLElement = document.activeElement as HTMLElement) =>
  target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
const typeKeys = (keys: string) => [...keys].forEach((k) => key(k));

describe('parseTimeText', () => {
  it('reads 24-hour, bare, AM / PM times and seconds', () => {
    expect(parseTimeText('14:30')).toBe((14 * 60 + 30) * 60);
    expect(parseTimeText('14:30:15')).toBe((14 * 60 + 30) * 60 + 15);
    expect(parseTimeText('1430')).toBe((14 * 60 + 30) * 60);
    expect(parseTimeText('9')).toBe(9 * 3600);
    expect(parseTimeText('2:30 PM')).toBe((14 * 60 + 30) * 60);
    expect(parseTimeText('12am')).toBe(0);
  });

  it('refuses what names no time', () => {
    expect(parseTimeText('')).toBeNull();
    expect(parseTimeText('24:00')).toBeNull();
    expect(parseTimeText('9:75')).toBeNull();
    expect(parseTimeText('9:30:60')).toBeNull();
    expect(parseTimeText('13 PM')).toBeNull();
  });
});

describe('time editor', () => {
  it('shows the time with seconds in the cell, without the day of a Date', () => {
    make();
    const text = (r: number, c: number) =>
      host.querySelector<HTMLElement>(`[aria-rowindex="${r + 2}"] [aria-colindex="${c + 1}"]`)
        ?.textContent;
    expect(text(0, 0)).toBe('09:30:00');
    expect(text(1, 0)).toBe('18:00:05');
    expect(text(0, 1)).toBe('9:30:00 AM');
  });

  it('opens three boxes, hours first, with no list', () => {
    make();
    grid.startEditing(0, 0);
    expect(shown()).toEqual(['09', '30', '00']);
    expect(document.activeElement).toBe(parts()[0]);
    expect(period()).toBeNull();
    expect(host.querySelector('.gn-editor-time')!.getAttribute('role')).toBe('group');
    expect(document.querySelector('.gn-list')).toBeNull();
  });

  it('types digits box by box and saves HH:mm:ss text', () => {
    make();
    grid.startEditing(0, 0);
    typeKeys('14');
    expect(document.activeElement).toBe(parts()[1]);
    typeKeys('05');
    expect(document.activeElement).toBe(parts()[2]);
    typeKeys('7');
    key('Enter');
    expect(grid.getValue(1, 'start')).toBe('14:05:07');
  });

  it('moves on after a digit no second one can follow', () => {
    make();
    grid.startEditing(0, 0);
    key('7');
    expect(shown()[0]).toBe('07');
    expect(document.activeElement).toBe(parts()[1]);
    key('8');
    expect(shown()[1]).toBe('08');
    expect(document.activeElement).toBe(parts()[2]);
  });

  it('steps a box with Up / Down, wrapping, and moves with Left / Right', () => {
    make();
    grid.startEditing(0, 0);
    key('ArrowDown');
    expect(shown()[0]).toBe('08');
    key('ArrowRight');
    expect(document.activeElement).toBe(parts()[1]);
    key('ArrowUp');
    expect(shown()[1]).toBe('31');
    key('ArrowLeft');
    expect(document.activeElement).toBe(parts()[0]);
    for (let i = 0; i < 9; i++) key('ArrowDown');
    expect(shown()[0]).toBe('23');
    key('Enter');
    expect(grid.getValue(1, 'start')).toBe('23:31:00');
  });

  it('keeps the day of a Date and of ISO date-time text', () => {
    make();
    grid.startEditing(1, 0);
    typeKeys('0745');
    key('Enter');
    expect(grid.getValue(2, 'start')).toEqual(new Date(2024, 2, 2, 7, 45, 5));
    grid.startEditing(0, 1);
    typeKeys('10');
    key('p');
    key('Enter');
    expect(grid.getValue(1, 'stamp')).toBe('2024-01-15T22:30:00');
  });

  it('has an AM / PM box in 12-hour form, minutes step by `step`', () => {
    make();
    grid.startEditing(2, 1);
    expect(shown()).toEqual(['11', '45', '00']);
    expect(period()!.textContent).toBe('PM');
    key('ArrowRight');
    key('ArrowUp');
    expect(shown()[1]).toBe('00');
    period()!.click();
    expect(period()!.textContent).toBe('AM');
    key('Enter', parts()[0]);
    expect(grid.getValue(3, 'stamp')).toBe('11:00:00');
  });

  it('starts a new time with the digit that began the edit', () => {
    const ed = timeEditor({ hour12: false })({
      value: '09:30',
      initialKey: '1',
      column: { header: 'Start', colId: 'start', def: {} },
      api: { getOptions: () => ({ locale: 'en-US' }) },
    } as never);
    document.body.appendChild(ed.el);
    ed.focus();
    const boxes = [...ed.el.querySelectorAll('input')];
    expect(boxes.map((x) => x.value)).toEqual(['01', '', '']);
    key('6');
    expect(ed.getValue()).toBe('16:00:00');
    ed.el.remove();
  });

  it('fills every box from a pasted time', () => {
    make();
    grid.startEditing(2, 0);
    expect(shown()).toEqual(['', '', '']);
    const e = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent;
    Object.defineProperty(e, 'clipboardData', { value: { getData: () => '2:15:30 pm' } });
    parts()[0].dispatchEvent(e);
    expect(shown()).toEqual(['14', '15', '30']);
  });

  it('clears with Backspace and keeps the old value when the hours are missing', () => {
    make();
    grid.startEditing(0, 0);
    key('Backspace');
    expect(shown()[0]).toBe('');
    expect(parts()[0].getAttribute('aria-invalid')).toBe('true');
    key('Enter');
    expect(grid.getValue(1, 'start')).toBe('09:30');
    grid.startEditing(0, 0);
    parts().forEach((x) => key('Backspace', x));
    key('Enter', parts()[0]);
    expect(grid.getValue(1, 'start')).toBeNull();
  });

  it('cancels on Escape', () => {
    make();
    grid.startEditing(0, 0);
    typeKeys('11');
    key('Escape');
    expect(host.querySelector('.gn-editor-time')).toBeNull();
    expect(grid.getValue(1, 'start')).toBe('09:30');
  });

  it('refuses times outside min and max', () => {
    make({
      columns: [{ field: 'start', editor: 'time', timeInput: { min: '08:00', max: '12:00' } }],
    });
    grid.startEditing(0, 0);
    typeKeys('13');
    expect(parts()[0].getAttribute('aria-invalid')).toBe('true');
    key('Enter', parts()[0]);
    expect(grid.getValue(1, 'start')).toBe('09:30');
  });
});
