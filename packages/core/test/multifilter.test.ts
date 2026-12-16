import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type DataSourceParams, type Grid, type GridOptions } from '../src';

interface Row {
  id: number;
  name: string | null;
  code: number;
  team: string;
}

let host: HTMLElement;
let grid: Grid<Row>;

const rows = (): Row[] => [
  { id: 1, name: 'Ann', code: 120, team: 'A' },
  { id: 2, name: 'Bob', code: 125, team: 'B' },
  { id: 3, name: null, code: 300, team: 'A' },
  { id: 4, name: 'Cid', code: 129, team: 'B' },
  { id: 5, name: 'Anna', code: 512, team: 'C' },
];

function make(options: Partial<GridOptions<Row>> = {}): Grid<Row> {
  host = document.createElement('div');
  document.body.appendChild(host);
  return createGrid<Row>(host, {
    columns: [
      { field: 'name', filter: 'multi' },
      { field: 'code', type: 'number', filter: 'multi', filterParts: ['text', 'number', 'values'] },
      { field: 'team' },
    ],
    rowData: rows(),
    getRowId: (r) => r.id,
    ...options,
  });
}

afterEach(() => {
  grid?.destroy();
  host?.remove();
});

const popup = () => host.querySelector<HTMLElement>('.gn-filter-menu')!;
const ids = () => grid.getDisplayedRows().map((r) => r.id);
const labels = () =>
  [...popup().querySelectorAll('.gn-fm-list .gn-fm-label')].map((x) => x.textContent);

describe('multi filter', () => {
  it('ANDs its parts; a text part on a number column matches the shown text', () => {
    grid = make();
    grid.setColumnFilter('code', {
      op: 'multi',
      filters: [{ op: 'startsWith', value: '12' }, { op: 'lt', value: 128 }, null],
    });
    expect(ids()).toEqual([1, 2]);
    grid.setColumnFilter('code', {
      op: 'multi',
      filters: [{ op: 'startsWith', value: '12' }, null, { op: 'in', values: [125, 129] }],
    });
    expect(ids()).toEqual([2, 4]);
    // saved and restored with the rest of the state
    const state = grid.getState();
    grid.setColumnFilter('code', null);
    expect(ids()).toHaveLength(5);
    grid.setState(state);
    expect(ids()).toEqual([2, 4]);
  });

  it('shows one titled part per filter and applies them as a multi model', () => {
    grid = make();
    grid.openFilterMenu('name');
    const titles = [...popup().querySelectorAll('.gn-fm-part-title')].map((x) => x.textContent);
    expect(titles).toEqual(['Text filter', 'Values']);
    expect(popup().querySelector('.gn-fm-part')!.getAttribute('role')).toBe('group');
    const op = popup().querySelector<HTMLSelectElement>('.gn-fm-part-text .gn-fm-op')!;
    op.value = 'startsWith';
    op.dispatchEvent(new Event('change'));
    const value = popup().querySelector<HTMLInputElement>('.gn-fm-part-text .gn-fm-value')!;
    value.value = 'an';
    popup().querySelector<HTMLElement>('.gn-fm-apply')!.click();
    expect(grid.getFilterModel().name).toEqual({
      op: 'multi',
      filters: [{ op: 'startsWith', value: 'an' }, null],
    });
    expect(ids()).toEqual([1, 5]);

    // the value list shows what the text part leaves
    grid.openFilterMenu('name');
    expect(labels()).toEqual(['Ann', 'Anna']);
    const anna = [...popup().querySelectorAll<HTMLElement>('.gn-fm-list .gn-fm-item')].find((i) =>
      i.textContent?.startsWith('Anna'),
    )!;
    anna.querySelector('input')!.click();
    popup().querySelector<HTMLElement>('.gn-fm-apply')!.click();
    expect(grid.getFilterModel().name).toEqual({
      op: 'multi',
      filters: [
        { op: 'startsWith', value: 'an' },
        { op: 'in', values: ['Ann'] },
      ],
    });
    expect(ids()).toEqual([1]);
  });

  it('clears to no filter when no part filters', () => {
    grid = make();
    grid.setColumnFilter('name', { op: 'multi', filters: [{ op: 'contains', value: 'b' }, null] });
    grid.openFilterMenu('name');
    const op = popup().querySelector<HTMLSelectElement>('.gn-fm-part-text .gn-fm-op')!;
    expect(op.value).toBe('contains');
    op.value = '';
    popup().querySelector<HTMLElement>('.gn-fm-apply')!.click();
    expect(grid.getFilterModel().name).toBeUndefined();
  });

  it('filter row edits the first condition part and keeps the values part', async () => {
    grid = make({ filterRow: true });
    grid.setColumnFilter('name', {
      op: 'multi',
      filters: [null, { op: 'in', values: ['Ann', 'Bob'] }],
    });
    const input = host.querySelector<HTMLInputElement>('.gn-filter-cell .gn-filter-input')!;
    input.value = 'b';
    input.dispatchEvent(new Event('input'));
    await new Promise((r) => setTimeout(r, 250));
    expect(grid.getFilterModel().name).toEqual({
      op: 'multi',
      filters: [
        { op: 'contains', value: 'b' },
        { op: 'in', values: ['Ann', 'Bob'] },
      ],
    });
    expect(ids()).toEqual([2]);
  });

  it('a plain filter set by code shows in the matching part', () => {
    grid = make();
    grid.setColumnFilter('name', { op: 'in', values: ['Bob'] });
    expect(ids()).toEqual([2]);
    grid.openFilterMenu('name');
    const on = [...popup().querySelectorAll<HTMLElement>('.gn-fm-list .gn-fm-item')]
      .filter((i) => i.querySelector('input')!.checked)
      .map((i) => i.querySelector('.gn-fm-label')!.textContent);
    expect(on).toEqual(['Bob']);
  });

  it('works in the advanced filter and is sent to a data source as is', async () => {
    grid = make();
    grid.setAdvancedFilter({
      op: 'and',
      conditions: [{ colId: 'code', op: 'multi', filters: [null, { op: 'gt', value: 200 }] }],
    });
    expect(ids()).toEqual([3, 5]);
    grid.destroy();
    host.remove();
    const asked: DataSourceParams[] = [];
    grid = make({
      rowData: undefined,
      dataSource: {
        getRows: async (p) => {
          asked.push(p);
          return { rows: [], rowCount: 0 };
        },
      },
    });
    const model = {
      op: 'multi' as const,
      filters: [{ op: 'contains' as const, value: 'a' }, null],
    };
    grid.setColumnFilter('name', model);
    await new Promise((r) => setTimeout(r, 10));
    expect(asked.at(-1)!.filter.name).toEqual(model);
  });
});
