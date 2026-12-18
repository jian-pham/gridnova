import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createGrid, type Grid, type GridOptions } from '../src';
import { vi as viText } from '../src/locales/vi';

interface Row {
  id: number;
  region: string;
  amount: number;
}

let host: HTMLElement;
let grid: Grid<Row>;

const rows = (n: number): Row[] =>
  Array.from({ length: n }, (_, i) => ({
    id: i + 1,
    region: i % 3 === 0 ? 'North' : 'South',
    amount: i * 10,
  }));

function make(options: Partial<GridOptions<Row>> = {}): Grid<Row> {
  host = document.createElement('div');
  document.body.appendChild(host);
  return createGrid<Row>(host, {
    columns: [
      { field: 'region', header: 'Region' },
      { field: 'amount', header: 'Amount', type: 'number' },
    ],
    rowData: rows(4000),
    getRowId: (r) => r.id,
    ...options,
  });
}

const live = () => host.querySelector<HTMLElement>('.gn-live')!;
const said = () => {
  vi.advanceTimersByTime(1000);
  return live().textContent;
};

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  grid?.destroy();
  host?.remove();
  vi.useRealTimers();
});

describe('announcements', () => {
  it('is a polite region beside the grid, not inside it', () => {
    grid = make();
    const region = live();
    expect(region.getAttribute('aria-live')).toBe('polite');
    expect(region.getAttribute('aria-atomic')).toBe('true');
    expect(host.querySelector('.gn-scroller')!.contains(region)).toBe(false);
    expect(said()).toBe('');
  });

  it('reads sort changes out', () => {
    grid = make();
    grid.setSortModel([{ colId: 'amount', dir: 'desc' }]);
    expect(said()).toBe('Sorted by Amount, descending');
    grid.setSortModel([
      { colId: 'amount', dir: 'desc' },
      { colId: 'region', dir: 'asc' },
    ]);
    expect(said()).toBe('Sorted by Amount, descending, then Region, ascending');
    grid.setSortModel([]);
    expect(said()).toBe('Sort removed');
  });

  it('reads the number of filters and of rows left', () => {
    grid = make();
    grid.setColumnFilter('region', { op: 'equals', value: 'North' });
    expect(said()).toBe('1 filter, 1,334 of 4,000 rows');
    grid.setColumnFilter('amount', { op: 'lt', value: 100 });
    grid.setQuickFilter('north');
    expect(said()).toBe('3 filters, 4 of 4,000 rows');
    grid.setFilterModel({});
    grid.setQuickFilter('');
    expect(said()).toBe('No filters, 4,000 rows');
  });

  it('reads grouping out', () => {
    grid = make();
    grid.setGroupBy(['region']);
    expect(said()).toBe('Grouped by Region');
    grid.setGroupBy([]);
    expect(said()).toBe('Grouping removed');
  });

  it('reads the last of a burst once, and the same text again', () => {
    grid = make();
    grid.setSortModel([{ colId: 'amount', dir: 'asc' }]);
    vi.advanceTimersByTime(100);
    grid.setSortModel([{ colId: 'amount', dir: 'desc' }]);
    vi.advanceTimersByTime(100);
    expect(live().textContent).toBe('');
    expect(said()).toBe('Sorted by Amount, descending');
    grid.setSortModel([{ colId: 'amount', dir: 'desc' }]);
    // changed, so a screen reader reads it again
    expect(said()).toBe('Sorted by Amount, descending\u00a0');
  });

  it('speaks the grid language', () => {
    grid = make({ localeText: viText, locale: 'vi-VN' });
    grid.setColumnFilter('region', { op: 'equals', value: 'North' });
    expect(said()).toBe('1 bộ lọc, 1.334/4.000 dòng');
  });

  it('is silent with announcements: false', () => {
    grid = make({ announcements: false });
    grid.setSortModel([{ colId: 'amount', dir: 'desc' }]);
    expect(said()).toBe('');
  });
});
