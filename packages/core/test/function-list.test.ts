import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { functionNames } from '../src/formula/functions';
import { excelFunctionName, NATIVE, PREFIXED } from '../src/export/excelFormula';

/**
 * Item 108: the Formulas guide (apps/storybook/src/spreadsheet/formulas.mdx) lists every
 * supported function by group, and that list, the engine and the Excel writer agree. A function added to one of them and not the others fails here.
 */

const guide = readFileSync(
  resolve(__dirname, '../../../apps/storybook/src/spreadsheet/formulas.mdx'),
  'utf8',
);
const section = guide.slice(
  guide.indexOf('## Function reference'),
  guide.indexOf('\n## ', guide.indexOf('## Function reference') + 3),
);

/** The function names a piece of the docs names in code spans: `SUM`, `ROUND(x, …)`. */
const namesIn = (md: string): string[] =>
  [...md.matchAll(/`([A-Z][A-Z0-9.]*)(?:\(|`)/g)].map((m) => m[1]);

/** Group → names, from the table of the Function reference. */
const groups = new Map<string, string[]>(
  section
    .split('\n')
    .filter((l) => /^\| \S/.test(l) && !l.startsWith('| Group'))
    .map((l) => {
      const [, group, fns] = l.split('|').map((c) => c.trim());
      return [group, namesIn(fns)];
    }),
);
const listed = new Set([...groups.values()].flat());

const notWritten = (() => {
  const at = section.indexOf('**Not written to Excel:**');
  return new Set(at < 0 ? [] : namesIn(section.slice(at).split('. ')[0]));
})();

describe('the list of functions (item 108)', () => {
  const engine = functionNames();

  it('the guide groups every function the engine has, and no other', () => {
    expect(groups.size).toBeGreaterThanOrEqual(10);
    expect(engine.filter((n) => !listed.has(n))).toEqual([]);
    expect([...listed].filter((n) => !engine.includes(n))).toEqual([]);
  });

  it('lists each function in one group only', () => {
    const seen = new Map<string, string>();
    const twice: string[] = [];
    for (const [group, names] of groups)
      for (const n of new Set(names)) {
        if (seen.has(n)) twice.push(`${n}: ${seen.get(n)} and ${group}`);
        seen.set(n, group);
      }
    expect(twice).toEqual([]);
  });

  it('the Excel writer writes every function but the ones the guide says it does not', () => {
    expect(notWritten.size).toBeGreaterThan(0);
    expect(engine.filter((n) => !excelFunctionName(n)).sort()).toEqual([...notWritten].sort());
  });

  it('the Excel writer knows no function the engine lacks', () => {
    expect([...NATIVE, ...PREFIXED].filter((n) => !engine.includes(n))).toEqual([]);
  });

  it('gives newer functions their _xlfn. prefix and the older ones none', () => {
    expect(excelFunctionName('SUM')).toBe('SUM');
    expect(excelFunctionName('offset')).toBe('OFFSET');
    expect(excelFunctionName('TAKE')).toBe('_xlfn.TAKE');
    expect(excelFunctionName('LAMBDA')).toBe('_xlfn.LAMBDA');
    expect(excelFunctionName('SORT')).toBe('_xlfn._xlws.SORT');
    expect(excelFunctionName('CONCATENATE')).toBe('_xlfn.CONCAT');
    expect(excelFunctionName('COALESCE')).toBeNull();
    for (const n of PREFIXED) expect(NATIVE.has(n), n).toBe(false);
  });
});
