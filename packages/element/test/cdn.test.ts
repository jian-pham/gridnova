import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('gridnova/style.css', () => ({ default: '.gn-grid{--gn-test:1}' }));

afterEach(() => {
  document.head.querySelectorAll('[data-gridnova]').forEach((n) => n.remove());
});

describe('global (CDN) build entry', () => {
  it('adds the CSS once, first in <head>, and registers <gridnova-grid>', async () => {
    const other = document.createElement('style');
    document.head.appendChild(other);
    const mod = await import('../src/cdn');
    const styles = document.head.querySelectorAll('style[data-gridnova]');
    expect(styles.length).toBe(1);
    expect(styles[0].textContent).toBe('.gn-grid{--gn-test:1}');
    expect(document.head.firstElementChild).toBe(styles[0]);
    expect(customElements.get('gridnova-grid')).toBeDefined();
    mod.injectStyles();
    expect(document.head.querySelectorAll('[data-gridnova]').length).toBe(1);
    // the core API comes with it, as on window.GridNova
    expect(typeof mod.createGrid).toBe('function');
    expect(typeof mod.GridNovaElement).toBe('function');
    other.remove();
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
