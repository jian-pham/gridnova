// Colours an app gives (a bar's, an event's, a cell's fill): the text colour that reads on them.

/** The red, green and blue of an opaque hex or `rgb()` colour; null for any other. */
export function rgbOf(color: string): number[] | null {
  const c = color.trim().toLowerCase();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(c);
  if (hex) {
    const h = hex[1].length === 3 ? [...hex[1]].map((d) => d + d).join('') : hex[1];
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  }
  const fn = /^rgb\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)\s*\)$/.exec(c);
  return fn ? [fn[1], fn[2], fn[3]].map(Number) : null;
}

/**
 * The text colour for a cell's fill. Null when the fill lets the theme's background through
 * (alpha) or cannot be read: the theme's text colour stays.
 */
export function textOnFill(fill: string): string | null {
  return rgbOf(fill) && textOn(fill);
}

/**
 * The text colour that reads best on a bar of a row's own colour: near white or near black,
 * by the colour's luminance (WCAG). Null for a colour this cannot read (a name, `var()`):
 * the theme's text colour stays.
 */
export function textOn(color: string): string | null {
  const c = color.trim().toLowerCase();
  let rgb: number[] | null = null;
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(c);
  if (hex) {
    const h = hex[1].length === 3 ? [...hex[1]].map((d) => d + d).join('') : hex[1];
    rgb = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  } else {
    const fn = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/.exec(c);
    if (fn) rgb = [fn[1], fn[2], fn[3]].map(Number);
  }
  if (!rgb) return null;
  const [r, g, b] = rgb.map((v) => {
    const s = Math.min(255, v) / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  // contrast with white (1.05 / (L + 0.05)) against contrast with #111 ((L + 0.05) / 0.0556)
  return 1.05 / (lum + 0.05) >= (lum + 0.05) / 0.0556 ? '#fff' : '#111';
}
