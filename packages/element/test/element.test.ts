import { afterEach, describe, expect, it, vi } from 'vitest';
import { define, eventName, GridNovaElement } from '../src';

interface Row {
  id: number;
  name: string;
  qty: number;
}

const columns = [{ field: 'name' }, { field: 'qty', type: 'number' as const }];
const rows = (): Row[] => [
  { id: 1, name: 'Ann', qty: 1 },
  { id: 2, name: 'Bob', qty: 2 },
];

define();

let el: GridNovaElement<Row>;
afterEach(() => el?.remove());

const flush = () => new Promise<void>((r) => queueMicrotask(r));
const names = () => [...el.querySelectorAll('.gn-cell[data-c="0"]')].map((c) => c.textContent);

function make(attrs: Record<string, string> = {}): GridNovaElement<Row> {
  el = document.createElement('gridnova-grid') as unknown as GridNovaElement<Row>;
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  el.columns = columns;
  el.rowData = rows();
  el.options = { getRowId: (r) => r.id, editable: true };
  document.body.appendChild(el);
  return el;
}

describe('<gridnova-grid>', () => {
  it('renders rows in the light DOM and exposes the API', () => {
    make();
    expect(el.api).not.toBeNull();
    expect(el.querySelector('.gn-root')).not.toBeNull();
    expect(names()).toEqual(['Ann', 'Bob']);
    expect(getComputedStyle(el).display).toBe('block');

    el.rowData = [{ id: 3, name: 'Cid', qty: 3 }];
    expect(names()).toEqual(['Cid']);
    el.columns = [{ field: 'qty' }];
    expect(el.api!.getColumns().map((c) => c.colId)).toEqual(['qty']);
  });

  it('maps attributes to options, over the options property', () => {
    make({ theme: 'gn-theme-dark', 'row-height': '40', 'row-numbers': '' });
    const opts = el.api!.getOptions();
    expect(opts.theme).toBe('gn-theme-dark');
    expect(opts.rowHeight).toBe(40);
    expect(opts.rowNumbers).toBe(true);
    expect(el.querySelector('.gn-root')!.classList.contains('gn-theme-dark')).toBe(true);

    const set = vi.spyOn(el.api!, 'setOptions');
    el.setAttribute('row-numbers', 'false');
    expect(set).toHaveBeenLastCalledWith({ rowNumbers: false });
    el.options = { ...el.options, theme: 'mine' }; // the attribute still wins
    el.removeAttribute('theme');
    expect(el.api!.getOptions().theme).toBe('mine');
    el.options = { getRowId: el.options.getRowId, editable: true, flashChanges: true };
    expect(set).toHaveBeenLastCalledWith({ theme: undefined, flashChanges: true });
  });

  it('re-dispatches grid events as gn-* DOM events', () => {
    make();
    const seen: unknown[] = [];
    document.body.addEventListener('gn-cell-value-changed', (e) =>
      seen.push((e as CustomEvent).detail.newValue),
    );
    el.api!.setValue(1, 'name', 'Ann B');
    expect(seen).toEqual(['Ann B']);
    expect(eventName('beforeRowsDelete')).toBe('gn-before-rows-delete');
  });

  it('preventDefault() on a cancelable event cancels the grid operation', () => {
    make();
    el.addEventListener('gn-before-sort', (e) => e.preventDefault());
    el.api!.setSortModel([{ colId: 'qty', dir: 'desc' }]);
    expect(el.api!.getSortModel()).toEqual([]);
  });

  it('takes properties set before the element was defined', () => {
    const tag = 'late-grid';
    const early = document.createElement(tag) as GridNovaElement<Row>;
    early.columns = columns;
    early.rowData = rows();
    document.body.appendChild(early);
    define(tag);
    el = early;
    expect(el.api).not.toBeNull();
    expect(names()).toEqual(['Ann', 'Bob']);
  });

  it('keeps the grid when moved, destroys it when removed', async () => {
    make();
    const api = el.api;
    const other = document.createElement('section');
    document.body.appendChild(other);
    other.appendChild(el); // a move: disconnect then connect
    await flush();
    expect(el.api).toBe(api);
    other.remove();
    await flush();
    expect(el.api).toBeNull();
    expect(el.querySelector('.gn-root')).toBeNull();
  });

  it('define() is idempotent and gives each tag its own class', () => {
    expect(define()).toBe(customElements.get('gridnova-grid'));
    const cls = define('my-grid');
    expect(cls).not.toBe(customElements.get('gridnova-grid'));
    expect(new cls()).toBeInstanceOf(GridNovaElement);
  });
});
