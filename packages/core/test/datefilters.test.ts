import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGrid, type DateFactory, type Grid, type GridOptions } from '../src';
import { choose } from './helpers/select';

interface Row {
  id: number;
  day: string;
  at?: Date;
}

let host: HTMLElement;
let grid: Grid<Row>;

function make(options: Partial<GridOptions<Row>> = {}): Grid<Row> {
  host = document.createElement('div');
  document.body.appendChild(host);
  grid = createGrid<Row>(host, {
    columns: [
      { field: 'day', header: 'Day', type: 'date' },
      { field: 'at', header: 'At', type: 'date' },
    ],
    rowData: [
      { id: 1, day: '2024-01-05', at: new Date(2024, 0, 5) },
      { id: 2, day: '2024-01-12', at: new Date(2024, 0, 12) },
      { id: 3, day: '2024-02-01', at: new Date(2024, 1, 1) },
    ],
    getRowId: (r) => r.id,
    filterRow: true,
    ...options,
  });
  return grid;
}

afterEach(() => {
  vi.useRealTimers();
  grid?.destroy();
  host?.remove();
});

const ids = () => grid.getDisplayedRows().map((r) => r.id);
const calendar = () => host.querySelector<HTMLElement>('.gn-calendar');
const day = (date: string) => calendar()!.querySelector<HTMLElement>(`[data-date="${date}"]`)!;

describe('the filter row of a date column', () => {
  it('keeps typed filters and writes a picked range of days', () => {
    vi.useFakeTimers();
    make();
    const field = host.querySelector<HTMLElement>('.gn-filter-cell .gn-date-field')!;
    expect(field.classList.contains('gn-filter-input')).toBe(true);
    const box = field.querySelector<HTMLInputElement>('input')!;

    box.value = '>2024-01-10';
    box.dispatchEvent(new Event('input', { bubbles: true }));
    vi.advanceTimersByTime(250);
    expect(ids()).toEqual([2, 3]);

    // the calendar opens on the days the text names
    box.value = '2024-01-01..2024-01-03';
    box.dispatchEvent(new Event('input', { bubbles: true }));
    field.querySelector<HTMLButtonElement>('.gn-date-field-btn')!.click();
    expect(calendar()!.querySelector('[aria-selected="true"]')!.getAttribute('data-date')).toBe(
      '2024-01-01',
    );
    day('2024-01-04').click();
    day('2024-01-12').click();
    expect(box.value).toBe('2024-01-04..2024-01-12');
    vi.advanceTimersByTime(250);
    expect(ids()).toEqual([1, 2]);
  });

  it("filters by the picked days with the app's own date control", () => {
    let tell: ((v: [Date, Date] | null) => void) | undefined;
    const mine: DateFactory = (p) => {
      tell = p.onChange as typeof tell;
      return { el: document.createElement('span'), value: p.value, focus() {} };
    };
    make({ components: { date: mine } });
    expect(host.querySelector('.gn-filter-cell span')).not.toBeNull();
    expect(host.querySelector('.gn-filter-cell .gn-date-field')).toBeNull();
    tell!([new Date(2024, 0, 10), new Date(2024, 0, 31)]);
    expect(ids()).toEqual([2]);
    tell!(null);
    expect(ids()).toEqual([1, 2, 3]);
  });

  it("is the browser's text box with nativeControls", () => {
    make({ nativeControls: true });
    const box = host.querySelector<HTMLInputElement>('.gn-filter-cell input.gn-filter-input')!;
    expect(box.type).toBe('text');
    expect(host.querySelector('.gn-filter-cell .gn-date-field')).toBeNull();
  });
});

describe('date conditions of the filter menu and builder', () => {
  it('use the grid date box and store the day as ISO text', () => {
    make({ filterRow: false });
    host.querySelector<HTMLElement>('.gn-header-leaf[data-col-id="day"] .gn-filter-btn')!.click();
    const popup = host.querySelector<HTMLElement>('.gn-filter-menu')!;
    const op = popup.querySelector<HTMLElement>('.gn-fm-op')!;
    choose(op, 'gt');
    const field = popup.querySelector<HTMLElement>('.gn-fm-value.gn-date-field')!;
    expect(field.hidden).toBe(false);
    const box = field.querySelector('input')!;
    box.value = '01/10/2024';
    box.dispatchEvent(new Event('input', { bubbles: true }));
    popup.querySelector<HTMLElement>('.gn-fm-apply')!.click();
    expect(grid.getFilterModel().day).toEqual({ op: 'gt', value: '2024-01-10' });
    expect(ids()).toEqual([2, 3]);
  });

  it('opens the calendar from the condition box and keeps the popup open on a pick', () => {
    make({ filterRow: false });
    host.querySelector<HTMLElement>('.gn-header-leaf[data-col-id="day"] .gn-filter-btn')!.click();
    const popup = host.querySelector<HTMLElement>('.gn-filter-menu')!;
    choose(popup.querySelector<HTMLElement>('.gn-fm-op')!, 'equals');
    const field = popup.querySelector<HTMLElement>('.gn-fm-value.gn-date-field')!;
    field.querySelector('input')!.value = '01/01/2024';
    field.querySelector<HTMLButtonElement>('.gn-date-field-btn')!.click();
    expect(calendar()).not.toBeNull();
    day('2024-01-12').click();
    expect(host.querySelector('.gn-filter-menu')).not.toBeNull();
    popup.querySelector<HTMLElement>('.gn-fm-apply')!.click();
    expect(grid.getFilterModel().day).toEqual({ op: 'equals', value: '2024-01-12' });
    expect(ids()).toEqual([2]);
  });

  it('builder: swaps the value box with the column kind', () => {
    make({
      filterRow: false,
      columns: [
        { field: 'id', header: 'Id', type: 'number' },
        { field: 'day', header: 'Day', type: 'date' },
      ],
    });
    grid.openFilterBuilder();
    const dialog = host.querySelector<HTMLElement>('.gn-filter-builder')!;
    dialog.querySelector<HTMLElement>('.gn-fb-add-condition')!.click();
    const line = () => dialog.querySelector<HTMLElement>('.gn-fb-cond')!;
    expect(line().querySelector('.gn-fb-value.gn-number-box')).not.toBeNull();
    choose(line().querySelector<HTMLElement>('.gn-fb-col')!, 'day');
    expect(line().querySelector('.gn-fb-value.gn-date-field')).not.toBeNull();
    expect(line().querySelector('input.gn-fb-value')).toBeNull();
  });
});

describe('the row form', () => {
  it('edits dates with the grid date box and keeps their type', async () => {
    make({ editable: true, filterRow: false });
    const done = grid.openRowForm(1);
    const dialog = host.querySelector<HTMLElement>('dialog.gn-row-form')!;
    const fields = dialog.querySelectorAll<HTMLElement>('.gn-date-field.gn-input');
    expect(fields).toHaveLength(2);
    const [dayBox, atBox] = [...fields].map((f) => f.querySelector('input')!);
    expect(dayBox.value).toBe('01/05/2024');
    dayBox.value = '01/20/2024';
    dayBox.dispatchEvent(new Event('input', { bubbles: true }));
    atBox.value = '01/21/2024';
    atBox.dispatchEvent(new Event('input', { bubbles: true }));
    dialog.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await done;
    const row = grid.getRowData().find((r) => r.id === 1)!;
    expect(row.day).toBe('2024-01-20');
    expect(row.at).toEqual(new Date(2024, 0, 21));
  });
});
