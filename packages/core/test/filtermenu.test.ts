import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type Grid, type GridOptions } from '../src';
import { buildFilter, splitFilter } from '../src/ui/FilterMenu';

interface Row {
  id: number;
  name: string | null;
  team: string;
  qty: number;
}

let host: HTMLElement;
let grid: Grid<Row>;

const rows = (): Row[] => [
  { id: 1, name: 'Ann', team: 'A', qty: 1 },
  { id: 2, name: 'Bob', team: 'B', qty: 2 },
  { id: 3, name: null, team: 'A', qty: 3 },
  { id: 4, name: 'Cid', team: 'B', qty: 2 },
  { id: 5, name: 'Ann', team: 'C', qty: 5 },
];

function make(options: Partial<GridOptions<Row>> = {}): Grid<Row> {
  host = document.createElement('div');
  document.body.appendChild(host);
  return createGrid<Row>(host, {
    columns: [{ field: 'name' }, { field: 'team' }, { field: 'qty', type: 'number' }],
    rowData: rows(),
    getRowId: (r) => r.id,
    ...options,
  });
}

afterEach(() => {
  grid?.destroy();
  host?.remove();
});

const leaf = (colId: string) =>
  host.querySelector<HTMLElement>(`.gn-header-leaf[data-col-id="${colId}"]`)!;
const popup = () => host.querySelector<HTMLElement>('.gn-filter-menu');
const openFor = (colId: string) =>
  leaf(colId).querySelector<HTMLElement>('.gn-filter-btn')!.click();
const items = () =>
  [...popup()!.querySelectorAll<HTMLElement>('.gn-fm-list .gn-fm-item')].map(
    (i) =>
      `${i.querySelector('.gn-fm-label')!.textContent}:${i.querySelector('.gn-fm-count')!.textContent}:${
        (i.querySelector('input') as HTMLInputElement).checked ? 'on' : 'off'
      }`,
  );
const tick = (label: string) => {
  const item = [...popup()!.querySelectorAll<HTMLElement>('.gn-fm-list .gn-fm-item')].find(
    (i) => i.querySelector('.gn-fm-label')!.textContent === label,
  )!;
  const box = item.querySelector('input')!;
  box.click();
};
const button = (cls: string) => popup()!.querySelector<HTMLElement>(`.${cls}`)!;
const names = () => grid.getDisplayedRows().map((r) => r.name);

describe('filter popup', () => {
  it('lists the values with counts, blanks last, and filters by the ticked ones', () => {
    grid = make();
    openFor('name');
    expect(popup()).not.toBeNull();
    expect(leaf('name').classList.contains('gn-filter-open')).toBe(true);
    expect(items()).toEqual(['Ann:2:on', 'Bob:1:on', 'Cid:1:on', '(Blanks):1:on']);
    tick('Bob');
    tick('(Blanks)');
    button('gn-fm-apply').click();
    expect(popup()).toBeNull();
    expect(names()).toEqual(['Ann', 'Cid', 'Ann']);
    expect(grid.getFilterModel().name).toEqual({ op: 'in', values: ['Ann', 'Cid'] });
    expect(leaf('name').classList.contains('gn-filtered')).toBe(true);

    // reopening shows what is ticked; ticking everything again removes the filter
    openFor('name');
    expect(items()).toEqual(['Ann:2:on', 'Bob:1:off', 'Cid:1:on', '(Blanks):1:off']);
    const all = popup()!.querySelector<HTMLInputElement>('.gn-fm-all input')!;
    expect(all.indeterminate).toBe(true);
    all.click();
    button('gn-fm-apply').click();
    expect(grid.getFilterModel()).toEqual({});
  });

  it('searches, and Select all works on what the search shows', () => {
    grid = make();
    openFor('name');
    const search = popup()!.querySelector<HTMLInputElement>('.gn-fm-search')!;
    search.value = 'b';
    search.dispatchEvent(new Event('input'));
    expect(items()).toEqual(['Bob:1:on', '(Blanks):1:on']);
    popup()!.querySelector<HTMLInputElement>('.gn-fm-all input')!.click(); // untick both
    button('gn-fm-apply').click();
    expect(names()).toEqual(['Ann', 'Cid', 'Ann']);
  });

  it('applies conditions, alone or with the ticked values', () => {
    grid = make();
    openFor('qty');
    const [op1, op2] = popup()!.querySelectorAll<HTMLSelectElement>('.gn-fm-op');
    const values = popup()!.querySelectorAll<HTMLInputElement>('.gn-fm-value');
    op1.value = 'gte';
    op1.dispatchEvent(new Event('change'));
    values[0].value = '2';
    op2.value = 'lt';
    op2.dispatchEvent(new Event('change'));
    values[2].value = '5';
    tick('3');
    values[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(grid.getFilterModel().qty).toEqual({
      op: 'and',
      conditions: [
        {
          op: 'and',
          conditions: [
            { op: 'gte', value: '2' },
            { op: 'lt', value: '5' },
          ],
        },
        { op: 'in', values: [1, 2, 5] },
      ],
    });
    expect(grid.getDisplayedRows().map((r) => r.id)).toEqual([2, 4]);

    openFor('qty');
    const ops = [...popup()!.querySelectorAll<HTMLSelectElement>('.gn-fm-op')].map((s) => s.value);
    expect(ops).toEqual(['gte', 'lt']);
    button('gn-fm-clear').click();
    expect(grid.getFilterModel()).toEqual({});
  });

  it('lists values from the rows the other filters keep', () => {
    grid = make();
    grid.setFilterModel({ team: { op: 'in', values: ['B'] } });
    openFor('name');
    expect(items()).toEqual(['Bob:1:on', 'Cid:1:on']);
  });

  it('closes on Escape and Cancel, and opens from the header menu', () => {
    grid = make();
    openFor('team');
    popup()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(popup()).toBeNull();
    openFor('team');
    button('gn-fm-cancel').click();
    expect(popup()).toBeNull();

    leaf('team').dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 5, clientY: 5 }),
    );
    host.querySelector<HTMLElement>('.gn-menu-item[data-id="filter"]')!.click();
    expect(popup()).not.toBeNull();
    grid.closeFilterMenu();
    grid.openFilterMenu('qty');
    expect(popup()!.getAttribute('aria-label')).toBe('Filter qty');
  });

  it('can be turned off for the grid or a column', () => {
    grid = make({
      columns: [{ field: 'name', filterMenu: false }, { field: 'team' }, { field: 'qty' }],
    });
    expect(leaf('name').querySelector('.gn-filter-btn')).toBeNull();
    expect(leaf('team').querySelector('.gn-filter-btn')).not.toBeNull();
    grid.setOptions({ filterMenu: false });
    expect(host.querySelector('.gn-filter-btn')).toBeNull();
  });
});

describe('filter popup model', () => {
  const ops = [
    { op: 'gt' as const, needs: 1 as const },
    { op: 'between' as const, needs: 2 as const },
    { op: 'blank' as const, needs: 0 as const },
  ];
  const entries = [
    { key: 'a', value: 'a' },
    { key: '\u0000blank', value: null },
  ];

  it('builds and splits filters both ways', () => {
    const all = new Set(['a', '\u0000blank']);
    expect(buildFilter([{ op: '', a: '', b: '' }], ops, 'and', entries, all)).toBeNull();
    const f = buildFilter(
      [
        { op: 'gt', a: ' 3 ', b: '' },
        { op: 'blank', a: '', b: '' },
      ],
      ops,
      'or',
      entries,
      new Set(['\u0000blank']),
    )!;
    expect(f).toEqual({
      op: 'and',
      conditions: [
        {
          op: 'or',
          conditions: [{ op: 'gt', value: '3' }, { op: 'blank' }],
        },
        { op: 'in', values: [null] },
      ],
    });
    expect(splitFilter(f)).toEqual({
      conds: [{ op: 'gt', value: '3' }, { op: 'blank' }],
      joiner: 'or',
      values: [null],
    });
    // a half-filled between is ignored
    expect(buildFilter([{ op: 'between', a: '1', b: '' }], ops, 'and', entries, all)).toBeNull();
  });
});
