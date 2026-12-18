// @vitest-environment node
import { describe, expect, it } from 'vitest';

describe('on the server', () => {
  it('imports on Node without a DOM, with its translations', async () => {
    expect(typeof document).toBe('undefined');
    const core = await import('../src');
    expect(typeof core.createGrid).toBe('function');
    const vi = await import('../src/locales/vi');
    expect(Object.keys(vi.vi).length).toBeGreaterThan(50);
    // the first import transforms the whole source: over 5 s while the other files run
  }, 30_000);

  it('keeps the parts that need no DOM usable there', async () => {
    const { aggregates, formulaFunctionNames, DEFAULT_LOCALE_TEXT } = await import('../src');
    expect(aggregates.sum([1, 2, 3] as never, {} as never)).toBe(6);
    expect(formulaFunctionNames()).toContain('SUM');
    expect(DEFAULT_LOCALE_TEXT.noRows).toBeTruthy();
  });
});
