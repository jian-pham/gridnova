import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type Grid, type GridOptions } from '../src';

interface Row {
  id: number;
  city: string;
  note: string;
}

const CITIES = ['Hanoi', 'Haiphong', 'Hue', 'Danang', 'Saigon'].map((c, i) => ({
  value: `c${i}`,
  label: c,
}));

let host: HTMLElement;
let grid: Grid<Row>;

function make(options: Partial<GridOptions<Row>> = {}): Grid<Row> {
  host = document.createElement('div');
  document.body.appendChild(host);
  return createGrid<Row>(host, {
    columns: [
      { field: 'city', type: 'select', options: CITIES, editor: 'combo' },
      { field: 'note', editor: 'textarea' },
    ],
    rowData: [{ id: 1, city: 'c0', note: 'one' }],
    getRowId: (r) => r.id,
    editable: true,
    ...options,
  });
}

afterEach(() => {
  grid?.destroy();
  host?.remove();
});

const key = (target: Element, k: string, extra: KeyboardEventInit = {}) =>
  target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, ...extra }));
const type = (input: HTMLInputElement, text: string) => {
  input.value = text;
  input.dispatchEvent(new Event('input', { bubbles: true }));
};
const options = () => [...host.querySelectorAll('.gn-combo-option')].map((o) => o.textContent);

describe('combo editor', () => {
  it('filters the options as you type and picks with Enter', () => {
    grid = make();
    grid.startEditing(0, 0);
    const box = host.querySelector<HTMLInputElement>('.gn-editor-combo-input')!;
    expect(box.value).toBe('Hanoi');
    expect(options()).toHaveLength(5); // the current value lists everything
    type(box, 'ha');
    expect(options()).toEqual(['Hanoi', 'Haiphong']);
    key(box, 'ArrowDown');
    expect(host.querySelector('.gn-combo-option.gn-active')!.textContent).toBe('Haiphong');
    key(box, 'Enter');
    expect(grid.getValue(1, 'city')).toBe('c1');
    expect(host.querySelector('.gn-combo-list')).toBeNull(); // removed with the editor
  });

  it('picks with a click, and keeps the value for unknown text', () => {
    grid = make();
    grid.startEditing(0, 0);
    const box = host.querySelector<HTMLInputElement>('.gn-editor-combo-input')!;
    type(box, 'nang');
    host.querySelector<HTMLElement>('.gn-combo-option')!.click();
    expect(grid.getValue(1, 'city')).toBe('c3');
    grid.startEditing(0, 0);
    type(host.querySelector<HTMLInputElement>('.gn-editor-combo-input')!, 'Paris');
    grid.stopEditing();
    expect(grid.getValue(1, 'city')).toBe('c3');
  });
});

describe('textarea editor', () => {
  it('takes new lines with Alt+Enter and finishes with Enter', () => {
    grid = make();
    grid.startEditing(0, 1);
    const area = host.querySelector<HTMLTextAreaElement>('.gn-editor-textarea')!;
    area.setSelectionRange(3, 3);
    key(area, 'Enter', { altKey: true });
    expect(grid.isEditing).toBe(true);
    area.setRangeText('two', area.selectionStart, area.selectionEnd, 'end');
    key(area, 'Enter');
    expect(grid.isEditing).toBe(false);
    expect(grid.getValue(1, 'note')).toBe('one\ntwo');
  });
});
