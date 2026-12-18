/* eslint-disable @typescript-eslint/no-explicit-any */
import { toDate, toSerial } from '../utils/value';
/**
 * The format codes of the TEXT function: a practical subset of the spreadsheet ones.
 *
 * - numbers: `0`, `0.00`, `#,##0.00`, `0%`, `0.0E+00`, literal text in quotes or after `\`,
 *   up to three sections `positive;negative;zero`
 * - dates and times: `yyyy` `yy` `mmmm` `mmm` `mm` `m` `dddd` `ddd` `dd` `d` `hh` `h` `mm`
 *   (minutes after an hour or before seconds) `ss` `AM/PM`
 * - `@` puts the text in, `General` shows the value as is
 */

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const pad = (n: number, w: number) => String(n).padStart(w, '0');

/** True when a format code shows a date or time (outside quoted text). */
export function isDateFormat(code: string): boolean {
  return /[ydhs]|AM\/PM|(?<![#0.,])m/i.test(code.replace(/"[^"]*"|\\./g, ''));
}

export function formatDate(d: Date, code: string): string {
  let out = '';
  const ampm = /AM\/PM/i.test(code);
  const tokens =
    code.match(/"[^"]*"|\\.|AM\/PM|yyyy|yy|mmmm|mmm|mm|m|dddd|ddd|dd|d|hh|h|ss|s|./gi) ?? [];
  tokens.forEach((tok, i) => {
    const t = tok.toLowerCase();
    // `m` after an hour or before seconds is minutes
    const prev = tokens
      .slice(0, i)
      .reverse()
      .find((x) => /^[a-z]/i.test(x) && !/^"/.test(x));
    const next = tokens.slice(i + 1).find((x) => /^[a-z]/i.test(x) && !/^"/.test(x));
    const minutes = /^(h|hh)$/i.test(prev ?? '') || /^(s|ss)$/i.test(next ?? '');
    const h12 = d.getHours() % 12 || 12;
    switch (t) {
      case 'yyyy':
        out += pad(d.getFullYear(), 4);
        break;
      case 'yy':
        out += pad(d.getFullYear() % 100, 2);
        break;
      case 'mmmm':
        out += MONTHS[d.getMonth()];
        break;
      case 'mmm':
        out += MONTHS[d.getMonth()].slice(0, 3);
        break;
      case 'mm':
        out += minutes ? pad(d.getMinutes(), 2) : pad(d.getMonth() + 1, 2);
        break;
      case 'm':
        out += minutes ? String(d.getMinutes()) : String(d.getMonth() + 1);
        break;
      case 'dddd':
        out += DAYS[d.getDay()];
        break;
      case 'ddd':
        out += DAYS[d.getDay()].slice(0, 3);
        break;
      case 'dd':
        out += pad(d.getDate(), 2);
        break;
      case 'd':
        out += String(d.getDate());
        break;
      case 'hh':
        out += pad(ampm ? h12 : d.getHours(), 2);
        break;
      case 'h':
        out += String(ampm ? h12 : d.getHours());
        break;
      case 'ss':
        out += pad(d.getSeconds(), 2);
        break;
      case 's':
        out += String(d.getSeconds());
        break;
      case 'am/pm':
        out += d.getHours() < 12 ? 'AM' : 'PM';
        break;
      default:
        out += literal(tok);
    }
  });
  return out;
}

function literal(tok: string): string {
  if (tok.startsWith('"')) return tok.slice(1, -1);
  if (tok.startsWith('\\')) return tok.slice(1);
  return tok;
}

/** Formats a number with a number format code (see the module comment). */
export function formatNumber(n: number, code: string): string {
  const sections = splitSections(code);
  let section = sections[0];
  let value = n;
  if (n < 0 && sections.length > 1) {
    section = sections[1];
    value = -n; // the section shows the sign itself (or leaves it out)
  } else if (n === 0 && sections.length > 2) section = sections[2];
  if (section.trim().toLowerCase() === 'general') return String(value);

  // find the digit pattern: the first run of 0 # , . (and E+00)
  const parts = section.match(/"[^"]*"|\\.|[0#?][0#?,.]*(?:E[+-]0+)?|\.[0#?]+|./gi) ?? [];
  const pi = parts.findIndex((p) => /^[0#?.]/.test(p) && /[0#?]/.test(p));
  const percent = parts.some((p) => p === '%');
  if (percent) value *= 100;
  if (pi < 0) {
    return parts.map((p) => (p === '%' ? '%' : literal(p))).join('');
  }
  const pattern = parts[pi];
  // commas right after the digits divide by a thousand each (`0,` thousands)
  const trailing = /,+$/.exec(pattern.replace(/E[+-]0+$/i, ''));
  let digits = pattern;
  if (trailing && !pattern.includes('.')) {
    value /= 1000 ** trailing[0].length;
    digits = pattern.slice(0, -trailing[0].length);
  }
  const body = formatDigits(value, digits);
  const sign = n < 0 && sections.length === 1 && body !== '0' && /[1-9]/.test(body) ? '-' : '';
  return sign + parts.map((p, i) => (i === pi ? body : p === '%' ? '%' : literal(p))).join('');
}

function splitSections(code: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < code.length; i++) {
    const c = code[i];
    if (c === '"') quoted = !quoted;
    if (c === ';' && !quoted) {
      out.push(cur);
      cur = '';
      continue;
    }
    if (c === '\\' && !quoted) {
      cur += c + (code[++i] ?? '');
      continue;
    }
    cur += c;
  }
  out.push(cur);
  return out;
}

function formatDigits(value: number, pattern: string): string {
  const abs = Math.abs(value);
  const exp = /E([+-])(0+)$/i.exec(pattern);
  if (exp) {
    const mant = pattern.slice(0, exp.index);
    const [, frac = ''] = mant.split('.');
    let e = abs === 0 ? 0 : Math.floor(Math.log10(abs));
    let m = abs / 10 ** e;
    const fixed = Number(m.toFixed(frac.length));
    if (fixed >= 10) {
      e++;
      m = abs / 10 ** e;
    }
    const sign = e < 0 ? '-' : exp[1] === '+' ? '+' : '';
    return `${m.toFixed(frac.length)}E${sign}${pad(Math.abs(e), exp[2].length)}`;
  }
  const [intPat, fracPat = ''] = pattern.split('.');
  const grouping = intPat.includes(',');
  const minInt = (intPat.match(/0/g) ?? []).length;
  const maxFrac = (fracPat.match(/[0#?]/g) ?? []).length;
  const minFrac = (fracPat.match(/0/g) ?? []).length;
  let s = roundHalfUp(abs, maxFrac).toFixed(maxFrac);
  let [i, f = ''] = s.split('.');
  // drop optional (#) decimals that are zero
  while (f.length > minFrac && f.endsWith('0')) f = f.slice(0, -1);
  if (i === '0' && minInt === 0) i = '';
  i = i.padStart(minInt, '0');
  if (grouping) i = i.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  s = f ? `${i}.${f}` : pattern.includes('.') && fracPat === '' ? `${i}.` : i;
  return s;
}

/** Rounds half away from zero, without the binary drift of `toFixed` (1.005 → 1.01). */
export function roundHalfUp(n: number, digits: number): number {
  const f = 10 ** digits;
  const v = Math.abs(n) * f;
  const r = Math.round(v + v * Number.EPSILON);
  return (Math.sign(n) * r) / f;
}

/** The TEXT function: a value with a format code. */
export function formatText(value: any, code: string): string {
  if (code === '@') return value == null ? '' : String(value);
  if (value instanceof Date) {
    return isDateFormat(code) ? formatDate(value, code) : formatNumber(value.getTime(), code);
  }
  if (typeof value === 'number' && isDateFormat(code) && !/[0#]/.test(code)) {
    // a number is a day count from 1899-12-30, as in a spreadsheet
    const ms = Math.round((value - 25569) * 86_400_000);
    const utc = new Date(ms);
    const local = new Date(
      utc.getUTCFullYear(),
      utc.getUTCMonth(),
      utc.getUTCDate(),
      utc.getUTCHours(),
      utc.getUTCMinutes(),
      utc.getUTCSeconds(),
    );
    return formatDate(local, code);
  }
  if (typeof value === 'number') return formatNumber(value, code);
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  const s = value == null ? '' : String(value);
  return code.includes('@') ? code.replace(/@/g, s).replace(/"/g, '') : s;
}

/**
 * A cell value through an Excel number format code, as a cell with its own `numberFormat`
 * shows it: numbers, dates, and date text in a date column. Null for other values, which keep
 * the column's format. Colors and locale tags (`[Red]`, `[$-409]`), padding (`_)`) and fill
 * (`* `) of the code only place text in Excel: they are left out.
 */
export function formatWithCode(value: unknown, code: string, type?: string): string | null {
  if (value === null || value === undefined || value === '') return null;
  const bare = code
    .replace(/\[(h+|m+|s+)\]/gi, '$1')
    .replace(/\[[^\]]*\]/g, '')
    .replace(/_./g, ' ')
    .replace(/\*./g, '');
  let v: unknown = value;
  if (type === 'date' && typeof v === 'string') v = toDate(v) ?? v;
  if (v instanceof Date) {
    if (Number.isNaN(v.getTime())) return null;
    return formatText(isDateFormat(bare) ? v : toSerial(v), bare);
  }
  if (typeof v === 'number' && Number.isFinite(v)) return formatText(v, bare);
  return null;
}
