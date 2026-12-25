// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';

vi.mock('gridnova/style.css', () => ({ default: '.gn-grid{}' }));
vi.mock('gridnova-charts/style.css', () => ({ default: '.gn-chart{}' }));

describe('on the server', () => {
  it('imports and registers without a DOM (no HTMLElement, no customElements)', async () => {
    expect(typeof HTMLElement).toBe('undefined');
    const mod = await import('../src/index');
    expect(mod.define()).toBe(mod.GridNovaElement);
    const chart = await import('../src/chart');
    expect(chart.defineChart()).toBe(chart.GridNovaChartElement);
    await import('../src/define');
    await import('../src/define-chart');
    // the CDN entry adds no CSS where there is no document
    const cdn = await import('../src/cdn');
    expect(() => cdn.injectStyles()).not.toThrow();
  });
});
