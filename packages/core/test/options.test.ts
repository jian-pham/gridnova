import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGrid, type ColumnDef, type Grid, type GridOptions } from '../src';

interface Row {
  id: number;
  country: string;
  port: string | null;
  customer?: number | null;
}

const PORTS: Record<string, Array<{ value: string; label: string }>> = {
  VN: [
    { value: 'HPH', label: 'Hai Phong' },
    { value: 'SGN', label: 'Ho Chi Minh' },
  ],
  SG: [{ value: 'SIN', label: 'Singapore' }],
};

const portColumn = (extra: Partial<ColumnDef<Row>> = {}): ColumnDef<Row> => ({
  field: 'port',
  header: 'Port',
  type: 'select',
  options: (row) => PORTS[row.country],
  dependsOn: ['country'],
  ...extra,
});

let host: HTMLElement;
let grid: Grid<Row>;

function make(columns: ColumnDef<Row>[], extra: Partial<GridOptions<Row>> = {}) {
  host = document.createElement('div');
  document.body.appendChild(host);
  grid = createGrid<Row>(host, {
    columns,
    rowData: [
      { id: 1, country: 'VN', port: 'HPH', customer: 7 },
      { id: 2, country: 'SG', port: 'SIN', customer: null },
    ],
    getRowId: (r) => r.id,
    editable: true,
    ...extra,
  });
}

afterEach(() => {
  vi.useRealTimers();
  grid?.destroy();
  host?.remove();
});

const nextFrame = () => new Promise((r) => requestAnimationFrame(r));
/** Text of a cell on screen, by display row and column index. */
const cellText = (row: number, col: number) =>
  host.querySelector(`.gn-row[data-r="${row}"] .gn-cell[data-c="${col}"]`)?.textContent;
const type = (input: HTMLInputElement, text: string) => {
  input.value = text;
  input.dispatchEvent(new Event('input', { bubbles: true }));
};
const comboItems = () => [...host.querySelectorAll('.gn-combo-option')].map((o) => o.textContent);
const errors = (id: number) => grid.getNode(id)!.errors ?? {};

describe('options as a function of the row', () => {
  it('shows each row the label from its own list', async () => {
    make([{ field: 'country' }, portColumn()]);
    await nextFrame();
    expect(cellText(0, 1)).toBe('Hai Phong');
    expect(cellText(1, 1)).toBe('Singapore');
  });

  it('offers the row’s list in the select and combo editors', () => {
    make([{ field: 'country' }, portColumn(), portColumn({ colId: 'port2', editor: 'combo' })]);
    grid.startEditing(0, 1);
    const select = host.querySelector<HTMLSelectElement>('.gn-editor-select')!;
    expect([...select.options].map((o) => o.text)).toEqual(['', 'Hai Phong', 'Ho Chi Minh']);
    grid.stopEditing(true);
    grid.startEditing(1, 2);
    expect(comboItems()).toEqual(['Singapore']);
  });

  it('keeps accepting any value without the inOptions rule', () => {
    make([{ field: 'country' }, portColumn()]);
    grid.setValue(1, 'country', 'SG');
    expect(errors(1).port).toBeUndefined();
  });

  it('inOptions fails a value the row does not offer, rechecked through dependsOn', () => {
    make([{ field: 'country' }, portColumn({ rules: [{ type: 'inOptions' }] })]);
    grid.setValue(1, 'country', 'SG');
    expect(errors(1).port).toBe('Port must be one of the listed values');
    grid.setValue(1, 'port', 'SIN');
    expect(errors(1).port).toBeUndefined();
  });

  it('inOptions works on a fixed list too, with a message of its own', () => {
    make([
      {
        field: 'country',
        header: 'Country',
        type: 'select',
        options: ['VN', 'SG'],
        rules: [{ type: 'inOptions', message: '{value} is not a country we serve' }],
      },
    ]);
    grid.setValue(1, 'country', 'XX');
    expect(errors(1).country).toBe('XX is not a country we serve');
  });

  it('turns pasted labels into the row’s values', () => {
    make([{ field: 'country' }, portColumn()]);
    grid.setFocusedCell(0, 'port');
    grid.pasteText('Ho Chi Minh');
    expect(grid.getValue(1, 'port')).toBe('SGN');
  });

  it('exports the labels', () => {
    make([{ field: 'country' }, portColumn()]);
    expect(grid.getCsv().split(/\r?\n/).slice(1)).toEqual(['VN,Hai Phong', 'SG,Singapore']);
  });

  it('lists the values with their labels in the filter popup', () => {
    make([{ field: 'country' }, portColumn()]);
    grid.openFilterMenu('port');
    const labels = [...host.querySelectorAll('.gn-fm-list .gn-fm-label')].map((l) => l.textContent);
    expect(labels).toEqual(['Hai Phong', 'Singapore']);
  });

  it('follows the other fields in the row form', async () => {
    make([{ field: 'country', type: 'select', options: ['VN', 'SG'] }, portColumn()]);
    const done = grid.openRowForm(1);
    const dialog = host.querySelector('dialog')!;
    const country = dialog.querySelector<HTMLSelectElement>('[name="country"]')!;
    const port = dialog.querySelector<HTMLSelectElement>('[name="port"]')!;
    expect([...port.options].map((o) => o.text)).toEqual(['', 'Hai Phong', 'Ho Chi Minh']);
    country.value = String(1); // SG
    country.dispatchEvent(new Event('change', { bubbles: true }));
    expect([...port.options].map((o) => o.text)).toEqual(['', 'Singapore']);
    port.value = '0';
    dialog.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(await done).toMatchObject({ country: 'SG', port: 'SIN' });
  });
});

describe('lookup', () => {
  const CUSTOMERS = [
    { value: 7, label: 'Acme' },
    { value: 8, label: 'Acorn Shipping' },
    { value: 9, label: 'Bolt Logistics' },
  ];

  function server() {
    const calls: Array<{ text: string; signal: AbortSignal }> = [];
    const search = vi.fn((text: string, _row: Row, { signal }: { signal: AbortSignal }) => {
      calls.push({ text, signal });
      return Promise.resolve(
        CUSTOMERS.filter((c) => c.label.toLowerCase().startsWith(text.toLowerCase())),
      );
    });
    return { calls, search };
  }

  const customerColumn = (lookup: Partial<NonNullable<ColumnDef<Row>['lookup']>> = {}) =>
    ({
      field: 'customer',
      header: 'Customer',
      lookup: { search: server().search, ...lookup },
    }) as ColumnDef<Row>;

  it('opens the combo editor and searches once typing pauses, newest only', async () => {
    vi.useFakeTimers();
    const s = server();
    make([customerColumn({ search: s.search })]);
    grid.startEditing(1, 0);
    const box = host.querySelector<HTMLInputElement>('.gn-editor-combo-input')!;
    type(box, 'a');
    type(box, 'ac');
    vi.advanceTimersByTime(100);
    type(box, 'aco');
    expect(s.search).not.toHaveBeenCalled();
    expect(box.closest('.gn-combo-searching')).not.toBeNull();
    vi.advanceTimersByTime(250);
    expect(s.calls.map((c) => c.text)).toEqual(['aco']);
    await vi.runAllTimersAsync();
    expect(comboItems()).toEqual(['Acorn Shipping']);
    expect(box.closest('.gn-combo-searching')).toBeNull();
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(grid.getValue(2, 'customer')).toBe(8);
    vi.useRealTimers();
    await nextFrame();
    expect(cellText(1, 0)).toBe('Acorn Shipping');
  });

  it('aborts the older search when typing goes on', async () => {
    vi.useFakeTimers();
    const signals: AbortSignal[] = [];
    const search = vi.fn(
      (_t: string, _r: Row, { signal }: { signal: AbortSignal }) =>
        new Promise<typeof CUSTOMERS>(() => signals.push(signal)),
    );
    make([customerColumn({ search, delay: 10 })]);
    grid.startEditing(1, 0);
    const box = host.querySelector<HTMLInputElement>('.gn-editor-combo-input')!;
    type(box, 'a');
    vi.advanceTimersByTime(10);
    type(box, 'ab');
    vi.advanceTimersByTime(10);
    expect(signals.map((s) => s.aborted)).toEqual([true, false]);
    grid.stopEditing(true);
    expect(signals[1].aborted).toBe(true); // closing the editor stops it too
  });

  it('waits for minLength characters', () => {
    vi.useFakeTimers();
    const s = server();
    make([customerColumn({ search: s.search, minLength: 3 })]);
    grid.startEditing(1, 0);
    const box = host.querySelector<HTMLInputElement>('.gn-editor-combo-input')!;
    type(box, 'ac');
    vi.advanceTimersByTime(1000);
    expect(s.search).not.toHaveBeenCalled();
  });

  it('shows lookup.label for values loaded with the rows, else the value', async () => {
    make([customerColumn({ label: (v) => (v === 7 ? 'Acme (from label)' : undefined) })]);
    grid.setValue(2, 'customer', 42);
    await nextFrame();
    expect(cellText(0, 0)).toBe('Acme (from label)');
    expect(cellText(1, 0)).toBe('42');
  });

  it('keeps the value when the text names nothing', async () => {
    vi.useFakeTimers();
    const s = server();
    make([customerColumn({ search: s.search })]);
    grid.startEditing(0, 0);
    type(host.querySelector<HTMLInputElement>('.gn-editor-combo-input')!, 'Nobody');
    await vi.runAllTimersAsync();
    grid.stopEditing();
    expect(grid.getValue(1, 'customer')).toBe(7);
  });
});
