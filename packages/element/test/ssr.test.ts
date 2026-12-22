// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';

vi.mock('gridnova/style.css', () => ({ default: '.gn-grid{}' }));

describe('on the server', () => {
  it('imports and registers without a DOM (no HTMLElement, no customElements)', async () => {
    expect(typeof HTMLElement).toBe('undefined');
    const mod = await import('../src/index');
    expect(mod.define()).toBe(mod.GridNovaElement);
    expect(mod.defineChart()).toBe(mod.GridNovaChartElement);
    await import('../src/define');
    // the CDN entry adds no CSS where there is no document
    const cdn = await import('../src/cdn');
    expect(() => cdn.injectStyles()).not.toThrow();
  });
});
