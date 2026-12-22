import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGrid, type Grid, type GridOptions } from '../src';
import {
  dateEditor,
  dateRangeEditor,
  dateTimeEditor,
  parseDateText,
  parseDateTimeText,
} from '../src/editing/dateEditors';

interface Row {
  id: number;
  when: Date | string | null;
  at?: Date | string | null;
  span?: Array<Date | string> | null;
}

let host: HTMLElement;
let grid: Grid<Row>;

function make(extra: Partial<GridOptions<Row>> = {}, rows?: Row[]) {
  host = document.createElement('div');
  document.body.appendChild(host);
  grid = createGrid<Row>(host, {
    locale: 'en-US',
    columns: [
      { field: 'when', header: 'When', editor: dateEditor() },
      { field: 'at', header: 'At', editor: dateTimeEditor({ hour12: false }) },
      { field: 'span', header: 'Span', editor: dateRangeEditor() },
    ],
    rowData: rows ?? [
      { id: 1, when: new Date(2024, 0, 15), at: '2024-01-15T09:30', span: null },
      {
        id: 2,
        when: '2024-03-02',
        at: new Date(2024, 2, 2, 18, 0),
        span: ['2024-02-01', '2024-02-05'],
      },
      { id: 3, when: null, at: null, span: null },
    ],
    getRowId: (r) => r.id,
    editable: true,
    ...extra,
  });
}

afterEach(() => {
  grid?.destroy();
  host?.remove();
  document.querySelectorAll('.gn-calendar').forEach((c) => c.remove());
});

const box = () => host.querySelector<HTMLInputElement>('.gn-editor-date-input')!;
const cal = () => document.querySelector<HTMLElement>('.gn-calendar');
const day = (date: string) => cal()!.querySelector<HTMLElement>(`[data-date="${date}"]`)!;
const key = (k: string, init: KeyboardEventInit = {}) =>
  box().dispatchEvent(
    new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init }),
  );
const type = (text: string) => {
  box().value = text;
  box().dispatchEvent(new Event('input', { bubbles: true }));
};

describe('dateEditor', () => {
  it('shows the locale’s short date and opens the calendar on the grid root', () => {
    make();
    grid.startEditing(0, 0);
    expect(box().value).toBe('01/15/2024');
    expect(document.activeElement).toBe(box());
    expect(cal()!.parentElement).toBe(grid.root);
    expect(box().getAttribute('aria-expanded')).toBe('true');
    expect(box().getAttribute('aria-activedescendant')).toBe(day('2024-01-15').id);
    grid.destroy();
    host.remove();
    make({ locale: 'vi-VN' });
    grid.startEditing(0, 0);
    expect(box().value).toBe('15/01/2024');
  });

  it('a picked day saves and keeps the data’s type: Date stays Date, text stays text', () => {
    make();
    grid.startEditing(0, 0);
    day('2024-01-20').click();
    expect(grid.isEditing).toBe(false);
    expect(grid.getValue(1, 'when')).toEqual(new Date(2024, 0, 20));
    expect(cal()).toBeNull();
    grid.startEditing(1, 0);
    day('2024-03-09').click();
    expect(grid.getValue(2, 'when')).toBe('2024-03-09');
  });

  it('the keyboard moves in the calendar, the box follows, Enter saves and goes down', () => {
    make();
    grid.startEditing(0, 0);
    key('ArrowDown');
    key('ArrowRight');
    expect(box().value).toBe('01/23/2024');
    key('Enter');
    expect(grid.isEditing).toBe(false);
    expect(grid.getValue(1, 'when')).toEqual(new Date(2024, 0, 23));
    expect(grid.getFocusedCell()).toMatchObject({ rowIndex: 1 });
  });

  it('reads typed dates in the locale’s order or ISO', () => {
    expect(parseDateText('2/3/2024', 'en-US')).toEqual(new Date(2024, 1, 3));
    expect(parseDateText('2/3/2024', 'vi-VN')).toEqual(new Date(2024, 2, 2));
    expect(parseDateText('2.3.24', 'vi-VN')).toEqual(new Date(2024, 2, 2));
    expect(parseDateText('2024-03-02', 'en-US')).toEqual(new Date(2024, 2, 2));
    expect(parseDateText('31/02/2024', 'vi-VN')).toBeNull();
    expect(parseDateText('soon', 'en-US')).toBeNull();
    expect(parseDateTimeText('3/2/2024 2:15 PM', 'en-US')).toEqual(new Date(2024, 2, 2, 14, 15));
    expect(parseDateTimeText('2/3/2024 14:15', 'vi-VN')).toEqual(new Date(2024, 2, 2, 14, 15));
    expect(parseDateTimeText('2024-03-02T08:05', 'en-US')).toEqual(new Date(2024, 2, 2, 8, 5));
  });

  it('typed text: the calendar follows, Enter saves it; text that is no date keeps the old value', () => {
    make({ locale: 'vi-VN' });
    grid.startEditing(1, 0);
    type('2/3/2024');
    expect(day('2024-03-02').getAttribute('aria-selected')).toBe('true');
    key('Enter');
    expect(grid.getValue(2, 'when')).toBe('2024-03-02');
    grid.startEditing(0, 0);
    type('not a date');
    expect(host.querySelector('.gn-date-invalid')).not.toBeNull();
    key('Enter');
    expect(grid.getValue(1, 'when')).toEqual(new Date(2024, 0, 15));
    grid.startEditing(0, 0);
    type('');
    key('Enter');
    expect(grid.getValue(1, 'when')).toBeNull();
  });

  it('after typing, Left / Right move the caret, not the day', () => {
    make();
    grid.startEditing(0, 0);
    type('01/16/2024');
    key('ArrowLeft');
    expect(box().value).toBe('01/16/2024');
    key('ArrowDown');
    expect(box().value).toBe('01/23/2024');
  });

  it('Escape closes the calendar, the next one cancels', () => {
    make();
    grid.startEditing(0, 0);
    key('ArrowRight');
    key('Escape');
    expect(cal()).toBeNull();
    expect(grid.isEditing).toBe(true);
    key('Escape');
    expect(grid.isEditing).toBe(false);
    expect(grid.getValue(1, 'when')).toEqual(new Date(2024, 0, 15));
  });

  it('min / max: days outside are disabled and typed ones keep the old value', () => {
    make({
      columns: [
        {
          field: 'when',
          editor: dateEditor({ min: '2024-01-10', max: new Date(2024, 0, 20) }),
        },
      ],
    });
    grid.startEditing(0, 0);
    expect(day('2024-01-21').getAttribute('aria-disabled')).toBe('true');
    day('2024-01-21').click();
    expect(grid.isEditing).toBe(true);
    type('01/25/2024');
    key('Enter');
    expect(grid.getValue(1, 'when')).toEqual(new Date(2024, 0, 15));
  });

  it('an empty cell gets text, or a Date with valueType: date', () => {
    make();
    grid.startEditing(2, 0);
    day(cal()!.querySelector<HTMLElement>('.gn-cal-active')!.dataset.date!).click();
    expect(typeof grid.getValue(3, 'when')).toBe('string');
    grid.destroy();
    host.remove();
    make({ columns: [{ field: 'when', editor: dateEditor({ valueType: 'date' }) }] });
    grid.startEditing(2, 0);
    key('Enter'); // nothing typed: still empty
    expect(grid.getValue(3, 'when')).toBeNull();
    grid.startEditing(2, 0);
    type('2024-05-01');
    key('Enter');
    expect(grid.getValue(3, 'when')).toEqual(new Date(2024, 4, 1));
  });

  it('mirrors Left / Right in RTL', () => {
    make({ rtl: true });
    grid.startEditing(0, 0);
    key('ArrowRight');
    expect(box().value).toBe('01/14/2024');
  });

  it('a press outside saves, as other editors do', async () => {
    make();
    grid.startEditing(0, 0);
    key('ArrowRight');
    box().blur();
    await new Promise((r) => setTimeout(r, 0));
    expect(grid.isEditing).toBe(false);
    expect(grid.getValue(1, 'when')).toEqual(new Date(2024, 0, 16));
  });
});

describe('dateTimeEditor', () => {
  it('the calendar is a draft: a day and a time go in on Enter, not before', () => {
    make();
    grid.startEditing(0, 1);
    expect(box().value).toBe('01/15/2024 09:30');
    day('2024-01-18').click();
    expect(grid.isEditing).toBe(true);
    expect(cal()).not.toBeNull();
    // the cell's text box is untouched until OK or Enter
    expect(box().value).toBe('01/15/2024 09:30');
    const hours = cal()!.querySelector<HTMLInputElement>('.gn-cal-hours')!;
    hours.value = '16';
    hours.dispatchEvent(new Event('change'));
    expect(box().value).toBe('01/15/2024 09:30');
    key('Enter');
    expect(grid.getValue(1, 'at')).toBe('2024-01-18T16:30');
  });

  it('arrows in the text box move the draft day; Enter saves it', () => {
    make();
    grid.startEditing(0, 1);
    key('ArrowRight');
    key('ArrowDown');
    expect(box().value).toBe('01/15/2024 09:30');
    key('Enter');
    expect(grid.getValue(1, 'at')).toBe('2024-01-23T09:30');
  });

  it('a draft left by Escape or a press outside does not reach the cell', () => {
    make();
    grid.startEditing(0, 1);
    day('2024-01-18').click();
    cal()!.querySelector<HTMLButtonElement>('.gn-time-up')!.click();
    key('Escape'); // closes the calendar, drops the draft
    expect(cal()).toBeNull();
    expect(grid.isEditing).toBe(true);
    key('Enter');
    expect(grid.getValue(1, 'at')).toBe('2024-01-15T09:30');
    grid.startEditing(0, 1);
    day('2024-01-20').click();
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(cal()).toBeNull();
    key('Enter');
    expect(grid.getValue(1, 'at')).toBe('2024-01-15T09:30');
  });

  it('typed text wins over the draft', () => {
    make();
    grid.startEditing(0, 1);
    day('2024-01-18').click();
    type('01/25/2024 07:05');
    key('Enter');
    expect(grid.getValue(1, 'at')).toBe('2024-01-25T07:05');
  });

  it('Now and Clear, then Cancel and OK; OK saves the day and a time still being typed', () => {
    make();
    grid.startEditing(0, 1);
    const foot = [...cal()!.querySelectorAll('.gn-cal-foot button')].map((b) => b.className);
    expect(foot).toEqual(['gn-cal-today gn-cal-now', 'gn-cal-clear', 'gn-cal-cancel', 'gn-cal-ok']);
    day('2024-01-20').click();
    cal()!.querySelector<HTMLInputElement>('.gn-cal-minutes')!.value = '05';
    cal()!.querySelector<HTMLButtonElement>('.gn-cal-ok')!.click();
    expect(grid.isEditing).toBe(false);
    expect(grid.getValue(1, 'at')).toBe('2024-01-20T09:05');
  });

  it('Cancel keeps the old value', () => {
    make();
    grid.startEditing(0, 1);
    day('2024-01-20').click();
    cal()!.querySelector<HTMLButtonElement>('.gn-cal-cancel')!.click();
    expect(grid.isEditing).toBe(false);
    expect(grid.getValue(1, 'at')).toBe('2024-01-15T09:30');
  });

  it('Now saves today at the current time', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2024, 4, 9, 14, 7));
    make();
    grid.startEditing(0, 1);
    cal()!.querySelector<HTMLButtonElement>('.gn-cal-now')!.click();
    expect(grid.isEditing).toBe(false);
    expect(grid.getValue(1, 'at')).toBe('2024-05-09T14:07');
    vi.useRealTimers();
  });

  it('has no OK on a date or a range, which a pick saves', () => {
    make();
    grid.startEditing(0, 0);
    expect(cal()!.querySelector('.gn-cal-ok')).toBeNull();
  });

  it('keeps a Date a Date; the time boxes keep the editor open; Enter there saves', async () => {
    make();
    grid.startEditing(1, 1);
    expect(box().value).toBe('03/02/2024 18:00');
    const minutes = cal()!.querySelector<HTMLInputElement>('.gn-cal-minutes')!;
    minutes.focus();
    await new Promise((r) => setTimeout(r, 0));
    expect(grid.isEditing).toBe(true);
    minutes.value = '45';
    minutes.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(grid.isEditing).toBe(false);
    expect(grid.getValue(2, 'at')).toEqual(new Date(2024, 2, 2, 18, 45));
  });

  it('reads typed time in 12 hours with AM / PM', () => {
    make({
      columns: [{ field: 'at', editor: dateTimeEditor({ hour12: true }) }],
    });
    grid.startEditing(0, 0);
    expect(box().value).toBe('01/15/2024 9:30 AM');
    type('01/15/2024 9:30 PM');
    key('Enter');
    expect(grid.getValue(1, 'at')).toBe('2024-01-15T21:30');
  });
});

describe('dateRangeEditor', () => {
  it('two picks in either order save the range in the data’s type', () => {
    make();
    grid.startEditing(1, 2);
    expect(box().value).toBe('02/01/2024 – 02/05/2024');
    day('2024-02-20').click();
    expect(grid.isEditing).toBe(true);
    expect(box().value).toBe('02/20/2024 –');
    day('2024-02-10').click();
    expect(grid.isEditing).toBe(false);
    expect(grid.getValue(2, 'span')).toEqual(['2024-02-10', '2024-02-20']);
  });

  it('Today picks today as a click does: it starts the range, or ends it', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2024, 1, 15, 10, 0));
    make();
    grid.startEditing(1, 2);
    day('2024-02-10').click();
    cal()!.querySelector<HTMLButtonElement>('.gn-cal-foot .gn-cal-today')!.click();
    expect(grid.isEditing).toBe(false);
    expect(grid.getValue(2, 'span')).toEqual(['2024-02-10', '2024-02-15']);

    grid.startEditing(1, 2);
    cal()!.querySelector<HTMLButtonElement>('.gn-cal-foot .gn-cal-today')!.click();
    expect(grid.isEditing).toBe(true);
    expect(box().value).toBe('02/15/2024 –');
    vi.useRealTimers();
  });

  it('keyboard: Enter picks each end; typed ranges; Clear empties it', () => {
    make({
      columns: [{ field: 'span', editor: dateRangeEditor({ valueType: 'date' }) }],
    });
    grid.startEditing(0, 0);
    key('Enter'); // the active day: today
    key('ArrowRight');
    key('ArrowRight');
    key('Enter');
    const v = grid.getValue(1, 'span') as Date[];
    expect(v[0]).toBeInstanceOf(Date);
    expect((v[1].getTime() - v[0].getTime()) / 86400000).toBeCloseTo(2, 0);

    grid.startEditing(1, 0);
    type('2/9/2024 - 2/3/2024');
    key('Enter');
    expect(grid.getValue(2, 'span')).toEqual(['2024-02-03', '2024-02-09']);

    grid.startEditing(1, 0);
    cal()!.querySelector<HTMLElement>('.gn-cal-clear')!.click();
    expect(grid.getValue(2, 'span')).toBeNull();
  });
});
