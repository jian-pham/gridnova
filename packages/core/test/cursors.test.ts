import { afterEach, describe, expect, it } from 'vitest';
import { selectionCursors, updateSelectionCursors } from '../src/ui/cursors';

describe('selection cursors', () => {
  let root: HTMLElement | undefined;
  afterEach(() => root?.remove());

  it('fills Excel arrows with the given color and puts the hot spot on the tip', () => {
    const c = selectionCursors('#988149');
    expect(decodeURIComponent(c.column)).toContain('fill="#988149"');
    expect(c.column).toMatch(/^url\(".*"\) 8 14, s-resize$/);
    expect(c.row).toMatch(/\) 14 8, e-resize$/);
    expect(decodeURIComponent(c.row)).toContain('rotate(-90 8 8)');
    expect(c.all).toMatch(/\) 12 12, pointer$/);
  });

  it('draws them in the accent of the grid, and again when the accent changes', () => {
    root = document.createElement('div');
    document.body.appendChild(root);
    root.style.setProperty('--gn-accent', '#988149');
    updateSelectionCursors(root);
    const first = root.style.getPropertyValue('--gn-cursor-accent-column');
    expect(decodeURIComponent(first)).toContain('#988149');
    root.style.setProperty('--gn-accent', 'rgb(15, 118, 110)');
    updateSelectionCursors(root);
    expect(decodeURIComponent(root.style.getPropertyValue('--gn-cursor-accent-row'))).toContain(
      'rgb(15, 118, 110)',
    );
  });

  it('keeps the stylesheet cursors for an accent it cannot draw', () => {
    root = document.createElement('div');
    document.body.appendChild(root);
    root.style.setProperty('--gn-accent', 'var(--brand)');
    updateSelectionCursors(root);
    expect(root.style.getPropertyValue('--gn-cursor-accent-column')).toBe('');
  });
});
