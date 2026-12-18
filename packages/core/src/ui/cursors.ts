/**
 * The cursors over the parts whose click selects a whole column, row or every cell: Excel's
 * solid arrows, filled with the theme's accent and edged in white. A cursor image cannot read a
 * CSS variable, so the grid draws them with the accent it finds and puts them in
 * `--gn-cursor-accent-*`; the stylesheet's `--gn-cursor-select-*` use those, and a page that sets
 * `--gn-cursor-select-*` itself still wins.
 */

/** Excel's down arrow in a 16 px box: a short shaft and a wide head, the tip at (8, 14.5). */
const ARROW = 'M6.5 1.5h3v6h3.5L8 14.5 3 7.5h3.5z';

const CURSORS = {
  column: { rotate: 0, hot: '8 14', fallback: 's-resize' },
  row: { rotate: -90, hot: '14 8', fallback: 'e-resize' },
  all: { rotate: -45, hot: '12 12', fallback: 'pointer' },
} as const;

/** The CSS `cursor` values for an accent color (any CSS color the SVG accepts). */
export function selectionCursors(color: string): Record<keyof typeof CURSORS, string> {
  const out = {} as Record<keyof typeof CURSORS, string>;
  for (const [name, c] of Object.entries(CURSORS) as [
    keyof typeof CURSORS,
    (typeof CURSORS)[keyof typeof CURSORS],
  ][]) {
    const turn = c.rotate ? ` transform="rotate(${c.rotate} 8 8)"` : '';
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16">` +
      `<path d="${ARROW}"${turn} fill="${color}" stroke="white" stroke-width="1.2" stroke-linejoin="round" paint-order="stroke"/></svg>`;
    out[name] = `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${c.hot}, ${c.fallback}`;
  }
  return out;
}

const drawn = new WeakMap<HTMLElement, string>();

/**
 * Draws the cursors in the accent `root` has now. Cheap when the accent did not change, so it
 * runs each time the pointer comes over the grid: a theme switched by the page is picked up.
 */
export function updateSelectionCursors(root: HTMLElement): void {
  if (typeof getComputedStyle !== 'function') return;
  const accent = getComputedStyle(root).getPropertyValue('--gn-accent').trim();
  // a color the SVG could not take (a var() left unresolved, a typo) keeps the stylesheet's
  if (!accent || /[<>"]|var\(/.test(accent) || drawn.get(root) === accent) return;
  drawn.set(root, accent);
  const cursors = selectionCursors(accent);
  for (const name of Object.keys(cursors) as (keyof typeof cursors)[]) {
    root.style.setProperty(`--gn-cursor-accent-${name}`, cursors[name]);
  }
}
