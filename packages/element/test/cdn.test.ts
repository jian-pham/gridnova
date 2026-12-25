import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('gridnova/style.css', () => ({ default: '.gn-grid{--gn-test:1}' }));
vi.mock('gridnova-charts/style.css', () => ({ default: '.gn-chart{--gn-test:2}' }));

afterEach(() => {
  document.head.querySelectorAll('[data-gridnova]').forEach((n) => n.remove());
});

describe('global (CDN) build entry', () => {
  it('adds the CSS once, first in <head>, and registers <gridnova-grid> and <gridnova-chart>', async () => {
    const other = document.createElement('style');
    document.head.appendChild(other);
    const mod = await import('../src/cdn');
    const styles = document.head.querySelectorAll('style[data-gridnova]');
    expect(styles.length).toBe(1);
    expect(styles[0].textContent).toBe('.gn-grid{--gn-test:1}\n.gn-chart{--gn-test:2}');
    expect(document.head.firstElementChild).toBe(styles[0]);
    expect(customElements.get('gridnova-grid')).toBeDefined();
    expect(customElements.get('gridnova-chart')).toBeDefined();
    mod.injectStyles();
    expect(document.head.querySelectorAll('[data-gridnova]').length).toBe(1);
    // the core API comes with it, as on window.GridNova
    expect(typeof mod.createGrid).toBe('function');
    expect(typeof mod.GridNovaElement).toBe('function');
    expect(typeof mod.createChart).toBe('function');
    expect(typeof mod.GridNovaChartElement).toBe('function');
    other.remove();
  });

  it('gives the <style> a nonce for a strict Content Security Policy', async () => {
    const { injectStyles } = await import('../src/cdn');
    document.head.querySelectorAll('[data-gridnova]').forEach((n) => n.remove());
    injectStyles(document, 'abc123');
    const style = document.head.querySelector<HTMLStyleElement>('style[data-gridnova]')!;
    expect(style.nonce).toBe('abc123');
  });

  it('skips the CSS when the page marks its own link with data-gridnova', async () => {
    const link = document.createElement('link');
    link.setAttribute('data-gridnova', '');
    document.head.appendChild(link);
    const { injectStyles } = await import('../src/cdn');
    injectStyles();
    expect(document.head.querySelectorAll('style[data-gridnova]').length).toBe(0);
  });
});
