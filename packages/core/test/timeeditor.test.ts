import { afterEach, describe, expect, it, vi } from 'vitest';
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
  document.querySelectorAll('.gn-time-popup').forEach((x) => x.remove());
});

const box = () => host.querySelector<HTMLInputElement>('.gn-editor-time-input')!;
const popup = () => document.querySelector<HTMLElement>('.gn-time-popup');
const parts = () => [...popup()!.querySelectorAll<HTMLInputElement>('.gn-time-part')];
const shown = () => parts().map((x) => x.value);
const period = () => popup()!.querySelector<HTMLButtonElement>('.gn-time-period');
const arrow = (i: number, up: boolean) =>
  popup()!.querySelectorAll<HTMLButtonElement>(`.gn-time-${up ? 'up' : 'down'}`)[i];
const button = (cls: string) => popup()!.querySelector<HTMLButtonElement>(`.${cls}`)!;
const key = (k: string, target: HTMLElement = document.activeElement as HTMLElement) =>
  target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
const typeKeys = (keys: string) => [...keys].forEach((k) => key(k));
const type = (text: string) => {
  box().value = text;
  box().dispatchEvent(new Event('input', { bubbles: true }));
};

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

  it('opens a popup on the grid root with a box and two arrows per part', () => {
    make();
    grid.startEditing(0, 0);
    expect(box().value).toBe('09:30:00');
    expect(document.activeElement).toBe(box());
    expect(popup()!.parentElement).toBe(grid.root);
    expect(box().getAttribute('aria-expanded')).toBe('true');
    expect(shown()).toEqual(['09', '30', '00']);
    expect(popup()!.querySelectorAll('.gn-time-up').length).toBe(3);
    expect(period()).toBeNull();
    const foot = [...popup()!.querySelectorAll('.gn-cal-foot button')].map((b) => b.className);
    expect(foot).toEqual(['gn-cal-today gn-cal-now', 'gn-cal-clear', 'gn-cal-cancel', 'gn-cal-ok']);
  });

  it('the arrows step a part, wrapping, and write the text box; OK saves HH:mm:ss', () => {
    make();
    grid.startEditing(0, 0);
    arrow(0, true).click();
    arrow(1, false).click();
    expect(box().value).toBe('10:29:00');
    arrow(2, false).click();
    expect(box().value).toBe('10:29:59');
    expect(document.activeElement).toBe(box());
    button('gn-cal-ok').click();
    expect(grid.isEditing).toBe(false);
    expect(grid.getValue(1, 'start')).toBe('10:29:59');
  });

  it('a typed time moves the boxes; Enter saves it', () => {
    make();
    grid.startEditing(0, 0);
    type('2:05 pm');
    expect(shown()).toEqual(['14', '05', '00']);
    key('Enter', box());
    expect(grid.getValue(1, 'start')).toBe('14:05:00');
  });

  it('Down goes into the boxes, where digits fill a part and move on; Enter saves', () => {
    make();
    grid.startEditing(0, 0);
    key('ArrowDown', box());
    expect(document.activeElement).toBe(parts()[0]);
    typeKeys('1407');
    expect(document.activeElement).toBe(parts()[2]);
    key('ArrowUp');
    expect(box().value).toBe('14:07:01');
    key('Enter');
    expect(grid.getValue(1, 'start')).toBe('14:07:01');
  });

  it('keeps the day of a Date and of ISO date-time text; AM / PM in 12 hours', () => {
    make();
    grid.startEditing(1, 0);
    type('07:45');
    key('Enter', box());
    expect(grid.getValue(2, 'start')).toEqual(new Date(2024, 2, 2, 7, 45, 0));
    grid.startEditing(0, 1);
    expect(period()!.textContent).toBe('AM');
    period()!.click();
    expect(box().value).toBe('9:30:00 PM');
    arrow(1, true).click();
    expect(box().value).toBe('9:45:00 PM');
    button('gn-cal-ok').click();
    expect(grid.getValue(1, 'stamp')).toBe('2024-01-15T21:45:00');
  });

  it('Now saves the current time, Clear empties, Cancel keeps the old value', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2024, 4, 9, 14, 7, 30));
    make();
    grid.startEditing(0, 0);
    button('gn-cal-now').click();
    expect(grid.getValue(1, 'start')).toBe('14:07:30');
    vi.useRealTimers();
    grid.startEditing(0, 0);
    arrow(0, true).click();
    button('gn-cal-cancel').click();
    expect(grid.isEditing).toBe(false);
    expect(grid.getValue(1, 'start')).toBe('14:07:30');
    grid.startEditing(0, 0);
    button('gn-cal-clear').click();
    expect(grid.getValue(1, 'start')).toBeNull();
  });

  it('keeps the old value for text that names no time', () => {
    make();
    grid.startEditing(0, 0);
    type('25:00');
    expect(box().getAttribute('aria-invalid')).toBe('true');
    key('Enter', box());
    expect(grid.getValue(1, 'start')).toBe('09:30');
  });

  it('closes the popup on the first Escape and cancels on the next', () => {
    make();
    grid.startEditing(0, 0);
    type('11:00');
    key('Escape', box());
    expect(popup()).toBeNull();
    expect(grid.isEditing).toBe(true);
    key('Escape', box());
    expect(grid.isEditing).toBe(false);
    expect(grid.getValue(1, 'start')).toBe('09:30');
  });

  it('Escape in the boxes closes the popup and goes back to the text box', () => {
    make();
    grid.startEditing(0, 0);
    key('ArrowDown', box());
    key('Escape');
    expect(popup()).toBeNull();
    expect(document.activeElement).toBe(box());
    expect(grid.isEditing).toBe(true);
  });

  it('refuses times outside min and max', () => {
    make({
      columns: [{ field: 'start', editor: 'time', timeInput: { min: '08:00', max: '12:00' } }],
    });
    grid.startEditing(0, 0);
    type('13:00');
    expect(box().getAttribute('aria-invalid')).toBe('true');
    key('Enter', box());
    expect(grid.getValue(1, 'start')).toBe('09:30');
  });

  it('a key that starts the edit goes in the text box', () => {
    const ed = timeEditor({ hour12: false })({
      value: '09:30',
      initialKey: '1',
      column: { header: 'Start', colId: 'start', def: {} },
      api: { getOptions: () => ({ locale: 'en-US' }) },
    } as never);
    document.body.appendChild(ed.el);
    ed.focus();
    const input = ed.el.querySelector('input')!;
    expect(input.value).toBe('1');
    input.value = '16:20';
    expect(ed.getValue()).toBe('16:20:00');
    ed.destroy?.();
    ed.el.remove();
  });
});
