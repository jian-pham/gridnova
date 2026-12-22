import type { CellFormat, RichTextRun } from '../types';
import { cleanRuns, hasLook, RUN_KEYS, runLook, sameLook, type RunLook } from '../utils/richText';

/**
 * Formatted copy and paste: the `text/html` a copy puts beside the tab-separated text, and the
 * formats read back from the `text/html` of Excel, LibreOffice Calc, Google Sheets or another
 * grid. Values always come from the text; the HTML only adds formats.
 */

/** A cell of a copied range, as `toClipboardHtml` writes it. */
export interface ClipboardHtmlCell {
  /** The text the cell copies as (the same as in the tab-separated text). */
  text: string;
  /** The cell's look (font, colors, borders, alignment), written as inline styles. */
  format?: CellFormat | null;
  /** The number Excel should store (`x:num`): set for numbers and dates (as serials). */
  num?: number;
  /** Columns a merged area starting here covers (`colspan`); 1 or absent for one. */
  colSpan?: number;
  /** Rows a merged area starting here covers (`rowspan`); 1 or absent for one. */
  rowSpan?: number;
  /** Under a merged area whose first cell is in the copy: no `<td>` of its own. */
  covered?: boolean;
  /** A rich text value's runs: written as spans, whose texts joined are `text`. */
  runs?: RichTextRun[];
}

/** A piece of a pasted cell's text with the look the HTML gives it (`alignRuns` places it). */
export interface ClipboardRun {
  text: string;
  look: RunLook;
}

/** What `parseClipboardHtml` reads. Rows and columns are those of the tab-separated text. */
export interface ClipboardHtml {
  /** The cells' texts, merged areas spread out as the text has them (blank under the area). */
  texts: string[][];
  /** The cells' formats, null for a cell without one. */
  formats: (CellFormat | null)[][];
  /** Merged areas (`colspan` / `rowspan`), by position in the copy. */
  merges: Array<{ row: number; col: number; rowSpan: number; colSpan: number }>;
  /**
   * The pieces of the cells formatted in part (`<b>` round a word, Excel's `<font class>`),
   * null for a cell whose text has one look. Their texts are the HTML's: `alignRuns` lays
   * them over the pasted text.
   */
  runs: (ClipboardRun[] | null)[][];
}

// ------------------------------------------------------------------ copy

const esc = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** A value put into a CSS declaration: nothing that ends it or opens a block. */
const cssValue = (s: string): string => s.replace(/[;{}<>]/g, '');

/** A CSS string (`"…"`) with its quotes and backslashes escaped. */
const cssString = (s: string): string => `"${s.replace(/[\\"]/g, (c) => `\\${c}`)}"`;

/** The inline style of a copied cell: the CSS Excel, Calc and Sheets read. */
function cellStyle(f: CellFormat | null | undefined): string {
  if (!f) return '';
  const out: string[] = [];
  if (f.bold) out.push('font-weight:700');
  if (f.italic) out.push('font-style:italic');
  if (f.underline) out.push('text-decoration:underline');
  if (f.color) out.push(`color:${cssValue(f.color)}`);
  if (f.background) out.push(`background:${cssValue(f.background)}`);
  if (f.align) out.push(`text-align:${f.align}`);
  if (f.fontFamily) out.push(`font-family:${cssString(f.fontFamily)}`);
  if (f.fontSize) out.push(`font-size:${f.fontSize}pt`);
  if (f.borderTop) out.push(`border-top:${cssValue(f.borderTop)}`);
  if (f.borderRight) out.push(`border-right:${cssValue(f.borderRight)}`);
  if (f.borderBottom) out.push(`border-bottom:${cssValue(f.borderBottom)}`);
  if (f.borderLeft) out.push(`border-left:${cssValue(f.borderLeft)}`);
  if (f.numberFormat) out.push(`mso-number-format:${cssString(f.numberFormat)}`);
  return out.join(';');
}

/** A run's look as inline CSS. */
function runStyle(r: RichTextRun): string {
  const out: string[] = [];
  if (r.bold) out.push('font-weight:700');
  if (r.italic) out.push('font-style:italic');
  const lines = [r.underline && 'underline', r.strike && 'line-through'].filter(Boolean);
  if (lines.length) out.push(`text-decoration:${lines.join(' ')}`);
  if (r.color) out.push(`color:${cssValue(r.color)}`);
  if (r.fontFamily) out.push(`font-family:${cssString(r.fontFamily)}`);
  if (r.fontSize) out.push(`font-size:${r.fontSize}pt`);
  return out.join(';');
}

const BR = '<br style="mso-data-placement:same-cell">';
const cellHtml = (s: string) => esc(s).replace(/\r\n?|\n/g, BR);

/**
 * A copied range as an HTML table, the form Excel itself puts on the clipboard: formats as
 * inline CSS, number formats as `mso-number-format`, numbers as `x:num`, merged areas as
 * `colspan` / `rowspan`. A line break inside a cell stays in that cell.
 */
export function toClipboardHtml(rows: ClipboardHtmlCell[][]): string {
  let body = '';
  for (const line of rows) {
    body += '<tr>';
    for (const c of line) {
      if (c.covered) continue;
      let attrs = '';
      if (c.colSpan && c.colSpan > 1) attrs += ` colspan="${c.colSpan}"`;
      if (c.rowSpan && c.rowSpan > 1) attrs += ` rowspan="${c.rowSpan}"`;
      const style = cellStyle(c.format);
      if (style) attrs += ` style="${esc(style)}"`;
      if (c.num !== undefined && Number.isFinite(c.num)) attrs += ` x:num="${c.num}"`;
      const runs = c.runs ? cleanRuns({ richText: c.runs }) : [];
      // rich text: a span per run with a look of its own, as Excel, Calc and Sheets read it
      const text = runs.length
        ? runs
            .map((r) =>
              hasLook(r)
                ? `<span style="${esc(runStyle(r))}">${cellHtml(r.text)}</span>`
                : cellHtml(r.text),
            )
            .join('')
        : cellHtml(c.text);
      body += `<td${attrs}>${text}</td>`;
    }
    body += '</tr>';
  }
  return (
    '<html xmlns:o="urn:schemas-microsoft-com:office:office" ' +
    'xmlns:x="urn:schemas-microsoft-com:office:excel">' +
    '<head><meta charset="utf-8"><meta name="generator" content="gridnova"></head>' +
    `<body><table border="0" cellpadding="0" cellspacing="0" style="border-collapse:collapse">${body}</table></body></html>`
  );
}

// ------------------------------------------------------------------ paste

/** Longest HTML read for formats; a larger paste goes in as text only. */
const MAX_HTML = 8_000_000;

type Decls = Map<string, string>;

/** Splits a declaration block, keeping `;` inside quotes (`mso-number-format:"0\;0"`). */
function parseDecls(text: string, into: Decls = new Map()): Decls {
  const parts: string[] = [];
  let cur = '';
  let quote = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '\\' && i + 1 < text.length) {
      cur += ch + text[++i];
      continue;
    }
    if (quote) {
      if (ch === quote) quote = '';
    } else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === ';') {
      parts.push(cur);
      cur = '';
      continue;
    }
    cur += ch;
  }
  parts.push(cur);
  for (const part of parts) {
    const at = part.indexOf(':');
    if (at < 0) continue;
    const name = part.slice(0, at).trim().toLowerCase();
    const value = part
      .slice(at + 1)
      .replace(/!important\s*$/i, '')
      .trim();
    if (!name || !value) continue;
    if (name === 'border') {
      for (const side of SIDES) into.set(`border-${side}`, value);
    } else if (name === 'background') {
      const color = value.split(/\s+(?![^(]*\))/).find((t) => cssColor(t));
      if (color) into.set('background-color', color);
    } else if (name === 'color' || name === 'background-color') {
      // an invalid color is dropped, as a browser drops it: the one before it stays
      if (NO_COLOR.has(value.toLowerCase()) || cssColor(value)) into.set(name, value);
    } else into.set(name, value);
  }
  return into;
}

const SIDES = ['top', 'right', 'bottom', 'left'] as const;

/** The CSS rules of `<style>` elements that say something about cells. */
interface Rules {
  /** `td`, `th`, `table`: what every cell starts with. */
  normal: Decls;
  /** `.xl65` / `td.xl65`, by class name. */
  classes: Map<string, Decls>;
}

function parseRules(sheets: string[]): Rules {
  const rules: Rules = { normal: new Map(), classes: new Map() };
  for (const sheet of sheets) {
    const css = sheet
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/<!--|-->/g, '')
      // @page { … } and other at-rules (no nested blocks in clipboard HTML)
      .replace(/@[^{;]*\{[^}]*\}/g, '');
    for (const m of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
      for (const raw of m[1].split(',')) {
        const sel = raw.trim().toLowerCase();
        if (sel === 'td' || sel === 'th' || sel === 'table') parseDecls(m[2], rules.normal);
        else {
          const cls = /^(?:td|th)?\.([\w-]+)$/.exec(sel);
          if (cls) rules.classes.set(cls[1], parseDecls(m[2], rules.classes.get(cls[1])));
        }
      }
    }
  }
  return rules;
}

const BASIC_COLORS: Record<string, string> = {
  black: '#000000',
  white: '#ffffff',
  red: '#ff0000',
  lime: '#00ff00',
  green: '#008000',
  blue: '#0000ff',
  yellow: '#ffff00',
  aqua: '#00ffff',
  cyan: '#00ffff',
  fuchsia: '#ff00ff',
  magenta: '#ff00ff',
  silver: '#c0c0c0',
  gray: '#808080',
  grey: '#808080',
  maroon: '#800000',
  olive: '#808000',
  navy: '#000080',
  purple: '#800080',
  teal: '#008080',
  orange: '#ffa500',
};

/** Colors that mean "the default" in clipboard HTML. */
const NO_COLOR = new Set([
  'auto',
  'windowtext',
  'window',
  'transparent',
  'inherit',
  'initial',
  'unset',
  'currentcolor',
  'none',
]);

/**
 * A CSS color as the grid keeps it (`#rrggbb` for hex and the basic names, `rgb()` as given),
 * or null when it is not a plain color (anything with `url(`, a variable or an unknown form).
 */
export function cssColor(value: string | null | undefined): string | null {
  if (!value) return null;
  const v = value.trim().toLowerCase();
  if (NO_COLOR.has(v)) return null;
  let m = /^#([0-9a-f]{3})$/.exec(v);
  if (m) return `#${[...m[1]].map((c) => c + c).join('')}`;
  m = /^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/.exec(v);
  if (m) return `#${m[1]}`;
  if (/^(rgba?|hsla?)\(\s*[\d.%\s,/+-]+\)$/.test(v)) return v;
  if (BASIC_COLORS[v]) return BASIC_COLORS[v];
  return /^[a-z]{3,20}$/.test(v) ? v : null;
}

/**
 * A CSS border as the grid keeps it (`1px solid #000000`), or null for none. Points (Excel's
 * `.5pt` thin, `1.0pt` medium, `1.5pt` thick) become the pixel widths the Excel export reads
 * back as the same weights.
 */
function cssBorder(value: string): string | null {
  let width = 1;
  let style = 'solid';
  let color = '#000000';
  for (const part of value
    .trim()
    .toLowerCase()
    .split(/\s+(?![^(]*\))/)) {
    const w = /^(\d*\.?\d+)(px|pt)?$/.exec(part);
    if (w) {
      const n = Number(w[1]);
      width = w[2] === 'pt' ? (n <= 0.75 ? 1 : n <= 1.25 ? 2 : 3) : Math.round(n);
    } else if (part === 'thin' || part === 'medium' || part === 'thick')
      width = { thin: 1, medium: 2, thick: 3 }[part];
    else if (/^(none|hidden|solid|dashed|dotted|double|groove|ridge|inset|outset)$/.test(part))
      style = part;
    else if (part === 'windowtext' || part === 'auto') color = '#000000';
    else {
      const c = cssColor(part);
      if (c) color = c;
    }
  }
  if (style === 'none' || style === 'hidden' || width <= 0) return null;
  return `${Math.min(width, 3)}px ${style} ${color}`;
}

const GENERIC_FONTS = new Set([
  'serif',
  'sans-serif',
  'monospace',
  'cursive',
  'fantasy',
  'system-ui',
]);

/** The first named font of a `font-family` list, without quotes; null for a generic family. */
function fontName(value: string): string | null {
  const first = value
    .split(',')[0]
    .trim()
    .replace(/^["']|["']$/g, '')
    .trim();
  if (!first || GENERIC_FONTS.has(first.toLowerCase())) return null;
  return /^[\p{L}\p{N} ._-]{1,64}$/u.test(first) ? first : null;
}

/** A `font-size` in points (px × 0.75), or null for keywords and relative sizes. */
function fontSize(value: string): number | null {
  const m = /^(\d*\.?\d+)(pt|px)$/.exec(value.trim().toLowerCase());
  if (!m) return null;
  const pt = m[2] === 'px' ? Number(m[1]) * 0.75 : Number(m[1]);
  return pt > 0 && pt < 500 ? Math.round(pt * 2) / 2 : null;
}

/** Excel's named number formats (`mso-number-format:Standard`) as format codes. */
const NAMED_FORMATS: Record<string, string> = {
  standard: '#,##0.00',
  fixed: '0.00',
  percent: '0.00%',
  scientific: '0.00E+00',
  'short date': 'm/d/yyyy',
  'medium date': 'd-mmm-yy',
  'long date': 'dddd, mmmm d, yyyy',
  'short time': 'h:mm',
  'medium time': 'h:mm AM/PM',
  'long time': 'h:mm:ss AM/PM',
};

/** Undoes CSS escapes: `\#` → `#`, `\0022 ` → `"`. */
function cssUnescape(s: string): string {
  return s.replace(/\\(?:([0-9a-f]{1,6})\s?|([\s\S]))/gi, (_, hex: string, ch: string) =>
    hex ? String.fromCodePoint(Math.min(parseInt(hex, 16), 0x10ffff)) : ch,
  );
}

/** A number format code as the grid keeps it; null for General, text (`@`) or junk. */
function numberFormat(code: string | null | undefined): string | null {
  if (!code) return null;
  const c = code.trim();
  const named = NAMED_FORMATS[c.toLowerCase()];
  if (named) return named;
  if (!c || /^general( number)?$/i.test(c) || c === '@' || /^text$/i.test(c)) return null;
  // eslint-disable-next-line no-control-regex -- control characters are refused
  return c.length > 255 || /[\u0000-\u001f<>]/.test(c) ? null : c;
}

/** The number format a cell's CSS or attributes name. */
function numberFormatOf(td: Element, decls: Decls): string | null {
  const mso = decls.get('mso-number-format');
  if (mso) {
    // a CSS string or a bare word (Standard, General); escapes as Excel writes them
    const quoted = /^(["'])([\s\S]*)\1$/.exec(mso);
    return numberFormat(cssUnescape(quoted ? quoted[2] : mso));
  }
  // LibreOffice: sdnum="1033;0;#,##0.00" (language; language; code)
  const sdnum = td.getAttribute('sdnum');
  if (sdnum) {
    const parts = sdnum.split(';');
    if (parts.length > 2) return numberFormat(parts.slice(2).join(';'));
  }
  // Google Sheets: data-sheets-numberformat='{"1":2,"2":"#,##0.00","3":1}'
  const sheets = td.getAttribute('data-sheets-numberformat');
  if (sheets) {
    try {
      const v = (JSON.parse(sheets) as Record<string, unknown>)['2'];
      if (typeof v === 'string') return numberFormat(v);
    } catch {
      // not JSON: no format
    }
  }
  return null;
}

/** True when the cell carries a number of its own (Excel, Calc, Sheets), not just text. */
function isNumberCell(td: Element): boolean {
  if (td.hasAttribute('x:num') || td.hasAttribute('sdval')) return true;
  const v = td.getAttribute('data-sheets-value');
  return !!v && /"1"\s*:\s*3\b/.test(v);
}

/** The format a set of declarations describes (the properties the grid knows, nothing else). */
function toFormat(d: Decls): CellFormat {
  const f: CellFormat = {};
  const weight = d.get('font-weight')?.toLowerCase();
  if (weight === 'bold' || weight === 'bolder' || Number(weight) >= 600) f.bold = true;
  if (/^(italic|oblique)/i.test(d.get('font-style') ?? '')) f.italic = true;
  if (/underline/i.test(d.get('text-decoration') ?? d.get('text-decoration-line') ?? ''))
    f.underline = true;
  const color = cssColor(d.get('color'));
  if (color) f.color = color;
  const background = cssColor(d.get('background-color'));
  if (background) f.background = background;
  const align = d.get('text-align')?.toLowerCase();
  if (align === 'left' || align === 'start') f.align = 'left';
  else if (align === 'center' || align === '-webkit-center' || align === 'centre')
    f.align = 'center';
  else if (align === 'right' || align === 'end') f.align = 'right';
  const font = d.get('font-family');
  const name = font && fontName(font);
  if (name) f.fontFamily = name;
  const size = d.get('font-size');
  const pt = size && fontSize(size);
  if (pt) f.fontSize = pt;
  for (const side of SIDES) {
    const b = d.get(`border-${side}`);
    const css = b && cssBorder(b);
    if (css) f[`border${side[0].toUpperCase()}${side.slice(1)}` as 'borderTop'] = css;
  }
  return f;
}

/** Properties of an element wrapped round a cell's whole text: `<b>`, `<font color>`, a span. */
function wrapperDecls(el: Element, into: Decls): void {
  const tag = el.tagName.toLowerCase();
  if (tag === 'b' || tag === 'strong') into.set('font-weight', '700');
  else if (tag === 'i' || tag === 'em') into.set('font-style', 'italic');
  else if (tag === 'u') into.set('text-decoration', 'underline');
  else if (tag === 'font') {
    const color = el.getAttribute('color');
    if (color) into.set('color', color);
    const face = el.getAttribute('face');
    if (face) into.set('font-family', face);
  }
  const style = el.getAttribute(STYLE);
  if (style) parseDecls(style, into);
}

/** A cell's text: line breaks for `<br>`, nothing from `<style>` or `<script>`. */
function textOf(node: Node): string {
  let out = '';
  for (const child of Array.from(node.childNodes)) {
    if (child.nodeType === 3) out += child.nodeValue ?? '';
    else if (child.nodeType === 1) {
      const tag = (child as Element).tagName.toLowerCase();
      if (tag === 'br') out += '\n';
      else if (tag !== 'style' && tag !== 'script' && tag !== 'template') out += textOf(child);
    }
  }
  return out;
}

/** The look a run may hold, from the declarations of the elements round its text. */
function toRunLook(d: Decls): RunLook {
  const f = toFormat(d);
  return runLook({
    bold: f.bold,
    italic: f.italic,
    underline: f.underline,
    strike: /line-through/i.test(d.get('text-decoration') ?? ''),
    color: f.color,
    fontFamily: f.fontFamily,
    fontSize: f.fontSize,
  });
}

const DECORATION = ['text-decoration', 'text-decoration-line'];

/**
 * A cell's text as pieces with the look of the elements inside the cell round them (`<b>`,
 * `<s>`, `<font class>`, a styled span): the cell's own style is not in them. Lines are
 * added up (`<u><s>` is both), as CSS draws them.
 */
function piecesOf(td: Element, rules: Rules): ClipboardRun[] {
  const out: ClipboardRun[] = [];
  const walk = (node: Node, decls: Decls) => {
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === 3) {
        const text = child.nodeValue ?? '';
        if (text) out.push({ text, look: toRunLook(decls) });
        continue;
      }
      if (child.nodeType !== 1) continue;
      const el = child as Element;
      const tag = el.tagName.toLowerCase();
      if (tag === 'br') out.push({ text: '\n', look: toRunLook(decls) });
      if (tag === 'br' || tag === 'style' || tag === 'script' || tag === 'template') continue;
      const lines = DECORATION.map((k) => decls.get(k) ?? '').join(' ');
      const own: Decls = new Map(decls);
      for (const k of DECORATION) own.delete(k);
      for (const cls of Array.from(el.classList)) {
        const d = rules.classes.get(cls.toLowerCase());
        if (d) for (const [k, v] of d) own.set(k, v);
      }
      if (tag === 's' || tag === 'strike' || tag === 'del')
        own.set('text-decoration', 'line-through');
      wrapperDecls(el, own);
      const mine = DECORATION.map((k) => own.get(k) ?? '').join(' ');
      for (const k of DECORATION) own.delete(k);
      const all = `${lines} ${mine}`.replace(/\bnone\b/g, '').trim();
      if (all) own.set('text-decoration', all);
      walk(el, own);
    }
  };
  walk(td, new Map());
  return out;
}

const isSpace = (ch: string) => /[\s\u00a0]/.test(ch);

/**
 * Lays the pieces of a pasted cell (`ClipboardHtml.runs`) over the text the cell got (from
 * the tab-separated text): the same characters in the same order, white space matched as a
 * whole run of it (the HTML may break or indent its lines). Runs of the cell's text, or null
 * when the texts differ or every character has one look.
 */
export function alignRuns(text: string, pieces: ClipboardRun[]): RichTextRun[] | null {
  const looks: (RunLook | undefined)[] = new Array(text.length);
  let p = 0;
  let inSpace = false;
  for (const piece of pieces) {
    for (const ch of piece.text) {
      if (isSpace(ch)) {
        // a run of white space in the HTML is a run of it in the text, or nothing
        if (inSpace) continue;
        inSpace = true;
        while (p < text.length && isSpace(text[p])) looks[p++] = piece.look;
        continue;
      }
      inSpace = false;
      if (text.startsWith(ch, p)) {
        for (let i = 0; i < ch.length; i++) looks[p++] = piece.look;
        continue;
      }
      // white space the HTML left out (or a line break written as a space)
      while (p < text.length && isSpace(text[p])) looks[p++] = piece.look;
      if (!text.startsWith(ch, p)) return null;
      for (let i = 0; i < ch.length; i++) looks[p++] = piece.look;
    }
  }
  // what is left of the text is white space the HTML trimmed
  for (let i = p; i < text.length; i++) if (!isSpace(text[i])) return null;
  const runs: RichTextRun[] = [];
  for (let i = 0; i < text.length; i++) {
    const look = looks[i] ?? looks[i - 1] ?? looks.find((l) => l) ?? {};
    const prev = runs[runs.length - 1];
    if (prev && sameLook(prev, look)) prev.text += text[i];
    else runs.push({ text: text[i], ...look });
  }
  if (runs.length < 2 || !runs.some(hasLook)) return null;
  return runs;
}

/** The attribute a style attribute is renamed to before parsing (see `inert`). */
const STYLE = 'data-gn-style';

/**
 * The HTML without what a Content Security Policy would weigh while parsing: `<style>` elements
 * are taken out (their CSS goes to `sheets`) and `style` attributes renamed, since WebKit checks
 * a policy without `'unsafe-inline'` against them even in a `DOMParser` document. A `<style>`
 * ends at the first `</style`, as the HTML parser ends it.
 */
function inert(html: string, sheets: string[]): string {
  return html
    .replace(/<style\b[^>]*>([\s\S]*?)(?:<\/style\s*>|$)/gi, (_, css: string) => {
      sheets.push(css);
      return '';
    })
    .replace(/(<[a-z][^>]*?\s)style(\s*=)/gi, `$1${STYLE}$2`);
}

/** Text as compared with the tab-separated text: runs of white space as one space. */
export function sameCellText(s: string): string {
  return s.replace(/[\s\u00a0]+/g, ' ').trim();
}

const FORMAT_KEYS = [
  'bold',
  'italic',
  'underline',
  'color',
  'background',
  'align',
  'fontFamily',
  'fontSize',
  'borderTop',
  'borderRight',
  'borderBottom',
  'borderLeft',
] as const;

/**
 * Reads the first table of clipboard HTML (Excel, LibreOffice Calc, Google Sheets, a browser
 * page or another grid) into texts and formats. Parsed with `DOMParser`, which runs nothing and
 * loads nothing; only text, a list of CSS properties and a few attributes are read, and the
 * values are checked (colors, borders, font names, sizes). The document's own normal cell style
 * (`td { … }`, the table's font) is not a format: only what differs from it is kept. Null when
 * there is no table or no `DOMParser`.
 */
export function parseClipboardHtml(html: string): ClipboardHtml | null {
  if (!html || html.length > MAX_HTML || typeof DOMParser === 'undefined') return null;
  let doc: Document;
  const sheets: string[] = [];
  try {
    doc = new DOMParser().parseFromString(inert(html, sheets), 'text/html');
  } catch {
    return null;
  }
  const table = doc.querySelector('table');
  if (!table) return null;
  const rules = parseRules(sheets);
  const normal = new Map(rules.normal);
  const tableStyle = table.getAttribute(STYLE);
  if (tableStyle) {
    // the table's font and color are inherited by its cells; its borders are not
    const own = parseDecls(tableStyle);
    for (const k of ['font-family', 'font-size', 'color', 'font-weight', 'font-style'])
      if (own.has(k)) normal.set(k, own.get(k)!);
  }
  const base = toFormat(normal);

  const texts: string[][] = [];
  const formats: (CellFormat | null)[][] = [];
  const runs: (ClipboardRun[] | null)[][] = [];
  const merges: ClipboardHtml['merges'] = [];
  const taken: boolean[][] = [];
  // rows of the table itself, not of a table inside one of its cells
  const rows = Array.from(table.querySelectorAll('tr')).filter(
    (tr) => tr.closest('table') === table,
  );
  rows.forEach((tr, r) => {
    texts[r] ??= [];
    formats[r] ??= [];
    taken[r] ??= [];
    let c = 0;
    for (const td of Array.from(tr.children)) {
      const tag = td.tagName.toLowerCase();
      if (tag !== 'td' && tag !== 'th') continue;
      while (taken[r][c]) c++;
      const colSpan = Math.max(1, Math.min(1000, Number(td.getAttribute('colspan')) || 1));
      const rowSpan = Math.max(1, Math.min(10000, Number(td.getAttribute('rowspan')) || 1));
      const text = textOf(td);
      const decls = new Map(normal);
      for (const cls of Array.from(td.classList)) {
        const d = rules.classes.get(cls.toLowerCase());
        if (d) for (const [k, v] of d) decls.set(k, v);
      }
      const bg = td.getAttribute('bgcolor');
      if (bg) decls.set('background-color', bg);
      const number = isNumberCell(td);
      const align = td.getAttribute('align')?.toLowerCase();
      // Excel and Calc write align=right on any number and Calc align=left on text: only a
      // centred cell (or a right-aligned text) says something
      if (align === 'center' || (align === 'right' && !number)) decls.set('text-align', align);
      const style = td.getAttribute(STYLE);
      if (style) parseDecls(style, decls);
      const whole = sameCellText(text);
      if (whole)
        for (const el of Array.from(td.querySelectorAll('*')))
          if (sameCellText(textOf(el)) === whole) wrapperDecls(el, decls);
      const f = toFormat(decls);
      // a number's right alignment (Sheets writes it as CSS) is the app's default for
      // numbers, not the user's
      if (number && f.align === 'right') delete f.align;
      for (const k of FORMAT_KEYS) if (f[k] !== undefined && f[k] === base[k]) delete f[k];
      const code = numberFormatOf(td, decls);
      if (code) f.numberFormat = code;
      // formatted in part: the pieces' looks, without what the cell or the source's normal
      // style already says
      const pieces = piecesOf(td, rules).map((x) => {
        const look: RunLook = { ...x.look };
        for (const k of RUN_KEYS) {
          const v = look[k];
          if (v === undefined) continue;
          const same = k !== 'strike' && (v === f[k] || v === base[k]);
          if (same) delete look[k];
        }
        return { text: x.text, look };
      });
      const visible = pieces.filter((x) => x.text.trim());
      const parts = visible.some((x) => !sameLook(x.look, visible[0].look)) ? pieces : null;
      for (let i = 0; i < rowSpan; i++) {
        const rr = r + i;
        texts[rr] ??= [];
        formats[rr] ??= [];
        taken[rr] ??= [];
        for (let j = 0; j < colSpan; j++) {
          taken[rr][c + j] = true;
          texts[rr][c + j] = i || j ? '' : text;
          formats[rr][c + j] = Object.keys(f).length ? { ...f } : null;
          (runs[rr] ??= [])[c + j] = i || j ? null : parts;
        }
      }
      if (colSpan > 1 || rowSpan > 1) merges.push({ row: r, col: c, rowSpan, colSpan });
      c += colSpan;
    }
  });
  // holes left by short rows read blank
  const width = Math.max(0, ...texts.map((t) => t.length));
  for (let r = 0; r < texts.length; r++)
    for (let c = 0; c < width; c++) {
      texts[r][c] ??= '';
      formats[r][c] ??= null;
      (runs[r] ??= [])[c] ??= null;
    }
  return { texts, formats, merges, runs };
}

/**
 * True when the HTML's cells hold the same texts as the tab-separated rows (white space aside),
 * so its formats belong to them. Blank rows at the end of either do not count.
 */
export function matchesText(html: ClipboardHtml, data: string[][]): boolean {
  const trim = (rows: string[][]) => {
    let n = rows.length;
    while (n && rows[n - 1].every((t) => !sameCellText(t))) n--;
    return n;
  };
  const n = trim(data);
  if (n === 0 || n !== trim(html.texts)) return false;
  for (let r = 0; r < n; r++) {
    const a = data[r];
    const b = html.texts[r];
    for (let c = 0; c < Math.max(a.length, b.length); c++)
      if (sameCellText(a[c] ?? '') !== sameCellText(b[c] ?? '')) return false;
  }
  return true;
}
