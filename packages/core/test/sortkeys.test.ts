import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type Grid } from '../src';
import { denseRanks } from '../src/model/sort';
import { crc32 } from '../src/export/zip';

interface Row {
  id: number;
  n: number | null;
  t: string | null;
  d: string | null;
}

let host: HTMLElement;
let grid: Grid<Row>;

afterEach(() => {
  grid?.destroy();
  host?.remove();
});

/** Small deterministic random numbers, so a failure can be run again. */
function random(seed: number): () => number {
  return () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
}

function rows(count: number, kind: 'whole' | 'fraction' | 'wide', seed = 1): Row[] {
  const r = random(seed);
  const out: Row[] = [];
  for (let i = 0; i < count; i++) {
    const x = r();
    const n =
      x < 0.1
        ? null
        : kind === 'whole'
          ? Math.floor(r() * 40) - 20
          : kind === 'fraction'
            ? Math.round(r() * 1000) / 100 - 5
            : Math.floor(r() * 1e12) * (r() < 0.5 ? -1 : 1);
    const t = r() < 0.1 ? null : ['pear', 'Apple', 'apple', 'fig', 'item 10', 'item 2'][i % 6];
    const d = r() < 0.1 ? null : `2026-0${1 + (i % 9)}-1${i % 10}`;
    out.push({ id: i, n, t, d });
  }
  return out;
}

/** The order a comparison sort gives: blanks last both ways, stable. */
function reference(data: Row[], key: (r: Row) => number | null, dir: number): number[] {
  return data
    .map((r, i) => ({ r, i, k: key(r) }))
    .sort((a, b) => {
      if (a.k === null || b.k === null)
        return (a.k === null ? 1 : 0) - (b.k === null ? 1 : 0) || a.i - b.i;
      return (a.k - b.k) * dir || a.i - b.i;
    })
    .map((x) => x.r.id);
}

function make(data: Row[]): Grid<Row> {
  host = document.createElement('div');
  document.body.appendChild(host);
  return createGrid<Row>(host, {
    columns: [
      { field: 'n', type: 'number', aggregate: 'sum' },
      { field: 't' },
      { field: 'd', type: 'date' },
    ],
    rowData: data,
    getRowId: (r) => r.id,
  });
}

const ids = () => grid.getDisplayedRows().map((r) => r.id);

describe('sorting by ranks', () => {
  it.each(['whole', 'fraction', 'wide'] as const)(
    'orders %s numbers like a comparison sort, both ways',
    (kind) => {
      const data = rows(3000, kind);
      grid = make(data);
      grid.setSortModel([{ colId: 'n', dir: 'asc' }]);
      expect(ids()).toEqual(reference(data, (r) => r.n, 1));
      grid.setSortModel([{ colId: 'n', dir: 'desc' }]);
      expect(ids()).toEqual(reference(data, (r) => r.n, -1));
    },
  );

  it('orders by several columns, the first one first', () => {
    const data = rows(2000, 'whole', 7);
    grid = make(data);
    grid.setSortModel([
      { colId: 'd', dir: 'desc' },
      { colId: 'n', dir: 'asc' },
    ]);
    const day = (r: Row) => (r.d === null ? null : Date.parse(r.d));
    const expected = data
      .map((r, i) => ({ r, i }))
      .sort((a, b) => {
        const da = day(a.r);
        const db = day(b.r);
        if (da !== db) {
          if (da === null) return 1;
          if (db === null) return -1;
          return db - da;
        }
        const na = a.r.n;
        const nb = b.r.n;
        if (na !== nb) {
          if (na === null) return 1;
          if (nb === null) return -1;
          return na - nb;
        }
        return a.i - b.i;
      })
      .map((x) => x.r.id);
    expect(ids()).toEqual(expected);
  });

  it('keeps footer totals right after a sort, a filter and an edit', () => {
    const data = rows(500, 'whole', 3);
    grid = make(data);
    const sum = (list: Row[]) => list.reduce((s, r) => s + (r.n ?? 0), 0);
    const footer = () => host.querySelector('.gn-footer')!.textContent!.replace(/[^\d-]/g, '');
    expect(footer()).toBe(String(sum(data)));
    grid.setSortModel([{ colId: 'n', dir: 'asc' }]);
    expect(footer()).toBe(String(sum(data)));
    grid.setFilterModel({ n: { op: 'gt', value: 0 } });
    expect(footer()).toBe(String(sum(data.filter((r) => (r.n ?? 0) > 0))));
    grid.setFilterModel({});
    grid.setValue(
      data.findIndex((r) => r.id === ids()[0]),
      'n',
      1000,
    );
    expect(footer()).toBe(String(sum(grid.getDisplayedRows())));
  });
});

describe('denseRanks', () => {
  it('gives equal keys one rank and keeps blanks last', () => {
    const { ranks, count } = denseRanks(Float64Array.from([3.5, -1, Infinity, 3.5, 0.25]));
    expect(count).toBe(4);
    expect([...ranks]).toEqual([2, 0, 3, 2, 1]);
  });

  it('ranks whole numbers by their step without sorting', () => {
    const { ranks, count } = denseRanks(Float64Array.from([30, 10, Infinity, 20, 10]));
    expect(count).toBeGreaterThanOrEqual(3);
    expect(ranks[1]).toBe(ranks[4]);
    expect(ranks[1]).toBeLessThan(ranks[3]);
    expect(ranks[3]).toBeLessThan(ranks[0]);
    expect(ranks[0]).toBeLessThan(ranks[2]);
    expect(ranks[2]).toBeLessThan(count);
  });

  it('ranks fractions among whole numbers apart from them', () => {
    // a step of 1 found first must not hide a fraction further on
    const { ranks } = denseRanks(Float64Array.from([-2, -1, -1.5, 3, 0.5, -2]));
    const order = [0, 1, 2, 3, 4, 5].sort((a, b) => ranks[a] - ranks[b] || a - b);
    expect(order).toEqual([0, 5, 2, 1, 4, 3]);
  });
});

describe('crc32', () => {
  it('matches the check value of the standard', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array(0))).toBe(0);
    expect(crc32(new TextEncoder().encode('a'))).toBe(0xe8b7be43);
  });
});
