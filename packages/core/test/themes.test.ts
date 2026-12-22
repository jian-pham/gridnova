import { readFileSync } from 'node:fs';
import { URL as NodeURL, fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// The theme presets (src/styles/themes/*.css, `gridnova/themes/<name>.css`). The browser tests
// (apps/e2e a11y.spec) run axe over every preset; these check the files themselves: scoped to
// their class, complete (no default colour leaks through), and text colours that keep 4.5:1.

const read = (path: string) =>
  // Node's URL: jsdom's own does not pass fileURLToPath
  readFileSync(fileURLToPath(new NodeURL(path, import.meta.url)), 'utf8');

const PRESETS = ['ledger', 'paper', 'ticker'];

/** The custom properties declared in the first block whose selector matches. */
function block(css: string, selector: RegExp): Map<string, string> {
  const out = new Map<string, string>();
  const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const m of plain.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!selector.test(m[1].trim())) continue;
    for (const d of m[2].matchAll(/(--gn-[a-z0-9-]+)\s*:\s*([^;]+);/g))
      out.set(d[1], d[2].trim().replace(/\s+/g, ' '));
    return out;
  }
  return out;
}

/** Every selector of the file (outside comments), media queries looked into. */
function selectors(css: string): string[] {
  const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
  return [...plain.matchAll(/([^{}]+)\{[^{}]*\}/g)]
    .map((m) => m[1].replace(/^[\s\S]*\{/, '').trim())
    .filter((s) => !s.startsWith('@'));
}

type RGBA = [number, number, number, number];

function parse(c: string): RGBA {
  const hex = /^#([0-9a-f]{6})$/i.exec(c);
  if (hex) {
    const n = parseInt(hex[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 1];
  }
  const rgba = /^rgba?\(([^)]+)\)$/.exec(c);
  if (rgba) {
    const [r, g, b, a = 1] = rgba[1].split(',').map(Number);
    return [r, g, b, a];
  }
  throw new Error(`not a colour: ${c}`);
}

/** `top` laid over the opaque `under`. */
function over(top: RGBA, under: RGBA): RGBA {
  const a = top[3];
  return [0, 1, 2].map((i) => top[i] * a + under[i] * (1 - a)).concat(1) as RGBA;
}

function luminance([r, g, b]: RGBA): number {
  const lin = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrast(a: RGBA, b: RGBA): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Lowest contrast of every text colour over every background a cell or bar can have. */
function worstText(t: Map<string, string>): { ratio: number; pair: string } {
  const bg = parse(t.get('--gn-bg')!);
  const surfaces = ['--gn-bg', '--gn-bg-alt', '--gn-header-bg', '--gn-footer-bg', '--gn-pinned-bg']
    .concat(['--gn-group-bg'])
    .map((k) => [k, parse(t.get(k)!)] as const);
  // tints laid over the plain background: a selected row, a range, a hovered row
  const tints = ['--gn-selected', '--gn-accent-soft', '--gn-hover'].map(
    (k) => [`${k} over --gn-bg`, over(parse(t.get(k)!), bg)] as const,
  );
  let worst = { ratio: Infinity, pair: '' };
  for (const fg of ['--gn-fg', '--gn-fg-muted', '--gn-fg-subtle', '--gn-header-fg']) {
    for (const [name, surface] of [...surfaces, ...tints]) {
      const ratio = contrast(parse(t.get(fg)!), surface);
      if (ratio < worst.ratio) worst = { ratio, pair: `${fg} on ${name}` };
    }
  }
  return worst;
}

const base = read('../src/styles/gridnova.css');
/** The colour tokens the default theme sets: a preset must set each, light and dark. */
const COLOR_TOKENS = [...block(base, /^\.gn-theme-dark$/).keys()].filter(
  (k) => !k.startsWith('--gn-note-'),
);
const CHART_TOKENS = Array.from({ length: 8 }, (_, i) => `--gn-chart-${i + 1}`);

describe.each(PRESETS)('theme preset %s', (name) => {
  const css = read(`../src/styles/themes/${name}.css`);
  const cls = `gn-theme-${name}`;
  const light = block(
    css,
    new RegExp(`^:is\\(\\.gn-root, \\.gn-chart-inline, \\.gn-kanban\\)\\.${cls}$`),
  );
  const dark = new Map([
    ...light,
    ...block(
      css,
      new RegExp(
        `^:is\\(\\.gn-root, \\.gn-chart-inline, \\.gn-kanban\\)\\.${cls}\\.gn-theme-dark$`,
      ),
    ),
  ]);

  it('scopes every rule to its class, so loading the file leaves other grids alone', () => {
    const all = selectors(css);
    expect(all.length).toBeGreaterThan(2);
    for (const s of all) for (const part of s.split(/,(?![^(]*\))/)) expect(part).toContain(cls);
  });

  it('sets every colour token and the chart slots, light and dark', () => {
    expect(COLOR_TOKENS.length).toBeGreaterThan(25);
    for (const k of [...COLOR_TOKENS, ...CHART_TOKENS, '--gn-font', '--gn-radius']) {
      expect(light.has(k), `${k} (light)`).toBe(true);
    }
    const ownDark = block(
      css,
      new RegExp(
        `^:is\\(\\.gn-root, \\.gn-chart-inline, \\.gn-kanban\\)\\.${cls}\\.gn-theme-dark$`,
      ),
    );
    for (const k of [...COLOR_TOKENS, ...CHART_TOKENS]) {
      // the editor ring is a mix of the accent and the background: the same formula may stay
      if (k === '--gn-editor-ring' || k === '--gn-focus-border') continue;
      expect(ownDark.has(k), `${k} (dark)`).toBe(true);
    }
  });

  it.each([
    ['light', light],
    ['dark', dark],
  ] as const)('keeps 4.5:1 for text in %s', (_mode, t) => {
    const worst = worstText(t);
    expect(worst.ratio, worst.pair).toBeGreaterThanOrEqual(4.5);
    const bg = parse(t.get('--gn-bg')!);
    const accent = parse(t.get('--gn-accent')!);
    // the accent as text (links, active toggles) and text on the accent (buttons)
    expect(contrast(accent, bg)).toBeGreaterThanOrEqual(4.5);
    // ... also on its own tint, over every surface (the active side panel tab, toggles)
    for (const k of ['--gn-bg', '--gn-bg-alt', '--gn-header-bg', '--gn-footer-bg']) {
      const tinted = over(parse(t.get('--gn-accent-soft')!), parse(t.get(k)!));
      expect(
        contrast(accent, tinted),
        `--gn-accent on --gn-accent-soft over ${k}`,
      ).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast(parse(t.get('--gn-accent-fg')!), accent)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(parse(t.get('--gn-invalid')!), bg)).toBeGreaterThanOrEqual(4.5);
    expect(
      contrast(parse(t.get('--gn-tooltip-fg')!), parse(t.get('--gn-tooltip-bg')!)),
    ).toBeGreaterThanOrEqual(4.5);
  });

  it('lets the chart slots stand apart from the background (3:1, non-text contrast)', () => {
    for (const t of [light, dark]) {
      const bg = parse(t.get('--gn-bg')!);
      for (const k of CHART_TOKENS)
        expect(contrast(parse(t.get(k)!), bg), k).toBeGreaterThanOrEqual(3);
    }
  });
});

describe('theme presets in the package', () => {
  it('each has its own entry point', () => {
    const pkg = JSON.parse(read('../package.json')) as { exports: Record<string, unknown> };
    for (const name of PRESETS)
      expect(pkg.exports[`./themes/${name}.css`]).toBe(`./dist/themes/${name}.css`);
  });
});
