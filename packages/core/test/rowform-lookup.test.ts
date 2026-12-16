import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGrid, type ColumnDef, type Grid } from '../src';

interface Row {
  id: number;
  name: string;
  customer?: number | null;
}

const CUSTOMERS = [
  { value: 7, label: 'Acme' },
  { value: 8, label: 'Acorn Shipping' },
  { value: 9, label: 'Bolt Logistics' },
];

let host: HTMLElement;
let grid: Grid<Row>;

function make(lookup: Partial<NonNullable<ColumnDef<Row>['lookup']>> = {}) {
  const calls: Array<{ text: string; signal: AbortSignal; row: Row }> = [];
  const search = vi.fn((text: string, row: Row, { signal }: { signal: AbortSignal }) => {
    calls.push({ text, signal, row });
    return Promise.resolve(
      CUSTOMERS.filter((c) => c.label.toLowerCase().includes(text.toLowerCase())),
    );
  });
  host = document.createElement('div');
  document.body.appendChild(host);
  grid = createGrid<Row>(host, {
    columns: [
      { field: 'name', header: 'Name' },
      {
        field: 'customer',
        header: 'Customer',
        lookup: { search, label: (v) => (v === 7 ? 'Acme' : undefined), ...lookup },
      },
    ],
    rowData: [
      { id: 1, name: 'A', customer: 7 },
      { id: 2, name: 'B', customer: null },
    ],
    getRowId: (r) => r.id,
    editable: true,
  });
  return { calls, search };
}

afterEach(() => {
  vi.useRealTimers();
  grid?.destroy();
  host?.remove();
});

const field = () => host.querySelector<HTMLInputElement>('dialog [name="customer"]')!;
const items = () => [...host.querySelectorAll('.gn-lookup-option')].map((o) => o.textContent);
const type = (input: HTMLInputElement, text: string) => {
  input.value = text;
  input.dispatchEvent(new Event('input', { bubbles: true }));
};
const key = (input: HTMLElement, k: string) => {
  const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true });
  input.dispatchEvent(e);
  return e;
};
const submit = () =>
  host.querySelector('dialog form')!.dispatchEvent(new Event('submit', { cancelable: true }));

describe('row form with a lookup column', () => {
  it('shows the label and keeps the value when nothing is typed', async () => {
    make();
    const done = grid.openRowForm(1);
    expect(field().value).toBe('Acme');
    expect(field().getAttribute('role')).toBe('combobox');
    submit();
    expect(await done).toMatchObject({ customer: 7 });
  });

  it('searches once typing pauses, newest only, and picks with the keyboard', async () => {
    vi.useFakeTimers();
    const s = make();
    const done = grid.openRowForm(2);
    type(field(), 'a');
    type(field(), 'ac');
    vi.advanceTimersByTime(100);
    type(field(), 'aco');
    expect(s.search).not.toHaveBeenCalled();
    expect(field().closest('.gn-lookup-searching')).not.toBeNull();
    vi.advanceTimersByTime(250);
    expect(s.calls.map((c) => c.text)).toEqual(['aco']);
    expect(s.calls[0].row).toMatchObject({ id: 2, name: 'B' }); // the form's draft
    await vi.runAllTimersAsync();
    expect(items()).toEqual(['Acorn Shipping']);
    expect(field().getAttribute('aria-expanded')).toBe('true');
    const enter = key(field(), 'Enter');
    expect(enter.defaultPrevented).toBe(true); // picks, does not submit
    expect(field().value).toBe('Acorn Shipping');
    expect(field().getAttribute('aria-expanded')).toBe('false');
    submit();
    expect(await done).toMatchObject({ customer: 8 });
    vi.useRealTimers();
    await new Promise((r) => requestAnimationFrame(r));
    // the cell shows the label of the picked value
    expect(host.querySelector('.gn-row[data-r="1"] .gn-cell[data-c="1"]')?.textContent).toBe(
      'Acorn Shipping',
    );
  });

  it('aborts the older search, and closing the form aborts the running one', () => {
    vi.useFakeTimers();
    const signals: AbortSignal[] = [];
    make({
      delay: 10,
      search: (_t, _r, { signal }) => new Promise(() => void signals.push(signal)),
    });
    void grid.openRowForm(2);
    type(field(), 'a');
    vi.advanceTimersByTime(10);
    type(field(), 'ab');
    vi.advanceTimersByTime(10);
    expect(signals.map((s) => s.aborted)).toEqual([true, false]);
    host.querySelector<HTMLButtonElement>('dialog .gn-btn:not(.gn-btn-primary)')!.click();
    expect(signals[1].aborted).toBe(true);
  });

  it('picks with a click, and Escape closes the list without closing the form', async () => {
    vi.useFakeTimers();
    make({ delay: 0 });
    const done = grid.openRowForm(2);
    type(field(), 'o');
    await vi.runAllTimersAsync();
    expect(items()).toEqual(['Acorn Shipping', 'Bolt Logistics']);
    const esc = key(field(), 'Escape');
    expect(esc.defaultPrevented).toBe(true);
    expect(host.querySelector('dialog')).not.toBeNull();
    key(field(), 'ArrowDown'); // opens the list again
    await vi.runAllTimersAsync();
    host.querySelectorAll<HTMLElement>('.gn-lookup-option')[1].click();
    expect(field().value).toBe('Bolt Logistics');
    submit();
    expect(await done).toMatchObject({ customer: 9 });
  });

  it('marks text that names no option, shows "No matches", and blank clears', async () => {
    vi.useFakeTimers();
    make({ delay: 0 });
    const done = grid.openRowForm(1);
    type(field(), 'Nobody');
    await vi.runAllTimersAsync();
    expect(host.querySelector('.gn-lookup-empty')?.textContent).toBe('No matches');
    submit();
    expect(field().classList.contains('gn-invalid')).toBe(true);
    expect(field().closest('.gn-field')!.querySelector('.gn-field-error')!.textContent).toBe(
      'Pick one of the suggestions',
    );
    expect(host.querySelector('dialog')).not.toBeNull();
    type(field(), '');
    submit();
    expect(await done).toMatchObject({ customer: null });
  });

  it('takes a label typed in full that an answer listed', async () => {
    vi.useFakeTimers();
    make({ delay: 0 });
    const done = grid.openRowForm(2);
    type(field(), 'bolt logistics');
    await vi.runAllTimersAsync();
    submit();
    expect(await done).toMatchObject({ customer: 9 });
  });
});
