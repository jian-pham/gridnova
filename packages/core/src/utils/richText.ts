/**
 * Rich text values (`{ richText: runs }`): reading their text, checking and tidying their runs,
 * and keeping the runs through an edit of the text. Shared by the cells, the exports, the
 * clipboard and the Excel reader, so they agree on what a run may hold.
 */
import type { RichText, RichTextRun } from '../types/cells';

/** The look keys of a run, in the order they are compared and written. */
export const RUN_KEYS = [
  'bold',
  'italic',
  'underline',
  'strike',
  'color',
  'fontFamily',
  'fontSize',
] as const;

export type RunLook = Omit<RichTextRun, 'text'>;

/** True for a rich text value: an object with a `richText` array. */
export function isRichText(v: unknown): v is RichText {
  return !!v && typeof v === 'object' && Array.isArray((v as { richText?: unknown }).richText);
}

/** The text of a rich text value (its runs' texts joined); '' for a broken run list. */
export function richTextString(v: RichText): string {
  let out = '';
  for (const r of v.richText) if (r && typeof r.text === 'string') out += r.text;
  return out;
}

/** A value as plain data: a rich text value's text, anything else as it is. */
export function plainValue<V>(v: V): V | string {
  return isRichText(v) ? richTextString(v) : v;
}

/** A color a run may hold: hex, `rgb()` / `hsl()` with numbers only, or a plain name. */
export function runColor(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  const s = v.trim().toLowerCase();
  if (/^#[0-9a-f]{3}([0-9a-f]{3})?$/.test(s)) return s;
  if (/^(rgba?|hsla?)\(\s*[\d.%\s,/+-]+\)$/.test(s)) return s;
  return /^[a-z]{3,20}$/.test(s) ? s : undefined;
}

/** A font name a run may hold: letters, digits, spaces, dots, dashes; at most 64. */
export function runFont(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  const s = v.trim();
  return /^[\p{L}\p{N} ._-]{1,64}$/u.test(s) ? s : undefined;
}

/** A size in points a run may hold (above 0, below 410, Excel's largest). */
export function runSize(v: unknown): number | undefined {
  return typeof v === 'number' && v > 0 && v < 410 ? v : undefined;
}

/**
 * A run's look with only what is valid: true flags, colors and font names that are plain
 * values (no `url()`, no `;`), sizes in range. What `clean` keeps and every writer reads.
 */
export function runLook(r: Partial<RichTextRun>): RunLook {
  const out: RunLook = {};
  if (r.bold === true) out.bold = true;
  if (r.italic === true) out.italic = true;
  if (r.underline === true) out.underline = true;
  if (r.strike === true) out.strike = true;
  const color = runColor(r.color);
  if (color) out.color = color;
  const font = runFont(r.fontFamily);
  if (font) out.fontFamily = font;
  const size = runSize(r.fontSize);
  if (size) out.fontSize = size;
  return out;
}

/** True when two runs look the same. */
export function sameLook(a: RunLook, b: RunLook): boolean {
  return RUN_KEYS.every((k) => a[k] === b[k]);
}

/** True when a run has a look of its own (anything set). */
export function hasLook(r: RunLook): boolean {
  return RUN_KEYS.some((k) => r[k] !== undefined);
}

/**
 * The runs of a value, checked: texts as strings, looks as `runLook` keeps them, empty runs
 * left out, neighbours of the same look joined. Empty for anything that is not rich text.
 */
export function cleanRuns(v: unknown): RichTextRun[] {
  if (!isRichText(v)) return [];
  const out: RichTextRun[] = [];
  for (const r of v.richText) {
    if (!r || typeof r.text !== 'string' || !r.text) continue;
    const look = runLook(r);
    const prev = out[out.length - 1];
    if (prev && sameLook(prev, look)) prev.text += r.text;
    else out.push({ text: r.text, ...look });
  }
  return out;
}

/**
 * Runs as a cell value: rich text when some run has a look of its own, else the plain text
 * ('' for none), so a value whose formatting is all gone is a string again.
 */
export function richValue(runs: RichTextRun[]): RichText | string {
  const clean = cleanRuns({ richText: runs });
  if (!clean.some(hasLook)) return clean.map((r) => r.text).join('');
  return { richText: clean };
}

/** The runs between two places of the text (code units), cut where they fall. */
function sliceRuns(runs: RichTextRun[], from: number, to: number): RichTextRun[] {
  const out: RichTextRun[] = [];
  let at = 0;
  for (const r of runs) {
    const end = at + r.text.length;
    const a = Math.max(from, at);
    const b = Math.min(to, end);
    if (a < b) out.push({ ...r, text: r.text.slice(a - at, b - at) });
    at = end;
  }
  return out;
}

/** The look of the run holding the character at `index` (the last run past the end). */
function lookAt(runs: RichTextRun[], index: number): RunLook {
  let at = 0;
  for (const r of runs) {
    at += r.text.length;
    if (index < at) return runLook(r);
  }
  return runs.length ? runLook(runs[runs.length - 1]) : {};
}

const isHigh = (c: number) => c >= 0xd800 && c <= 0xdbff;
const isLow = (c: number) => c >= 0xdc00 && c <= 0xdfff;

/**
 * A rich text value after its text was edited into `text`: the text both share at the start
 * and at the end keeps its runs, and what was typed between takes the look of the character
 * before it (of the first character when typed at the start), as a word processor and Excel's
 * cell editor do. The same value when the text did not change; a string when no look is left.
 */
export function editRichText(old: RichText, text: string): RichText | string {
  const runs = cleanRuns(old);
  const was = runs.map((r) => r.text).join('');
  if (was === text) return old;
  const max = Math.min(was.length, text.length);
  let pre = 0;
  while (pre < max && was.charCodeAt(pre) === text.charCodeAt(pre)) pre++;
  // a surrogate pair is one character: never cut between its halves
  if (pre > 0 && pre < max && isHigh(was.charCodeAt(pre - 1))) pre--;
  let suf = 0;
  while (
    suf < max - pre &&
    was.charCodeAt(was.length - 1 - suf) === text.charCodeAt(text.length - 1 - suf)
  )
    suf++;
  if (suf > 0 && isLow(was.charCodeAt(was.length - suf))) suf--;
  const middle = text.slice(pre, text.length - suf);
  const look = lookAt(runs, pre > 0 ? pre - 1 : 0);
  return richValue([
    ...sliceRuns(runs, 0, pre),
    ...(middle ? [{ text: middle, ...look }] : []),
    ...sliceRuns(runs, was.length - suf, was.length),
  ]);
}
