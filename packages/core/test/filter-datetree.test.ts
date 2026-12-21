import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type Grid, type GridOptions } from '../src';
import { buildDateTree, keptNodes } from '../src/features/filterMenu/FilterDateTree';

interface Row {
  id: number;
  name: string;
  when: string | null;
}

let host: HTMLElement;
let grid: Grid<Row>;

const rows = (): Row[] => [
  { id: 1, name: 'a', when: '2023-12-31' },
  { id: 2, name: 'b', when: '2024-01-05' },
  { id: 3, name: 'c', when: '2024-01-05' },
  { id: 4, name: 'd', when: '2024-01-20' },
  { id: 5, name: 'e', when: '2024-03-02' },
  { id: 6, name: 'f', when: null },
];

function make(options: Partial<GridOptions<Row>> = {}, tree: boolean | null = true) {
  host = document.createElement('div');
  document.body.appendChild(host);
  return createGrid<Row>(host, {
    columns: [{ field: 'name' }, { field: 'when', type: 'date', filterTree: tree ?? undefined }],
    rowData: rows(),
    getRowId: (r) => r.id,
    locale: 'en-US',
    ...options,
  });
}

afterEach(() => {
  grid?.destroy();
  host?.remove();
});

const popup = () => host.querySelector<HTMLElement>('.gn-filter-menu')!;
const tree = () => popup().querySelector<HTMLElement>('[role="tree"]');
const treeItems = () => [...popup().querySelectorAll<HTMLElement>('[role="treeitem"]')];
const item = (label: string) =>
  treeItems().find((i) => i.querySelector('.gn-fm-label')!.textContent === label)!;
const shape = () =>
  treeItems().map(
    (i) =>
      `${'  '.repeat(+i.getAttribute('aria-level')! - 1)}${i.querySelector('.gn-fm-label')!.textContent}` +
      `:${i.querySelector('.gn-fm-count')!.textContent}:${i.getAttribute('aria-checked')}` +
      (i.hasAttribute('aria-expanded')
        ? `:${i.getAttribute('aria-expanded') === 'true' ? '-' : '+'}`
        : ''),
  );
const key = (target: HTMLElement, k: string) =>
  target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
const button = (cls: string) => popup().querySelector<HTMLElement>(`.${cls}`)!;
const names = () => grid.getDisplayedRows().map((r) => r.name);
const search = (text: string) => {
  const s = popup().querySelector<HTMLInputElement>('.gn-fm-search')!;
  s.value = text;
  s.dispatchEvent(new Event('input'));
};

describe('buildDateTree', () => {
  it('groups by year, month and day in date order, months named by Intl', () => {
    const entries = [
      { key: 'x', value: '2024-03-02', label: '3/2/2024', count: 1 },
      { key: 'y', value: new Date(2023, 11, 31, 10), label: '12/31/2023', count: 2 },
      { key: 'z', value: new Date(2023, 11, 31, 14), label: '12/31/2023 2pm', count: 1 },
      { key: 'b', value: null, label: '(Blanks)', count: 4 },
    ];
    const roots = buildDateTree(entries, 'de-DE');
    expect(roots.map((r) => r.label)).toEqual(['2023', '2024', '(Blanks)']);
    expect(roots[0].children[0].label).toBe('Dezember');
    const day = roots[0].children[0].children[0];
    expect(day.label).toBe('31');
    // two times on the same day are one day
    expect(day.keys).toEqual(['y', 'z']);
    expect(day.count).toBe(3);
    expect(roots[0].count).toBe(3);
    expect(roots[2].keys).toEqual(['b']);
  });

  it('keeps matching branches when searching', () => {
    const roots = buildDateTree(
      [
        { key: '1', value: '2023-01-05', label: '1/5/2023', count: 1 },
        { key: '2', value: '2024-03-05', label: '3/5/2024', count: 1 },
        { key: '3', value: '2024-01-07', label: '1/7/2024', count: 1 },
      ],
      'en-US',
    );
    const ids = (q: string) => [...keptNodes(roots, q)!].map((n) => n.id).sort();
    // a year keeps everything below it
    expect(ids('2023')).toEqual(['2023', '2023-1', '2023-1-5']);
    // a month name keeps that month in every year
    expect(ids('jan')).toEqual(['2023', '2023-1', '2023-1-5', '2024', '2024-1', '2024-1-7']);
    // a day by its shown text keeps its branch only
    expect(ids('3/5')).toEqual(['2024', '2024-3', '2024-3-5']);
    expect(keptNodes(roots, '')).toBeNull();
  });
});

describe('date tree in the filter popup', () => {
  it('is off by default: a flat list of check boxes', () => {
    grid = make({}, null);
    grid.openFilterMenu('when');
    expect(tree()).toBeNull();
    expect(popup().querySelector('.gn-fm-list')!.getAttribute('role')).toBe('group');
  });

  it('turns on for every date column with the grid option, a column can turn it off', () => {
    grid = make({ filterTree: true }, null);
    grid.openFilterMenu('when');
    expect(tree()).not.toBeNull();
    grid.openFilterMenu('name');
    expect(tree()).toBeNull(); // not a date column
    grid.destroy();
    host.remove();
    grid = make({ filterTree: true }, false);
    grid.openFilterMenu('when');
    expect(tree()).toBeNull();
  });

  it('lists years, months and days with counts as a tree', () => {
    grid = make();
    grid.openFilterMenu('when');
    expect(tree()!.getAttribute('aria-label')).toBe('Values');
    expect(shape()).toEqual(['2023:1:true:+', '2024:4:true:+', '(Blanks):1:true']);
    expect(item('2024').getAttribute('aria-setsize')).toBe('3');
    expect(item('2024').getAttribute('aria-posinset')).toBe('2');
    // one tab stop
    expect(treeItems().map((i) => i.tabIndex)).toEqual([0, -1, -1]);
    item('2024').querySelector<HTMLElement>('.gn-fm-twisty')!.click();
    expect(shape()).toEqual([
      '2023:1:true:+',
      '2024:4:true:-',
      '  January:3:true:+',
      '  March:1:true:+',
      '(Blanks):1:true',
    ]);
    item('January').querySelector<HTMLElement>('.gn-fm-twisty')!.click();
    expect(shape().slice(2, 5)).toEqual(['  January:3:true:-', '    5:2:true', '    20:1:true']);
  });

  it('opens the only year by itself', () => {
    grid = make({ rowData: rows().slice(1, 5) });
    grid.openFilterMenu('when');
    expect(shape()).toEqual(['2024:4:true:-', '  January:3:true:+', '  March:1:true:+']);
  });

  it('ticks a branch with its days, shows mixed parents, and filters with an in list', () => {
    grid = make();
    grid.openFilterMenu('when');
    item('2024').click(); // untick the whole year
    expect(shape()[1]).toBe('2024:4:false:+');
    expect(popup().querySelector<HTMLInputElement>('.gn-fm-all .gn-fm-check')!.indeterminate).toBe(
      true,
    );
    item('2024').querySelector<HTMLElement>('.gn-fm-twisty')!.click();
    item('March').click(); // tick March back
    expect(shape()[1]).toBe('2024:4:mixed:-');
    const box = item('2024').querySelector<HTMLInputElement>('.gn-fm-check')!;
    expect(box.indeterminate).toBe(true);
    button('gn-fm-apply').click();
    expect(grid.getFilterModel()).toEqual({
      when: { op: 'in', values: ['2023-12-31', '2024-03-02', null] },
    });
    expect(names()).toEqual(['a', 'e', 'f']);

    // the same in list reads back into the tree
    grid.openFilterMenu('when');
    expect(shape()).toEqual(['2023:1:true:+', '2024:4:mixed:+', '(Blanks):1:true']);
  });

  it('searches by year, month name or the shown date, keeping the branches', () => {
    grid = make();
    grid.openFilterMenu('when');
    search('mar');
    expect(shape()).toEqual(['2024:1:true:-', '  March:1:true:-', '    2:1:true']);
    // (Select all) acts on what the search shows
    const all = popup().querySelector<HTMLInputElement>('.gn-fm-all .gn-fm-check')!;
    all.click();
    expect(shape()).toEqual(['2024:1:false:-', '  March:1:false:-', '    2:1:false']);
    search('');
    // the branches open before the search are back
    expect(shape()).toEqual(['2023:1:true:+', '2024:4:mixed:+', '(Blanks):1:true']);
    button('gn-fm-apply').click();
    expect(names()).toEqual(['a', 'b', 'c', 'd', 'f']);

    grid.openFilterMenu('when');
    search('1/20/2024');
    expect(shape()).toEqual(['2024:1:true:-', '  January:1:true:-', '    20:1:true']);
    search('zzz');
    expect(treeItems()).toEqual([]);
    expect(popup().querySelector('.gn-fm-note')!.textContent).toBe('No values');
  });

  it('works as a WAI-ARIA tree from the keyboard', () => {
    grid = make();
    grid.openFilterMenu('when');
    const focused = () => (document.activeElement as HTMLElement).dataset.node;
    item('2023').focus();
    key(item('2023'), 'ArrowDown');
    expect(focused()).toBe('2024');
    key(item('2024'), 'ArrowRight'); // opens
    expect(item('2024').getAttribute('aria-expanded')).toBe('true');
    expect(focused()).toBe('2024');
    key(item('2024'), 'ArrowRight'); // into the first month
    expect(focused()).toBe('2024-1');
    key(item('January'), 'ArrowRight');
    key(item('January'), 'ArrowRight');
    expect(focused()).toBe('2024-1-5');
    key(document.activeElement as HTMLElement, ' '); // untick the 5th
    expect(item('January').getAttribute('aria-checked')).toBe('mixed');
    key(document.activeElement as HTMLElement, 'ArrowLeft'); // to the month
    expect(focused()).toBe('2024-1');
    key(item('January'), 'ArrowLeft'); // closes it
    expect(item('January').getAttribute('aria-expanded')).toBe('false');
    key(item('January'), 'End');
    expect(focused()).toBe('=\u0000blank');
    key(document.activeElement as HTMLElement, 'Home');
    expect(focused()).toBe('2023');
    // only the focused item is in the tab order
    expect(
      treeItems()
        .filter((i) => i.tabIndex === 0)
        .map((i) => i.dataset.node),
    ).toEqual(['2023']);
    // Escape still closes the popup
    key(document.activeElement as HTMLElement, 'Escape');
    expect(host.querySelector('.gn-filter-menu')).toBeNull();
  });

  it('mirrors ← and → right to left', () => {
    grid = make({ rtl: true });
    grid.openFilterMenu('when');
    item('2024').focus();
    key(item('2024'), 'ArrowLeft');
    expect(item('2024').getAttribute('aria-expanded')).toBe('true');
  });

  it('serves the values part of a combined filter', () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    grid = createGrid<Row>(host, {
      columns: [{ field: 'when', type: 'date', filter: 'multi', filterTree: true }],
      rowData: rows(),
      getRowId: (r) => r.id,
      locale: 'en-US',
    });
    grid.openFilterMenu('when');
    expect(popup().querySelector('.gn-fm-part-values [role="tree"]')).not.toBeNull();
    item('2023').click();
    button('gn-fm-apply').click();
    expect(grid.getFilterModel().when).toEqual({
      op: 'multi',
      filters: [null, { op: 'in', values: ['2024-01-05', '2024-01-20', '2024-03-02', null] }],
    });
  });

  it('builds the tree from filterValues with a data source', async () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    grid = createGrid<Row>(host, {
      columns: [
        {
          field: 'when',
          type: 'date',
          filterTree: true,
          filterValues: ['2024-05-01', '2025-06-02'],
        },
      ],
      dataSource: { getRows: async () => ({ rows: [], total: 0 }) },
      getRowId: (r) => r.id,
      locale: 'en-US',
    });
    grid.openFilterMenu('when');
    expect(shape()).toEqual(['2024::true:+', '2025::true:+']);
  });
});
