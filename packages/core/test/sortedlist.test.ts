import { expect, it } from 'vitest';
import { rebuild, replace } from '../src/model/rowPipeline/sortedList';

it('replace gives the list rebuild gives, in place when as many come as go', () => {
  let seed = 11;
  const int = (n: number) => Math.floor(((seed = (seed * 16807) % 2147483647) / 2147483647) * n);
  for (let round = 0; round < 3000; round++) {
    const list = Array.from({ length: int(14) }, (_, i) => i);
    const drop = list.filter(() => int(3) === 0);
    const count = int(4) ? drop.length : int(5);
    const add = Array.from({ length: count }, (_, i) => ({ at: int(list.length + 1), value: i }))
      .sort((a, b) => a.at - b.at)
      .map((x, i) => ({ at: x.at, value: 100 + i }));
    const expected = rebuild(list.slice(), drop, add);
    const own = list.slice();
    const got = replace(own, drop, add);
    expect(got, JSON.stringify({ list, drop, add })).toEqual(expected);
    expect(got === own).toBe(drop.length === add.length);
  }
});
