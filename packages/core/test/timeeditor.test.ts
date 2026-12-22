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
const lists = () => [...popup()!.querySelectorAll<HTMLElement>('.gn-time-list')];
const shown = () => lists().map((l) => l.querySelector('.gn-time-picked')?.textContent ?? '');
const period = () => popup()!.querySelector<HTMLElement>('.gn-time-wcol.gn-time-period');
const item = (col: number, value: number) =>
  lists()[col].querySelector<HTMLElement>(`.gn-time-item[data-value="${value}"]`)!;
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

  it('opens a popup on the grid root with a list column and two arrows per part', () => {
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

  it('the arrows step a column, wrapping, as a draft; OK saves HH:mm:ss', () => {
    make();
    grid.startEditing(0, 0);
    arrow(0, false).click();
    arrow(1, true).click();
    expect(shown()).toEqual(['10', '29', '00']);
    arrow(2, true).click();
    expect(shown()).toEqual(['10', '29', '59']);
    // the cell's text box is untouched until OK or Enter
    expect(box().value).toBe('09:30:00');
    expect(document.activeElement).toBe(box());
    button('gn-cal-ok').click();
    expect(grid.isEditing).toBe(false);
    expect(grid.getValue(1, 'start')).toBe('10:29:59');
  });

  it('a typed time moves the columns; Enter saves it', () => {
    make();
    grid.startEditing(0, 0);
    type('2:05 pm');
    expect(shown()).toEqual(['14', '05', '00']);
    key('Enter', box());
    expect(grid.getValue(1, 'start')).toBe('14:05:00');
  });

  it('a click on a value picks it, as a draft', () => {
    make();
    grid.startEditing(0, 0);
    item(0, 17).click();
    item(1, 5).click();
    expect(shown()).toEqual(['17', '05', '00']);
    expect(lists()[0].getAttribute('aria-activedescendant')).toBe(item(0, 17).id);
    expect(item(0, 17).getAttribute('aria-selected')).toBe('true');
    expect(item(0, 9).getAttribute('aria-selected')).toBe('false');
    expect(box().value).toBe('09:30:00');
    button('gn-cal-ok').click();
    expect(grid.getValue(1, 'start')).toBe('17:05:00');
  });

  it('Down goes into the columns, where digits pick a value and move on; Enter saves', () => {
    make();
    grid.startEditing(0, 0);
    key('ArrowDown', box());
    expect(document.activeElement).toBe(lists()[0]);
    typeKeys('1407');
    expect(document.activeElement).toBe(lists()[2]);
    key('ArrowDown');
    expect(shown()).toEqual(['14', '07', '01']);
    expect(box().value).toBe('09:30:00');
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
    expect(shown()[3]).toBe('AM');
    item(3, 1).click();
    // the minutes step by 15
    arrow(1, false).click();
    expect(shown()).toEqual(['09', '45', '00', 'PM']);
    expect(box().value).toBe('9:30:00 AM');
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

  it('Enter in the text box saves the draft; typed text wins over it', () => {
    make();
    grid.startEditing(0, 0);
    arrow(0, false).click();
    key('Enter', box());
    expect(grid.getValue(1, 'start')).toBe('10:30:00');
    grid.startEditing(0, 0);
    arrow(0, true).click();
    type('07:15');
    key('Enter', box());
    expect(grid.getValue(1, 'start')).toBe('07:15:00');
  });

  it('a draft left by Escape or a press outside does not reach the cell', () => {
    make();
    grid.startEditing(0, 0);
    key('ArrowDown', box());
    key('ArrowDown'); // 10 in the hours column
    key('Escape'); // closes the popup, back in the text box
    expect(popup()).toBeNull();
    key('Enter', box());
    expect(grid.getValue(1, 'start')).toBe('09:30');
    grid.startEditing(0, 0);
    arrow(0, true).click();
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(popup()).toBeNull();
    // opened again: the columns show the text box, not the dropped draft
    box().dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(shown()).toEqual(['09', '30', '00']);
    key('Enter', box());
    expect(grid.getValue(1, 'start')).toBe('09:30');
  });

  it('OK on columns that name no hour keeps the popup open, marked', () => {
    make();
    grid.startEditing(2, 0); // an empty cell: nothing picked
    expect(shown()).toEqual(['', '', '']);
    item(1, 15).click(); // minutes, but no hour
    button('gn-cal-ok').click();
    expect(popup()!.classList.contains('gn-time-invalid')).toBe(true);
    expect(grid.isEditing).toBe(true);
    key('Enter', box());
    expect(grid.isEditing).toBe(true);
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

  it('Escape in the columns closes the popup and goes back to the text box', () => {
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
