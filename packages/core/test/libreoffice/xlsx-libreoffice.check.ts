/**
 * Opens every kind of file the Excel export writes in LibreOffice (headless) and checks what
 * it makes of them: `pnpm --filter gridnova check:libreoffice`. Not part of `pnpm test`.
 *
 * Each file is converted twice: as written (it must load and save back to .xlsx with its
 * charts, names, merges, panes, dropdowns, rules, pictures and notes), and with the cached
 * results of its formulas taken out, to `.csv`: LibreOffice then has to work every formula
 * out itself, and its results must be the grid's.
 *
 * `soffice` is found from `SOFFICE` (the program's path), else on the PATH; without it the
 * checks are skipped. The files and LibreOffice's output go to `SOFFICE_OUT` (default: a
 * folder in the system's temp folder), kept for a look.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { inflateRawSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  getWorkbookBytes,
  getWorkbookBytesAsync,
  linkSheets,
  registerModules,
  readXlsxSheet,
  readXlsxSheetNames,
  type ExportChart,
} from '../../src';
import { chartsModule } from '../../../charts/src';
import { zip } from '../../src/export/zip';
import { cleanup, make, type Row } from '../helpers/roundtrip';

registerModules(chartsModule);

// ------------------------------------------------------------------ soffice

function findSoffice(): string | null {
  const own = process.env.SOFFICE;
  if (own) return existsSync(own) ? own : null;
  const probe = spawnSync(process.platform === 'win32' ? 'where' : 'which', ['soffice'], {
    encoding: 'utf8',
  });
  const hit = probe.status === 0 ? probe.stdout.split(/\r?\n/)[0].trim() : '';
  return hit || null;
}

const soffice = findSoffice();
const out = process.env.SOFFICE_OUT ?? join(tmpdir(), 'gridnova-libreoffice-check');

/** A profile of its own: formulas of .xlsx files always worked out again on loading. */
function profile(): string {
  const dir = join(out, 'profile');
  const user = join(dir, 'user');
  mkdirSync(user, { recursive: true });
  writeFileSync(
    join(user, 'registrymodifications.xcu'),
    `<?xml version="1.0" encoding="UTF-8"?>
<oor:items xmlns:oor="http://openoffice.org/2001/registry" xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
<item oor:path="/org.openoffice.Office.Calc/Formula/Load"><prop oor:name="OOXMLRecalcMode" oor:op="fuse"><value>0</value></prop></item>
<item oor:path="/org.openoffice.Office.Calc/Formula/Load"><prop oor:name="ODFRecalcMode" oor:op="fuse"><value>0</value></prop></item>
<item oor:path="/org.openoffice.Setup/L10N"><prop oor:name="ooSetupSystemLocale" oor:op="fuse"><value>en-US</value></prop></item>
<item oor:path="/org.openoffice.Setup/L10N"><prop oor:name="ooLocale" oor:op="fuse"><value>en-US</value></prop></item>
</oor:items>
`,
  );
  return pathToFileURL(dir).href;
}

/** Converts files with LibreOffice; returns its output (one line per file). */
function convert(files: string[], to: string, dir: string): string {
  mkdirSync(dir, { recursive: true });
  return execFileSync(
    soffice!,
    [
      `-env:UserInstallation=${profile()}`,
      '--headless',
      '--norestore',
      '--convert-to',
      to,
      '--outdir',
      dir,
      ...files,
    ],
    { encoding: 'utf8', timeout: 600_000, stdio: ['ignore', 'pipe', 'pipe'] },
  );
}

// ------------------------------------------------------------------ zip parts

/** The entries of a zip (stored or deflated), as bytes by name. */
function unzip(bytes: Uint8Array): Map<string, Uint8Array> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  const count = view.getUint16(end + 10, true);
  let p = view.getUint32(end + 16, true);
  const map = new Map<string, Uint8Array>();
  for (let n = 0; n < count; n++) {
    const method = view.getUint16(p + 10, true);
    const size = view.getUint32(p + 20, true);
    const nameLen = view.getUint16(p + 28, true);
    const extra = view.getUint16(p + 30, true);
    const comment = view.getUint16(p + 32, true);
    const local = view.getUint32(p + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extra + comment;
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const data = bytes.subarray(start, start + size);
    map.set(name, method === 8 ? new Uint8Array(inflateRawSync(data)) : data);
  }
  return map;
}

const text = (b: Uint8Array | undefined) => (b ? new TextDecoder().decode(b) : '');

/** The file with the cached results of its formulas taken out, so a reader must work them out. */
function withoutResults(bytes: Uint8Array): Uint8Array {
  const parts = unzip(bytes);
  return zip(
    [...parts].map(([name, data]) => {
      if (!/^xl\/worksheets\/sheet\d+\.xml$/.test(name)) return { name, data };
      const xml = text(data).replace(
        /<c ([^>]*?)(?: t="[a-z]+")?([^>]*)>(<f[^>]*(?:\/>|>[^<]*<\/f>))<v>[^<]*<\/v><\/c>/g,
        '<c $1$2>$3</c>',
      );
      return { name, data: xml };
    }),
  );
}

// ------------------------------------------------------------------ cells of a sheet

type Cell = { value: string | number | boolean; formula?: string; date?: boolean };

const unescapeXml = (s: string) =>
  s
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, '&');

/** The sheets of a workbook as written: name → address → cached value (and formula). */
function sheetsOf(bytes: Uint8Array): Map<string, Map<string, Cell>> {
  const parts = unzip(bytes);
  const book = text(parts.get('xl/workbook.xml'));
  const rels = text(parts.get('xl/_rels/workbook.xml.rels'));
  const strings = [...text(parts.get('xl/sharedStrings.xml')).matchAll(/<si>(.*?)<\/si>/gs)].map(
    (m) => unescapeXml([...m[1].matchAll(/<t[^>]*>([^<]*)<\/t>/g)].map((t) => t[1]).join('')),
  );
  const styles = text(parts.get('xl/styles.xml'));
  const custom = new Map(
    [...styles.matchAll(/<numFmt numFmtId="(\d+)" formatCode="([^"]*)"/g)].map((m) => [
      Number(m[1]),
      m[2],
    ]),
  );
  const xfs = /<cellXfs[^>]*>(.*?)<\/cellXfs>/s.exec(styles)?.[1] ?? '';
  const dateStyle = [...xfs.matchAll(/<xf ([^>]*?)\/?>/g)].map((m) => {
    const id = Number(/numFmtId="(\d+)"/.exec(m[1])?.[1] ?? 0);
    const code = custom.get(id);
    return code ? /[dmy]/i.test(code.replace(/"[^"]*"|\[[^\]]*\]/g, '')) : id >= 14 && id <= 22;
  });
  const out = new Map<string, Map<string, Cell>>();
  for (const s of book.matchAll(/<sheet name="([^"]+)"[^>]*r:id="([^"]+)"/g)) {
    const target = new RegExp(`Id="${s[2]}"[^>]*Target="([^"]+)"`).exec(rels)?.[1] ?? '';
    const xml = text(parts.get(`xl/${target.replace(/^\/?xl\//, '')}`));
    const cells = new Map<string, Cell>();
    for (const c of xml.matchAll(/<c r="([A-Z]+\d+)"([^>]*?)(?:\/>|>(.*?)<\/c>)/gs)) {
      const attrs = c[2];
      const body = c[3] ?? '';
      const type = /t="([a-zA-Z]+)"/.exec(attrs)?.[1] ?? 'n';
      const v = /<v>([^<]*)<\/v>/.exec(body)?.[1];
      // a shared formula's other cells hold only `<f t="shared" si="0"/>`
      const fm = /<f[^>]*?(?:\/>|>([^<]*)<\/f>)/.exec(body);
      const f = fm ? (fm[1] ?? '') : undefined;
      let value: Cell['value'] | undefined;
      if (type === 'inlineStr')
        value = unescapeXml([...body.matchAll(/<t[^>]*>([^<]*)<\/t>/g)].map((t) => t[1]).join(''));
      else if (v === undefined) value = undefined;
      else if (type === 's') value = strings[Number(v)];
      else if (type === 'str' || type === 'e') value = unescapeXml(v);
      else if (type === 'b') value = v === '1';
      else value = Number(v);
      if (value === undefined && f === undefined) continue;
      const style = Number(/ s="(\d+)"/.exec(attrs)?.[1] ?? 0);
      cells.set(c[1], {
        value: value ?? '',
        ...(f !== undefined ? { formula: unescapeXml(f) } : {}),
        ...(dateStyle[style] ? { date: true } : {}),
      });
    }
    out.set(unescapeXml(s[1]), cells);
  }
  return out;
}

/** Rows of a CSV file LibreOffice wrote (comma, double quotes). */
function readCsv(src: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') cell += src[i++];
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell || row.length) rows.push([...row, cell]);
  return rows;
}

/** Excel's serial number of a day as LibreOffice's CSV writes it (`MM/DD/YY` in en-US). */
function serialOf(shown: string): number | null {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(shown);
  if (!m) return null;
  let year = Number(m[3]);
  if (m[3].length === 2) year += year < 30 ? 2000 : 1900;
  return Date.UTC(year, Number(m[1]) - 1, Number(m[2])) / 86_400_000 + 25_569;
}

/**
 * The number behind LibreOffice's text for a cell: its CSV writes some results as they show
 * (a percentage for IRR and `%`, a time for TIME, a day for a date), whatever the options.
 */
function numberOf(shown: string): number | null {
  const t = shown.trim();
  if (!t) return null;
  if (/^[-+]?(\d+\.?\d*|\.\d+)(E[-+]?\d+)?$/i.test(t)) return Number(t);
  const pct = /^([-+]?[\d.]+(?:E[-+]?\d+)?)%$/i.exec(t);
  if (pct) return Number(pct[1]) / 100;
  const time = /^(\d{1,2}):(\d{2})(?::(\d{2}(?:\.\d+)?))?\s*(AM|PM)?$/i.exec(t);
  if (time) {
    let h = Number(time[1]) % (time[4] ? 12 : 24);
    if (time[4]?.toUpperCase() === 'PM') h += 12;
    return (h * 3600 + Number(time[2]) * 60 + Number(time[3] ?? 0)) / 86_400;
  }
  return serialOf(t);
}

/** Whether LibreOffice's text for a cell is the value the grid cached. */
function same(cached: Cell, shown: string): boolean {
  const v = cached.value;
  if (typeof v === 'boolean') return shown.toUpperCase() === String(v).toUpperCase();
  if (typeof v === 'number') {
    const got = numberOf(shown);
    if (got === null) return false;
    // a day shown as a day: the whole day
    if (cached.date && serialOf(shown.trim()) !== null) return Math.floor(v) === got;
    return Math.abs(got - v) <= 1e-9 * Math.max(1, Math.abs(v));
  }
  return shown === v;
}

// ------------------------------------------------------------------ the files

/** A 1 × 1 PNG. */
const PNG = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  ),
  (c) => c.charCodeAt(0),
);

/** One formula per function the export writes as Excel's, over a few columns of numbers. */
const FUNCTIONS: Array<[string, string]> = [
  ['SUM', 'SUM(B1:B6)'],
  ['SUMSQ', 'SUMSQ(B1:B6)'],
  ['PRODUCT', 'PRODUCT(B1:B3)'],
  ['SUMPRODUCT', 'SUMPRODUCT(B1:B6,C1:C6)'],
  ['ABS', 'ABS(-3.5)'],
  ['SIGN', 'SIGN(-2)'],
  ['SQRT', 'SQRT(16)'],
  ['SQRTPI', 'SQRTPI(2)'],
  ['POWER', 'POWER(2,10)'],
  ['EXP', 'EXP(1)'],
  ['LN', 'LN(10)'],
  ['LOG', 'LOG(100,10)'],
  ['LOG1', 'LOG(1000)'],
  ['LOG10', 'LOG10(1000)'],
  ['PI', 'PI()'],
  ['MOD', 'MOD(-7,3)'],
  ['QUOTIENT', 'QUOTIENT(-7,2)'],
  ['INT', 'INT(-2.5)'],
  ['TRUNC', 'TRUNC(-2.57,1)'],
  ['ROUND', 'ROUND(2.345,2)'],
  ['ROUND-', 'ROUND(-2.5,0)'],
  ['ROUNDUP', 'ROUNDUP(-2.341,2)'],
  ['ROUNDDOWN', 'ROUNDDOWN(2.349,2)'],
  ['MROUND', 'MROUND(10,3)'],
  ['CEILING', 'CEILING(2.5,1)'],
  ['FLOOR', 'FLOOR(2.5,1)'],
  ['EVEN', 'EVEN(3)'],
  ['ODD', 'ODD(2)'],
  ['GCD', 'GCD(12,18)'],
  ['LCM', 'LCM(4,6)'],
  ['FACT', 'FACT(5)'],
  ['FACTDOUBLE', 'FACTDOUBLE(7)'],
  ['COMBIN', 'COMBIN(5,2)'],
  ['PERMUT', 'PERMUT(5,2)'],
  ['MULTINOMIAL', 'MULTINOMIAL(2,3)'],
  ['SIN', 'SIN(1)'],
  ['COS', 'COS(1)'],
  ['TAN', 'TAN(1)'],
  ['ASIN', 'ASIN(0.5)'],
  ['ACOS', 'ACOS(0.5)'],
  ['ATAN', 'ATAN(1)'],
  ['ATAN2', 'ATAN2(1,2)'],
  ['SINH', 'SINH(1)'],
  ['COSH', 'COSH(1)'],
  ['TANH', 'TANH(0.5)'],
  ['DEGREES', 'DEGREES(PI())'],
  ['RADIANS', 'RADIANS(180)'],
  ['SUMIF', 'SUMIF(B1:B6,">2")'],
  ['SUMIF3', 'SUMIF(B1:B6,">2",C1:C6)'],
  ['SUMIFS', 'SUMIFS(C1:C6,B1:B6,">2")'],
  ['SUBTOTAL', 'SUBTOTAL(9,B1:B6)'],
  ['AVERAGE', 'AVERAGE(B1:B6)'],
  ['AVERAGEA', 'AVERAGEA(B1:B6)'],
  ['COUNT', 'COUNT(B1:B6)'],
  ['COUNTA', 'COUNTA(E1:E6)'],
  ['COUNTBLANK', 'COUNTBLANK(B5:B8)'],
  ['COUNTIF', 'COUNTIF(B1:B6,1)'],
  ['COUNTIFtext', 'COUNTIF(E1:E6,"b*")'],
  ['COUNTIFS', 'COUNTIFS(B1:B6,">1",C1:C6,"<8")'],
  ['AVERAGEIF', 'AVERAGEIF(B1:B6,">2")'],
  ['AVERAGEIFS', 'AVERAGEIFS(C1:C6,B1:B6,">2")'],
  ['MIN', 'MIN(B1:B6)'],
  ['MAX', 'MAX(B1:B6)'],
  ['MINA', 'MINA(B1:B6)'],
  ['MAXA', 'MAXA(B1:B6)'],
  ['MEDIAN', 'MEDIAN(B1:B6)'],
  ['LARGE', 'LARGE(B1:B6,2)'],
  ['SMALL', 'SMALL(B1:B6,2)'],
  ['STDEVA', 'STDEVA(B1:B6)'],
  ['STDEVPA', 'STDEVPA(B1:B6)'],
  ['VARA', 'VARA(B1:B6)'],
  ['VARPA', 'VARPA(B1:B6)'],
  ['AVEDEV', 'AVEDEV(B1:B6)'],
  ['DEVSQ', 'DEVSQ(B1:B6)'],
  ['GEOMEAN', 'GEOMEAN(B1:B6)'],
  ['HARMEAN', 'HARMEAN(B1:B6)'],
  ['CORREL', 'CORREL(B1:B6,C1:C6)'],
  ['SLOPE', 'SLOPE(C1:C6,B1:B6)'],
  ['INTERCEPT', 'INTERCEPT(C1:C6,B1:B6)'],
  ['RSQ', 'RSQ(C1:C6,B1:B6)'],
  ['STANDARDIZE', 'STANDARDIZE(5,3,2)'],
  ['LEN', 'LEN(E1)'],
  ['UPPER', 'UPPER(E1)'],
  ['LOWER', 'LOWER(E2)'],
  ['PROPER', 'PROPER("hello world")'],
  ['TRIM', 'TRIM(E4)'],
  ['CLEAN', 'CLEAN("a"&CHAR(7)&"b")'],
  ['LEFT', 'LEFT(E1,3)'],
  ['RIGHT', 'RIGHT(E1,2)'],
  ['MID', 'MID(E1,2,3)'],
  ['FIND', 'FIND("an",E2)'],
  ['SEARCH', 'SEARCH("AN",E2)'],
  ['SUBSTITUTE', 'SUBSTITUTE(E2,"a","o")'],
  ['SUBSTITUTE4', 'SUBSTITUTE(E2,"a","o",2)'],
  ['REPLACE', 'REPLACE(E1,1,2,"XY")'],
  ['REPT', 'REPT("ab",3)'],
  ['EXACT', 'EXACT(E1,"apple")'],
  ['TEXT', 'TEXT(1234.567,"#,##0.00")'],
  ['TEXTpct', 'TEXT(0.256,"0.0%")'],
  ['VALUE', 'VALUE("12.5")'],
  ['FIXED', 'FIXED(1234.567,1)'],
  ['DOLLAR', 'DOLLAR(1234.5)'],
  ['CHAR', 'CHAR(65)'],
  ['CODE', 'CODE("A")'],
  ['T', 'T(E1)'],
  ['N', 'N(5)'],
  ['DATE', 'DATE(2024,2,29)'],
  ['TIME', 'TIME(12,30,0)'],
  ['YEAR', 'YEAR(DATE(2024,2,29))'],
  ['MONTH', 'MONTH(DATE(2024,2,29))'],
  ['DAY', 'DAY(DATE(2024,2,29))'],
  ['HOUR', 'HOUR(TIME(13,45,30))'],
  ['MINUTE', 'MINUTE(TIME(13,45,30))'],
  ['SECOND', 'SECOND(TIME(13,45,30))'],
  ['WEEKDAY', 'WEEKDAY(DATE(2024,2,29))'],
  ['WEEKDAY2', 'WEEKDAY(DATE(2024,2,29),2)'],
  ['WEEKNUM', 'WEEKNUM(DATE(2024,2,29))'],
  ['EDATE', 'DAY(EDATE(DATE(2024,1,31),1))'],
  ['EOMONTH', 'DAY(EOMONTH(DATE(2024,2,10),0))'],
  ['DAYS360', 'DAYS360(DATE(2024,1,31),DATE(2024,3,31))'],
  ['DATEDIF', 'DATEDIF(DATE(2020,1,15),DATE(2024,3,10),"m")'],
  ['NETWORKDAYS', 'NETWORKDAYS(DATE(2024,1,1),DATE(2024,1,31))'],
  ['WORKDAY', 'DAY(WORKDAY(DATE(2024,1,5),3))'],
  ['YEARFRAC', 'YEARFRAC(DATE(2024,1,1),DATE(2024,7,1))'],
  ['DATEVALUE', 'DATEVALUE("2024-03-15")'],
  ['TIMEVALUE', 'TIMEVALUE("12:00")'],
  ['NOT', 'NOT(TRUE)'],
  ['TRUE', 'TRUE()'],
  ['FALSE', 'FALSE()'],
  ['ISBLANK', 'ISBLANK(B8)'],
  ['ISNUMBER', 'ISNUMBER(B1)'],
  ['ISTEXT', 'ISTEXT(E1)'],
  ['ISNONTEXT', 'ISNONTEXT(B1)'],
  ['ISLOGICAL', 'ISLOGICAL(TRUE)'],
  ['ISEVEN', 'ISEVEN(4)'],
  ['ISODD', 'ISODD(3)'],
  ['NA', 'NA()'],
  ['TYPE', 'TYPE(E1)'],
  ['VLOOKUP', 'VLOOKUP(4,B1:C6,2,FALSE)'],
  ['VLOOKUPsorted', 'VLOOKUP(35,D1:E6,2)'],
  ['HLOOKUP', 'HLOOKUP(3,B1:C2,2,FALSE)'],
  ['LOOKUP', 'LOOKUP(35,D1:D6,B1:B6)'],
  ['MATCH', 'MATCH(30,D1:D6,0)'],
  ['MATCH1', 'MATCH(35,D1:D6,1)'],
  ['INDEX', 'INDEX(B1:C6,3,2)'],
  ['ROWS', 'ROWS(B1:C6)'],
  ['COLUMNS', 'COLUMNS(B1:C6)'],
  ['PMT', 'PMT(0.05/12,60,10000)'],
  ['IPMT', 'IPMT(0.05/12,1,60,10000)'],
  ['PPMT', 'PPMT(0.05/12,1,60,10000)'],
  ['FV', 'FV(0.05/12,60,-100)'],
  ['PV', 'PV(0.05/12,60,-100)'],
  ['NPER', 'NPER(0.05/12,-200,10000)'],
  ['NPV', 'NPV(0.1,B1:B6)'],
  ['IRR', 'IRR(F1:F6)'],
  ['RATE', 'RATE(60,-200,10000)'],
  ['SLN', 'SLN(1000,100,5)'],
  ['MODE', 'MODE(B1:B6)'],
  ['RANK', 'RANK(4,B1:B6)'],
  ['PERCENTILE', 'PERCENTILE(B1:B6,0.3)'],
  ['QUARTILE', 'QUARTILE(B1:B6,1)'],
  ['STDEV', 'STDEV(B1:B6)'],
  ['STDEVP', 'STDEVP(B1:B6)'],
  ['VAR', 'VAR(B1:B6)'],
  ['VARP', 'VARP(B1:B6)'],
  ['FORECAST', 'FORECAST(7,C1:C6,B1:B6)'],
  ['PEARSON', 'PEARSON(B1:B6,C1:C6)'],
  ['COVAR', 'COVAR(B1:B6,C1:C6)'],
  ['PERCENTRANK', 'PERCENTRANK(B1:B6,4)'],
  ['IF', 'IF(B1>2,"big","small")'],
  ['IFERROR', 'IFERROR(1/0,"div")'],
  ['AND', 'AND(B1>1,C1>1)'],
  ['OR', 'OR(B1>5,C1>5)'],
  ['CHOOSE', 'CHOOSE(2,"a","b","c")'],
  ['ISERROR', 'ISERROR(1/0)'],
  ['ISERR', 'ISERR(NA())'],
  ['ISNA', 'ISNA(NA())'],
  ['CONCAT', 'CONCAT(E1,E2)'],
  ['CONCATENATE', 'CONCATENATE(E1,"-",E2)'],
  ['TEXTJOIN', 'TEXTJOIN("-",TRUE,E1:E3)'],
  ['IFS', 'IFS(B1>5,"a",B1>2,"b")'],
  ['MAXIFS', 'MAXIFS(C1:C6,B1:B6,">2")'],
  ['MINIFS', 'MINIFS(C1:C6,B1:B6,">2")'],
  ['SWITCH', 'SWITCH(B2,1,"one",2,"two","other")'],
  ['XOR', 'XOR(TRUE,FALSE)'],
  ['IFNA', 'IFNA(NA(),"x")'],
  ['DAYS', 'DAYS(DATE(2024,3,1),DATE(2024,1,1))'],
  ['ISOWEEKNUM', 'ISOWEEKNUM(DATE(2024,12,30))'],
  ['XLOOKUP', 'XLOOKUP(30,D1:D6,B1:B6)'],
  ['XMATCH', 'XMATCH(40,D1:D6)'],
  ['NUMBERVALUE', 'NUMBERVALUE("1.234,5",",",".")'],
  ['UNICHAR', 'UNICHAR(9731)'],
  ['UNICODE', 'UNICODE("A")'],
  ['COMBINA', 'COMBINA(4,3)'],
  ['TEXTBEFORE', 'TEXTBEFORE("a-b-c","-")'],
  ['TEXTAFTER', 'TEXTAFTER("a-b-c","-")'],
  ['MODE.SNGL', 'MODE.SNGL(B1:B6)'],
  ['RANK.EQ', 'RANK.EQ(4,B1:B6)'],
  ['RANK.AVG', 'RANK.AVG(1,B1:B6)'],
  ['PERCENTILE.INC', 'PERCENTILE.INC(B1:B6,0.3)'],
  ['PERCENTILE.EXC', 'PERCENTILE.EXC(B1:B6,0.3)'],
  ['QUARTILE.INC', 'QUARTILE.INC(B1:B6,1)'],
  ['QUARTILE.EXC', 'QUARTILE.EXC(B1:B6,1)'],
  ['PERCENTRANK.INC', 'PERCENTRANK.INC(B1:B6,4)'],
  ['STDEV.S', 'STDEV.S(B1:B6)'],
  ['STDEV.P', 'STDEV.P(B1:B6)'],
  ['VAR.S', 'VAR.S(B1:B6)'],
  ['VAR.P', 'VAR.P(B1:B6)'],
  ['COVARIANCE.P', 'COVARIANCE.P(B1:B6,C1:C6)'],
  ['COVARIANCE.S', 'COVARIANCE.S(B1:B6,C1:C6)'],
  ['FORECAST.LINEAR', 'FORECAST.LINEAR(7,C1:C6,B1:B6)'],
  ['CEILING.MATH', 'CEILING.MATH(-2.5)'],
  ['FLOOR.MATH', 'FLOOR.MATH(-2.5)'],
  // operators as Excel reads them
  ['pow', 'B1^2'],
  ['negpow', '-B1^2'],
  ['powpow', '2^3^2'],
  ['concat', '"a"&E1'],
  ['percent', 'B5%'],
  ['eq', 'B1==3'],
  ['ne', 'B1!=3'],
  ['andword', 'B1>1 AND C1>1'],
  ['rangeop', 'SUM(B1:B3*C1:C3)'],
];

/**
 * Round 7's functions (item 107) that LibreOffice knows, each folded to one value so no
 * result spills over the next row's formula. Over the same columns as `FUNCTIONS`. LibreOffice
 * 26.8 has no LAMBDA (`Err:509`), so none of MAP, REDUCE, SCAN, BYROW, BYCOL, MAKEARRAY.
 */
const ROUND_7: Array<[string, string]> = [
  ['LET', 'LET(x,B1,y,x*2,x+y)'],
  ['TAKE', 'SUM(TAKE(B1:B6,2))'],
  ['TAKE-', 'SUM(TAKE(B1:C6,-2,1))'],
  ['DROP', 'SUM(DROP(B1:B6,4))'],
  ['CHOOSEROWS', 'SUM(CHOOSEROWS(D1:D6,1,-1))'],
  ['CHOOSECOLS', 'SUM(CHOOSECOLS(B1:D2,3))'],
  ['VSTACK', 'SUM(VSTACK(B1:B2,C1:C2))'],
  ['HSTACK', 'COLUMNS(HSTACK(B1:B2,C1:D2))'],
  ['TOCOL', 'ROWS(TOCOL(B1:C3))'],
  ['TOROW', 'SUM(TOROW(B1:C2,0,TRUE))'],
  ['WRAPROWS', 'ROWS(WRAPROWS(B1:B6,4))'],
  ['WRAPCOLS', 'INDEX(WRAPCOLS(B1:B6,4,0),3,2)'],
  ['TEXTSPLIT', 'INDEX(TEXTSPLIT("a,b;c,d",",",";"),2,2)'],
  ['TEXTSPLIT-empty', 'COLUMNS(TEXTSPLIT("a,,b",",",,TRUE))'],
  ['TEXTBEFORE-case', 'TEXTBEFORE("aXbxc","x",2,1)'],
  ['TEXTAFTER-end', 'TEXTAFTER("abc","x",-1,0,1)'],
  ['INDIRECT', 'INDIRECT("D3")'],
  ['INDIRECT-range', 'SUM(INDIRECT("B1:B3"))'],
  ['OFFSET', 'OFFSET(B1,2,1)'],
  ['OFFSET-size', 'SUM(OFFSET(B1,0,0,3,2))'],
  ['array', 'SUM({1,2;3,4})'],
  ['IFERROR-array', 'SUM(IFERROR(VSTACK({1,2},3),0))'],
];

interface Case {
  name: string;
  bytes: () => Uint8Array | Promise<Uint8Array>;
  /** What the file LibreOffice saves again must still hold. */
  keeps?: {
    names?: string[];
    charts?: string[];
    merges?: number;
    pane?: string;
    validations?: number;
    rules?: string[];
    pictures?: number;
    notes?: number;
    sheets?: number;
    /** The sheet stays protected with these cells (`B2`) unlocked, and a password hash. */
    unlocked?: string[];
    /** Cells (`B2`) that keep an Excel hyperlink to an outside address. */
    links?: string[];
    /** Cells of rich text, read back with the same runs as from the grid's file. */
    richText?: number;
  };
  /** Cells whose value LibreOffice cannot give (volatile functions): left out of the check. */
  skip?: string[];
}

const fnSheet = (list = FUNCTIONS) => {
  const x = [3, 1, 4, 1, 5, 9];
  const y = [2, 7, 1, 8, 2, 8];
  const z = [10, 20, 30, 40, 50, 60];
  const w = [-100, 30, 40, 50, 20, 10];
  const s = ['apple', 'Banana', 'cherry', ' kiwi  pie ', 'date', 'fig'];
  const grid = make({
    columns: [
      { field: 'fn' },
      { field: 'x', type: 'number' },
      { field: 'y', type: 'number' },
      { field: 'z', type: 'number' },
      { field: 's' },
      { field: 'w', type: 'number' },
      { field: 'r', formulas: true },
    ],
    rowData: list.map(([fn, f], i): Row => ({
      fn,
      x: x[i] ?? null,
      y: y[i] ?? null,
      z: z[i] ?? null,
      s: s[i] ?? null,
      w: w[i] ?? null,
      r: `=${f}`,
    })),
  });
  return grid;
};

const chartRows = () =>
  make({
    columns: [
      { field: 'month' },
      { field: 'sales', type: 'number' },
      { field: 'cost', type: 'number' },
      { field: 'margin', type: 'number' },
      { field: 'photo', renderer: 'image', image: { width: 16, height: 16 } },
    ],
    rowData: [
      { month: 'Jan', sales: 10, cost: 4, margin: 0.6, photo: 'a.png' },
      { month: 'Feb', sales: 12, cost: 5, margin: 0.58, photo: 'a.png' },
      { month: 'Mar', sales: 9, cost: 6, margin: 0.33, photo: 'b.png' },
    ],
  });

const picture: ExportChart = {
  toCanvas: async () =>
    ({
      width: 2,
      height: 2,
      toDataURL: () => `data:image/png;base64,${btoa(String.fromCharCode(...PNG))}`,
    }) as unknown as HTMLCanvasElement,
};

const CASES: Case[] = [
  {
    name: 'functions',
    bytes: () => fnSheet().getExcelBytes(),
  },
  {
    name: 'functions-round7',
    bytes: () => fnSheet(ROUND_7).getExcelBytes(),
  },
  {
    name: 'formulas-workbook',
    bytes: () => {
      const rates = make({
        columns: [{ field: 'item' }, { field: 'qty', type: 'number', formulas: true }],
        rowData: [
          { item: 'vat', qty: 0.1 },
          { item: 'fee', qty: 5 },
        ],
      });
      const orders = make({
        rowData: [
          { item: 'pen', qty: 3, price: 2, total: '=qty*price*(1+Vat)+Rates!B2' },
          { item: 'book', qty: 1, price: 12, total: '=SUM(Prices)+Own' },
          { item: 'cup', qty: 4, price: 5, total: "=ROUND(B3*C3/3, 2)+'Rates'!B1" },
          { item: 'sum', qty: 0, price: 0, total: '=SUM(D1:D3)' },
        ],
        names: { Own: '7', Prices: 'C1:C3' },
      });
      const book = linkSheets({ Rates: rates, Orders: orders });
      book.defineName('Vat', 'Rates!$B$1');
      return getWorkbookBytes([
        { grid: orders, sheetName: 'Orders' },
        { grid: rates, sheetName: 'Rates' },
      ]);
    },
    keeps: { names: ['Own', 'Prices', 'Vat'], sheets: 2 },
  },
  {
    name: 'spills',
    bytes: () =>
      make({
        rowData: <Row[]>[
          { item: 'a', qty: '=SEQUENCE(3, 2)', price: null, total: '=SUM(UNIQUE(D3:D4))' },
          { item: 'b', qty: null, price: null, total: 4 },
          { item: 'c', qty: null, price: null, total: 4 },
          { item: 'd', qty: 9, price: 1, total: '=SORT(D2:D3)' },
          { item: 'e', qty: 2, price: 1, total: null },
          { item: 'f', qty: '=TRANSPOSE(C5:C6)', price: null, total: '=B5:B6*2' },
          { item: 'g', qty: null, price: null, total: null },
          { item: 'h', qty: '=FILTER(B5:B6,B5:B6>3)', price: null, total: null },
        ],
      }).getExcelBytes(),
  },
  {
    name: 'subtotals',
    bytes: () => {
      const grid = make({
        columns: [
          { field: 'item' },
          { field: 'kind' },
          { field: 'qty', type: 'number', aggregate: 'sum' },
          { field: 'price', type: 'number', aggregate: 'avg' },
          { field: 'n', type: 'number', aggregate: 'count' },
          { field: 'top', type: 'number', aggregate: 'max' },
          { field: 'low', type: 'number', aggregate: 'min' },
        ],
        rowData: [
          { item: 'a', kind: 'x', qty: 1, price: 2, n: 1, top: 5, low: 3 },
          { item: 'a', kind: 'y', qty: 2, price: 4, n: 1, top: 6, low: 1 },
          { item: 'b', kind: 'x', qty: 3, price: 6, n: 1, top: 7, low: 2 },
        ],
        footer: true,
      });
      grid.setGroupBy(['item', 'kind']);
      grid.expandAll();
      return grid.getExcelBytes({ subtotals: true });
    },
  },
  {
    name: 'layout',
    bytes: () => {
      const grid = make({
        columns: [
          { field: 'item', pinned: 'left' },
          {
            header: 'Money',
            children: [
              { field: 'qty', type: 'number', formulas: true },
              { field: 'price', type: 'number', formulas: true },
            ],
          },
          {
            field: 'status',
            type: 'select',
            options: [{ value: 'open', label: 'Open' }, 'done'],
          },
          {
            field: 'pick',
            type: 'select',
            options: Array.from({ length: 40 }, (_, i) => `Option number ${i}`),
          },
          {
            field: 'total',
            type: 'number',
            formulas: true,
            conditionalFormats: [
              {
                condition: { op: 'gt', value: 10 },
                style: { color: '#b91c1c', fontWeight: 'bold' },
              },
              {
                condition: { op: 'between', value: 1, value2: 5 },
                style: { background: '#fef3c7' },
              },
            ],
          },
          {
            field: 'note',
            conditionalFormats: [
              { condition: { op: 'contains', value: 'x' }, style: { fontStyle: 'italic' } },
              { condition: { op: 'blank' }, style: { background: '#eeeeee' } },
            ],
          },
          {
            field: 'heat',
            type: 'number',
            renderer: 'bar',
            conditionalFormats: [
              { colorScale: { colors: ['#ffffff', '#ff0000'] } },
              { formula: 'heat > 2 AND item <> "x"', style: { fontStyle: 'italic' } },
            ],
          },
        ],
        rowData: [
          {
            id: 1,
            item: 'pen',
            qty: 3,
            price: 2,
            status: 'open',
            total: '=B1*C1',
            note: 'box',
            heat: 1,
          },
          { id: 2, item: 'book', qty: 1, price: 12, status: 'done', total: '=B2*C2', heat: 3 },
          { id: 3, item: 'cup', qty: 4, price: 5, total: '=B3*C3', note: 'mug', heat: -2 },
        ],
        freeze: { rows: 1 },
        mergeCells: [{ rowId: 1, colId: 'note', rowSpan: 2, colSpan: 1 }],
      });
      grid.setNote(1, 'item', 'first row');
      grid.setCellFormat([{ rowId: 1, colId: 'item' }], {
        bold: true,
        color: '#1d4ed8',
        background: '#fde68a',
        borderBottom: '2px solid #000000',
        fontFamily: 'Courier New',
        fontSize: 14,
        numberFormat: '0.0',
      });
      return grid.getExcelBytes({
        includeDropdowns: true,
        freezePinnedColumns: true,
        conditionalFormats: 'rules',
      });
    },
    keeps: { merges: 1, pane: 'frozen', validations: 2, notes: 1, sheets: 2 },
  },
  {
    name: 'charts',
    bytes: async () => {
      const grid = chartRows();
      const all = { startRow: 0, endRow: 2, startCol: 0, endCol: 3 };
      const bar = grid.openChart({ type: 'bar', range: all, title: 'Sales' })!;
      bar.setFormat({ colors: { sales: '#0f766e' }, yTitle: 'EUR' });
      const line = grid.openChart({ type: 'line', range: all })!;
      const pie = grid.openChart({ type: 'pie', range: all })!;
      const combo = grid.openChart({
        type: 'combo',
        range: all,
        series: { margin: { type: 'line', axis: 'secondary' } },
      })!;
      const area = grid.openChart({ type: 'area', range: all })!;
      const scatter = grid.openChart({ type: 'scatter', range: all })!;
      const doughnut = grid.openChart({ type: 'doughnut', range: all })!;
      const stacked = grid.openChart({ type: 'stackedBar', range: all })!;
      // a kind Excel has no native chart for goes in as a picture
      const radar = grid.openChart({ type: 'radar', range: all })!;
      (radar as { toCanvas: ExportChart['toCanvas'] }).toCanvas = picture.toCanvas;
      return getWorkbookBytesAsync([
        {
          grid,
          sheetName: 'Charts',
          options: {
            charts: [bar, line, pie, combo, area, scatter, doughnut, stacked, radar],
            chartFormat: 'native',
            includeImages: true,
            loadImage: async (src) => (src === 'a.png' ? PNG : null),
          },
        },
      ]);
    },
    keeps: {
      charts: [
        'barChart',
        'lineChart',
        'pieChart',
        'barChart+lineChart',
        'areaChart',
        'scatterChart',
        'doughnutChart',
        'barChart',
      ],
      pictures: 3,
    },
  },
  {
    // more slices than a pie draws: the rest is summed by SUMIF in the hidden Chart data sheet
    name: 'pie with Other',
    bytes: async () => {
      const grid = make({
        columns: [{ field: 'item' }, { field: 'qty', type: 'number' }],
        rowData: Array.from({ length: 12 }, (_, i) => ({ item: `i${i + 1}`, qty: 12 - i })),
      });
      const pie = grid.openChart({
        type: 'pie',
        range: { startRow: 0, endRow: 11, startCol: 0, endCol: 1 },
      })!;
      return getWorkbookBytesAsync([
        { grid, sheetName: 'Pie', options: { charts: [pie], chartFormat: 'native' } },
      ]);
    },
    keeps: { charts: ['pieChart'], sheets: 2 },
  },
  {
    // sheet protection: allowed actions, a password hash, unlocked input cells
    name: 'protection',
    bytes: () => {
      const grid = make({
        protection: false,
        rowData: [
          { id: 1, item: 'pen', qty: 3, price: 2, total: '=B1*C1' },
          { id: 2, item: 'cup', qty: 4, price: 5, total: '=B2*C2' },
        ],
      });
      grid.setCellFormat(
        [
          { rowId: 1, colId: 'qty' },
          { rowId: 2, colId: 'price' },
        ],
        { locked: false },
      );
      grid.protectSheet({ password: 'gridnova', allowSort: true, allowFormatColumns: true });
      return grid.getExcelBytes();
    },
    keeps: { unlocked: ['B2', 'C3'] },
  },
  {
    // links: a link column as hyperlinks, HYPERLINK formulas as formulas (one with a label)
    name: 'hyperlinks',
    bytes: () =>
      make({
        columns: [
          { field: 'item' },
          { field: 'site', renderer: 'link', link: { label: 'Open' } },
          { field: 'doc', formulas: true },
        ],
        rowData: [
          {
            item: 'pen',
            site: 'https://example.com/pen',
            doc: '=HYPERLINK("https://example.com/a","Manual")',
          },
          {
            item: 'cup',
            site: 'mailto:sales@example.com',
            doc: '=HYPERLINK("https://example.com/b")',
          },
        ],
      }).getExcelBytes(),
    keeps: { links: ['B2', 'B3'] },
  },
  {
    // runs of rich text over cell formats; a formula reads the runs' text
    name: 'rich text',
    bytes: () => {
      const grid = make({
        columns: [
          { field: 'note', richText: true },
          { field: 'len', type: 'number', formulas: true },
        ],
        rowData: [
          {
            id: 1,
            note: {
              richText: [
                { text: 'Due ' },
                { text: 'today', bold: true, color: '#dc2626' },
                { text: ', call', italic: true, underline: true },
              ],
            },
            len: '=LEN(A1)',
          },
          {
            id: 2,
            note: {
              richText: [
                { text: 'old', strike: true, fontFamily: 'Courier New' },
                { text: ' new', fontSize: 16 },
              ],
            },
            len: '=LEN(A2)&""',
          },
        ],
      });
      grid.setCellFormat([{ rowId: 2, colId: 'note' }], { italic: true, color: '#1d4ed8' });
      return grid.getExcelBytes();
    },
    keeps: { richText: 2 },
  },
];

/**
 * The rich text cells of a file's first sheet as they look: each run's font over its cell's,
 * over the file's normal font. The reader keeps a run's look relative to its cell, and two
 * writers split a font between cell and run differently (LibreOffice gives the cell its first
 * run's font and every run a whole font of its own), so that is what is compared.
 */
async function shownRuns(bytes: Uint8Array) {
  const sheet = await readXlsxSheet(bytes, { richText: true, formats: 'full' });
  const styles = text(unzip(bytes).get('xl/styles.xml'));
  const normal = /<fonts[^>]*>\s*<font>([\s\S]*?)<\/font>/.exec(styles)?.[1] ?? '';
  const name = /<name val="([^"]*)"/.exec(normal)?.[1];
  const size = Number(/<sz val="([^"]*)"/.exec(normal)?.[1] ?? 11);
  return (sheet.richText ?? []).map(({ row, col, runs }) => {
    const f = sheet.formats.find((x) => x.row === row && x.col === col)?.format ?? {};
    return {
      row,
      col,
      runs: runs.map((r) => ({
        text: r.text,
        bold: !!(r.bold || f.bold),
        italic: !!(r.italic || f.italic),
        underline: !!(r.underline || f.underline),
        strike: !!r.strike,
        color: r.color ?? f.color ?? null,
        font: r.fontFamily ?? f.fontFamily ?? name,
        size: r.fontSize ?? f.fontSize ?? size,
      })),
    };
  });
}

// ------------------------------------------------------------------ the checks

describe.skipIf(!soffice)('LibreOffice opens the exported files', () => {
  const files = new Map<string, Uint8Array>();
  let log = '';

  beforeAll(async () => {
    rmSync(join(out, 'files'), { recursive: true, force: true });
    rmSync(join(out, 'xlsx'), { recursive: true, force: true });
    rmSync(join(out, 'csv'), { recursive: true, force: true });
    mkdirSync(join(out, 'files'), { recursive: true });
    const plain: string[] = [];
    const bare: string[] = [];
    for (const c of CASES) {
      const bytes = await c.bytes();
      files.set(c.name, bytes);
      const a = join(out, 'files', `${c.name}.xlsx`);
      const b = join(out, 'files', `${c.name}-recalc.xlsx`);
      writeFileSync(a, bytes);
      writeFileSync(b, withoutResults(bytes));
      plain.push(a);
      bare.push(b);
    }
    cleanup();
    log += convert(plain, 'xlsx', join(out, 'xlsx'));
    log += convert(
      bare,
      'csv:Text - txt - csv (StarCalc):44,34,76,1,,1033,false,true,false,false,false,-1',
      join(out, 'csv'),
    );
    writeFileSync(join(out, 'soffice.log'), log);
  }, 900_000);

  afterAll(() => cleanup());

  for (const c of CASES) {
    describe(c.name, () => {
      it('loads and saves again as .xlsx', () => {
        const saved = join(out, 'xlsx', `${c.name}.xlsx`);
        expect(existsSync(saved), `no .xlsx out of ${c.name}; log:\n${log}`).toBe(true);
        const parts = unzip(readFileSync(saved));
        const book = text(parts.get('xl/workbook.xml'));
        const want = c.keeps ?? {};
        const sheetXml = [...parts]
          .filter(([n]) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n))
          .map(([, d]) => text(d))
          .join('\n');
        if (want.sheets) expect(book.match(/<sheet /g)?.length).toBe(want.sheets);
        // every formula and conditional format rule of the file is still there
        const ours = unzip(files.get(c.name)!);
        const kept = sheetsOf(readFileSync(saved));
        const lost: string[] = [];
        for (const [sheet, cells] of sheetsOf(files.get(c.name)!))
          for (const [at, cell] of cells)
            if (cell.formula !== undefined && kept.get(sheet)?.get(at)?.formula === undefined)
              lost.push(`${sheet}!${at} ${cell.formula}`);
        expect(lost, 'formulas LibreOffice dropped').toEqual([]);
        const rules = (m: Map<string, Uint8Array>) =>
          [...m]
            .filter(([n]) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n))
            .reduce((k, [, d]) => k + (text(d).match(/<cfRule /g)?.length ?? 0), 0);
        expect(rules(parts), 'conditional format rules').toBe(rules(ours));
        for (const name of want.names ?? [])
          expect(book, `defined name ${name}`).toMatch(
            new RegExp(`<definedName[^>]* name="${name}"`),
          );
        if (want.charts) {
          const kinds = [...parts]
            .filter(([n]) => /^xl\/charts\/chart\d+\.xml$/.test(n))
            .map(([, d]) =>
              [...text(d).matchAll(/<c:(bar|line|pie|area|scatter|doughnut)Chart>/g)]
                .map((m) => `${m[1]}Chart`)
                .filter((k, i, a) => a.indexOf(k) === i)
                .join('+'),
            );
          expect(kinds.sort()).toEqual([...want.charts].sort());
        }
        if (want.merges !== undefined)
          expect(sheetXml.match(/<mergeCell /g)?.length ?? 0).toBeGreaterThanOrEqual(want.merges);
        if (want.pane) expect(sheetXml).toContain(`state="${want.pane}"`);
        if (want.validations !== undefined)
          expect(sheetXml.match(/<dataValidation /g)?.length ?? 0).toBe(want.validations);
        if (want.pictures !== undefined) {
          const drawings = [...parts]
            .filter(([n]) => /^xl\/drawings\/drawing\d+\.xml$/.test(n))
            .map(([, d]) => text(d))
            .join('');
          expect(drawings.match(/<xdr:pic>/g)?.length ?? 0).toBe(want.pictures);
        }
        if (want.unlocked) {
          const p = /<sheetProtection [^>]*>/.exec(sheetXml)?.[0] ?? '';
          expect(p, 'sheet protection').toMatch(/sheet="(1|true)"/);
          expect(p, 'password hash').toMatch(/hashValue="|password="/);
          expect(p).toMatch(/sort="(0|false)"/);
          expect(p).toMatch(/formatColumns="(0|false)"/);
        }
        if (want.links) {
          const refs = [...sheetXml.matchAll(/<hyperlink [^>]*ref="([A-Z]+\d+)"/g)].map(
            (m) => m[1],
          );
          expect(refs, 'hyperlinks').toEqual(want.links);
        }
        if (want.notes !== undefined) {
          const comments = [...parts]
            .filter(([n]) => /comments\d*\.xml$/.test(n))
            .map(([, d]) => text(d))
            .join('');
          expect(comments.match(/<comment /g)?.length ?? 0).toBe(want.notes);
        }
      });

      it("reads LibreOffice's file back with readXlsxSheet", async () => {
        const saved = readFileSync(join(out, 'xlsx', `${c.name}.xlsx`));
        const ours = sheetsOf(files.get(c.name)!);
        const names = await readXlsxSheetNames(saved);
        expect(names).toEqual([...ours.keys()]);
        for (const [i, name] of names.entries()) {
          const sheet = await readXlsxSheet(saved, {
            sheet: i,
            formulas: true,
            merges: true,
            protection: true,
            hyperlinks: true,
          });
          const want = [...ours.get(name)!.values()].filter((v) => v.formula !== undefined);
          expect(sheet.formulas?.length, name).toBe(want.length);
          const links = c.keeps?.links;
          if (links) {
            expect(sheet.links?.map((l) => l.url)).toEqual([
              'https://example.com/pen',
              'mailto:sales@example.com',
            ]);
            expect(sheet.cells[1][1]).toBe('Open');
          }
          const unlocked = c.keeps?.unlocked;
          if (unlocked) {
            expect(sheet.protection?.allowSort).toBe(true);
            expect(sheet.protection?.hash).toBeDefined();
            const at = (row: number, col: number) => `${String.fromCharCode(65 + col)}${row + 1}`;
            expect(
              sheet.formats.filter((f) => f.format.locked === false).map((f) => at(f.row, f.col)),
            ).toEqual(unlocked);
          }
        }
        if (c.keeps?.richText !== undefined) {
          const back = await shownRuns(saved);
          expect(back.length).toBe(c.keeps.richText);
          expect(back).toEqual(await shownRuns(files.get(c.name)!));
        }
      });

      it('works the formulas out to the values the grid has', () => {
        const ours = sheetsOf(files.get(c.name)!);
        const csvs = readdirSync(join(out, 'csv')).filter((f) => f.startsWith(`${c.name}-recalc`));
        expect(csvs.length, `no .csv out of ${c.name}`).toBeGreaterThan(0);
        const wrong: string[] = [];
        for (const [sheet, cells] of ours) {
          const one = csvs.length === 1 ? csvs[0] : csvs.find((f) => f.endsWith(`-${sheet}.csv`));
          if (!one) {
            if (!/^(Lists|Chart data)( \(\d+\))?$/.test(sheet)) wrong.push(`${sheet}: no csv`);
            continue;
          }
          const rows = readCsv(readFileSync(join(out, 'csv', one), 'utf8'));
          for (const [at, cell] of cells) {
            if (cell.formula === undefined || c.skip?.includes(at)) continue;
            const m = /^([A-Z]+)(\d+)$/.exec(at)!;
            let col = 0;
            for (const ch of m[1]) col = col * 26 + ch.charCodeAt(0) - 64;
            const shown = rows[Number(m[2]) - 1]?.[col - 1] ?? '';
            if (!same(cell, shown))
              wrong.push(
                `${sheet}!${at} ${cell.formula}: grid ${JSON.stringify(cell.value)}, LibreOffice ${JSON.stringify(shown)}`,
              );
          }
        }
        expect(wrong).toEqual([]);
      });
    });
  }
});
