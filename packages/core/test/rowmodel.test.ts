import { describe, expect, it } from 'vitest';
import { ColumnModel } from '../src/model/ColumnModel';
import { RowModel } from '../src/model/RowModel';
import type { PipelineInput } from '../src/model/rowPipeline/types';
import { parseFilterText } from '../src/model/filter';

interface P {
  id: number;
  name: string;
  team: string;
  age: number | null;
  children?: P[];
}

const data = (): P[] => [
  { id: 1, name: 'Ann', team: 'A', age: 31 },
  { id: 2, name: 'bob', team: 'B', age: 25 },
  { id: 3, name: 'Cid', team: 'A', age: null },
  { id: 4, name: 'Dee', team: 'B', age: 40 },
];

function setup(rows = data(), tree?: object) {
  const cols = new ColumnModel<P>();
  cols.setColumns([
    { field: 'name' },
    { field: 'team' },
    { field: 'age', type: 'number', aggregate: 'sum' },
  ]);
  const model = new RowModel<P>();
  model.configure((r) => r.id, tree as never);
  model.setData(rows);
  const input = (over: Partial<PipelineInput<P>> = {}): PipelineInput<P> => ({
    columns: cols,
    sort: [],
    filter: {},
    quickFilter: '',
    groupBy: [],
    groupDefaultExpanded: true,
    hideDeleted: false,
    textOf: (c, n) => String(c.getValue(n.data) ?? ''),
    ...over,
  });
  return { cols, model, input };
}

describe('RowModel pipeline', () => {
  it('sorts with blanks last, both directions', () => {
    const { model, input } = setup();
    const asc = model.compute(input({ sort: [{ colId: 'age', dir: 'asc' }] }));
    expect(asc.rows.map((n) => n.data.id)).toEqual([2, 1, 4, 3]);
    const desc = model.compute(input({ sort: [{ colId: 'age', dir: 'desc' }] }));
    expect(desc.rows.map((n) => n.data.id)).toEqual([4, 1, 2, 3]);
  });

  it('sorts text without case', () => {
    const { model, input } = setup();
    const r = model.compute(input({ sort: [{ colId: 'name', dir: 'asc' }] }));
    expect(r.rows.map((n) => n.data.name)).toEqual(['Ann', 'bob', 'Cid', 'Dee']);
  });

  it('filters with column conditions and quick filter', () => {
    const { model, input, cols } = setup();
    const gt = parseFilterText('>30', cols.get('age')!)!;
    expect(model.compute(input({ filter: { age: gt } })).rows.map((n) => n.data.id)).toEqual([
      1, 4,
    ]);
    expect(model.compute(input({ quickFilter: 'b' })).rows.map((n) => n.data.id)).toEqual([2, 4]);
    const range = parseFilterText('20..35', cols.get('age')!)!;
    expect(model.compute(input({ filter: { age: range } })).rows.map((n) => n.data.id)).toEqual([
      1, 2,
    ]);
  });

  it('combines filter terms with & and |', () => {
    const { model, input, cols } = setup();
    const ids = (text: string, col = 'age') =>
      model
        .compute(input({ filter: { [col]: parseFilterText(text, cols.get(col)!)! } }))
        .rows.map((n) => n.data.id);
    expect(ids('>25 & <40')).toEqual([1]);
    expect(ids('>=25&<=31')).toEqual([1, 2]);
    expect(ids('<30 | >35')).toEqual([2, 4]);
    expect(ids('<26 | >30 & <35')).toEqual([1, 2]); // & binds first
    expect(ids('^a | ^d', 'name')).toEqual([1, 4]);
    expect(ids('a&b', 'name')).toEqual([]); // no spaces: searched as typed
    expect(parseFilterText('>1 & ', cols.get('age')!)).toEqual({ op: 'gt', value: '1' });
  });

  it('computes totals from filtered rows', () => {
    const { model, input } = setup();
    expect(model.compute(input()).totals.age).toBe(96);
    expect(model.compute(input({ quickFilter: 'team' })).totals.age).toBe(0);
  });

  it('groups rows with aggregates', () => {
    const { model, input } = setup();
    const r = model.compute(input({ groupBy: ['team'] }));
    const groups = r.rows.filter((n) => n.group);
    expect(groups.map((g) => g.group!.key)).toEqual(['A', 'B']);
    expect(groups.map((g) => g.group!.aggregates.age)).toEqual([31, 65]);
    expect(r.rows).toHaveLength(6);
    groups[0].expanded = false;
    expect(model.compute(input({ groupBy: ['team'] })).rows).toHaveLength(4);
  });

  it('filters groups by their aggregates with groupAggFiltering', () => {
    const { model, input, cols } = setup();
    const age = (text: string) => parseFilterText(text, cols.get('age')!)!;
    const keys = (r: { rows: Array<{ group?: { key: unknown } }> }) =>
      r.rows.filter((n) => n.group).map((n) => n.group!.key);

    // A sums to 31, B to 65: the filter tests the sums, and the rows of B all stay
    const r = model.compute(
      input({ groupBy: ['team'], groupAggFiltering: true, filter: { age: age('>40 & <100') } }),
    );
    expect(keys(r)).toEqual(['B']);
    expect(r.rows.map((n) => n.group?.key ?? n.data.id)).toEqual(['B', 2, 4]);
    expect(r.totals.age).toBe(65);

    // off: the same filter tests rows (no row is over 40)
    expect(
      model.compute(input({ groupBy: ['team'], filter: { age: age('>40 & <100') } })).rows,
    ).toHaveLength(0);

    // other filters still test rows first (WHERE), then the sums of what is left (HAVING)
    const name = parseFilterText('!o', cols.get('name')!)!; // drops bob
    const w = model.compute(
      input({ groupBy: ['team'], groupAggFiltering: true, filter: { name, age: age('>35') } }),
    );
    expect(w.rows.map((n) => n.group?.key ?? n.data.id)).toEqual(['B', 4]);
    expect(w.rows[0].group!.aggregates.age).toBe(40);
  });

  it('tests nested groups bottom-up so parents sum what is shown', () => {
    const { model, input, cols } = setup();
    const r = model.compute(
      input({
        groupBy: ['team', 'name'],
        groupAggFiltering: true,
        filter: { age: parseFilterText('>30', cols.get('age')!)! },
      }),
    );
    expect(r.rows.map((n) => n.group?.key ?? n.data.id)).toEqual(['A', 'Ann', 1, 'B', 'Dee', 4]);
    expect(r.rows[0].group!.aggregates.age).toBe(31);
    expect(r.rows[3].group!.aggregates.age).toBe(40);
  });

  it('keeps only the groups groupFilter accepts', () => {
    const { model, input } = setup();
    const seen: number[] = [];
    const r = model.compute(
      input({
        groupBy: ['team'],
        groupFilter: (g, level) => {
          seen.push(level);
          return (g.aggregates.age as number) > 50 && g.leafCount === 2;
        },
      }),
    );
    expect(r.rows.map((n) => n.group?.key ?? n.data.id)).toEqual(['B', 2, 4]);
    expect(seen).toEqual([0, 0]);
  });

  it('builds tree data from nested children and keeps matching branches when filtering', () => {
    const rows: P[] = [
      {
        id: 1,
        name: 'root',
        team: 'A',
        age: 1,
        children: [{ id: 2, name: 'leaf', team: 'A', age: 2 }],
      },
      { id: 3, name: 'other', team: 'B', age: 3 },
    ];
    const { model, input } = setup(rows, { defaultExpanded: false });
    expect(model.compute(input()).rows.map((n) => n.data.id)).toEqual([1, 3]);
    const f = model.compute(input({ quickFilter: 'leaf' }));
    expect(f.rows.map((n) => n.data.id)).toEqual([1, 2]);
  });
});

describe('RowModel change tracking', () => {
  it('tracks changed rows and goes back to normal when values are restored', () => {
    const { model, cols } = setup();
    const node = model.get('1')!;
    const name = cols.get('name')!;
    model.setValue(node, name, 'Anna');
    expect(node.state).toBe('changed');
    expect(model.getChanges().changed).toHaveLength(1);
    model.setValue(node, name, 'Ann');
    expect(node.state).toBe('normal');
    expect(model.hasChanges()).toBe(false);
  });

  it('removes added rows on delete and marks others deleted', () => {
    const { model } = setup();
    const [added] = model.add([{ id: 9, name: 'New', team: 'C', age: 1 }]);
    const { marked, removed } = model.markDeleted([added, model.get('2')!]);
    expect(removed.map((r) => r.node.id)).toEqual(['9']);
    expect(marked.map((n) => n.id)).toEqual(['2']);
    expect(model.getSaveData().map((r) => r._status)).toEqual(['D']);
  });

  it('commits and reverts', () => {
    const { model, cols } = setup();
    model.setValue(model.get('1')!, cols.get('name')!, 'X');
    model.add([{ id: 9, name: 'New', team: 'C', age: 1 }]);
    model.markDeleted([model.get('2')!]);
    model.revert();
    expect(model.getData().map((r) => r.name)).toEqual(['Ann', 'bob', 'Cid', 'Dee']);
    expect(model.hasChanges()).toBe(false);

    model.markDeleted([model.get('2')!]);
    model.commit();
    expect(model.getData().map((r) => r.id)).toEqual([1, 3, 4]);
  });
});
