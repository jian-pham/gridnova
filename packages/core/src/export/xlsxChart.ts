/**
 * Native Excel charts (DrawingML chart parts) for the .xlsx writer: the `chartN.xml` part of
 * an `XlsxChart` and the anchor that places it in the sheet's drawing. Only what every reader
 * of the format knows is written (bar, line, area, scatter, pie and doughnut charts of the
 * 2006 chart schema, cached values beside the cell references), so Excel 2007 and later and
 * LibreOffice open them.
 */
import type { XlsxCell, XlsxChart, XlsxChartRange, XlsxColumn, XlsxRichTextCell } from './xlsx';

const NS_C = 'http://schemas.openxmlformats.org/drawingml/2006/chart';
const NS_A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const NS_R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const NS_MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`;

/** Pixels to EMU (English Metric Units), as DrawingML measures. */
export const EMU = 9525;

export const CHART_CONTENT_TYPE =
  'application/vnd.openxmlformats-officedocument.drawingml.chart+xml';

/** The slices a pie or doughnut of the grid draws at most: the last one folds the rest. */
const SLICES = 8;

const esc = (s: string) =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');

function colName(i: number): string {
  let s = '';
  for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s;
  return s;
}

/** A sheet's name as a formula writes it. */
const quoted = (sheet: string) => `'${sheet.replace(/'/g, "''")}'`;

/** `#rgb`, `#rrggbb` or `rgb()` as the six hex digits DrawingML takes, or null. */
function hex(css: string | undefined): string | null {
  if (!css) return null;
  const s = css.trim().toLowerCase();
  let m = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(s);
  if (m) return `${m[1]}${m[1]}${m[2]}${m[2]}${m[3]}${m[3]}`.toUpperCase();
  m = /^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/.exec(s);
  if (m) return m[1].toUpperCase();
  m = /^rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})/.exec(s);
  if (m)
    return m
      .slice(1, 4)
      .map((v) => Math.min(255, Number(v)).toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase();
  return null;
}

const solid = (color: string, alpha?: number) =>
  `<a:solidFill><a:srgbClr val="${color}"${alpha === undefined ? '/>' : `><a:alpha val="${alpha}"/></a:srgbClr>`}</a:solidFill>`;
const fill = (color: string | null) => (color ? `<c:spPr>${solid(color)}</c:spPr>` : '');
const stroke = (color: string | null) =>
  `<c:spPr><a:ln w="28575" cap="rnd">${color ? solid(color) : ''}<a:round/></a:ln></c:spPr>`;
/** An area as the grid draws it: see-through (more so over each other), its edge in full. */
const areaLook = (color: string | null, stacked: boolean) =>
  color
    ? `<c:spPr>${solid(color, stacked ? 55000 : 22000)}<a:ln w="19050">${solid(color)}</a:ln></c:spPr>`
    : '';
/** Points without a line between them, as the grid's scatter draws them. */
const pointLook = (color: string | null) =>
  `<c:spPr><a:ln w="19050"><a:noFill/></a:ln></c:spPr><c:marker><c:symbol val="circle"/><c:size val="7"/>` +
  `${color ? `<c:spPr>${solid(color)}<a:ln>${solid(color)}</a:ln></c:spPr>` : ''}</c:marker>`;

/** A rich-text title, for the chart and its axes. */
const title = (text: string) =>
  `<c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>${esc(text)}</a:t></a:r></a:p></c:rich></c:tx>` +
  `<c:overlay val="0"/></c:title>`;

const LABELS_OFF =
  '<c:showLegendKey val="0"/><c:showVal val="0"/><c:showCatName val="0"/><c:showSerName val="0"/>' +
  '<c:showPercent val="0"/><c:showBubbleSize val="0"/>';
const LABELS_ON = LABELS_OFF.replace('<c:showVal val="0"/>', '<c:showVal val="1"/>');
/** A pie's labels are its slices' shares, as the grid writes them. */
const LABELS_PERCENT = LABELS_OFF.replace('<c:showPercent val="0"/>', '<c:showPercent val="1"/>');

/** The plain value of a cell (a formula's cached result). */
/** True for a cell of rich text (`XlsxRichTextCell`). */
const isRich = (v: XlsxCell): v is XlsxRichTextCell =>
  !!v && typeof v === 'object' && 'richText' in v;

function plain(v: XlsxCell): unknown {
  if (isRich(v)) return v.richText.map((r) => r.text).join('');
  return v && typeof v === 'object' && !(v instanceof Date) ? v.value : v;
}

/**
 * Where a chart's cells are and what they hold: `ref` the absolute reference with the sheet's
 * name; `cells` the values, for the cache.
 */
function cells(
  range: XlsxChartRange,
  sheet: string,
  first: number,
  rows: XlsxCell[][],
): { ref: string; values: unknown[] } {
  const col = colName(range.col);
  const ref = `${quoted(sheet)}!$${col}$${first + range.from}:$${col}$${first + range.to}`;
  const values: unknown[] = [];
  for (let r = range.from; r <= range.to; r++) values.push(plain(rows[r]?.[range.col]));
  return { ref, values };
}

function numRef(ref: string, values: unknown[], format: string): string {
  const pts = values
    .map((v, i) =>
      typeof v === 'number' && Number.isFinite(v) ? `<c:pt idx="${i}"><c:v>${v}</c:v></c:pt>` : '',
    )
    .join('');
  return (
    `<c:numRef><c:f>${esc(ref)}</c:f><c:numCache><c:formatCode>${esc(format)}</c:formatCode>` +
    `<c:ptCount val="${values.length}"/>${pts}</c:numCache></c:numRef>`
  );
}

function strRef(ref: string, labels: string[]): string {
  const pts = labels.map((v, i) => `<c:pt idx="${i}"><c:v>${esc(v)}</c:v></c:pt>`).join('');
  return `<c:strRef><c:f>${esc(ref)}</c:f><c:strCache><c:ptCount val="${labels.length}"/>${pts}</c:strCache></c:strRef>`;
}

/**
 * The cells of the workbook's hidden `Chart data` sheet: one column per list a chart reads
 * there (the folded slices of a pie), each cell a formula over the chart's own sheet with its
 * result cached, or a text.
 */
export class ChartHelpers {
  readonly columns: XlsxCell[][] = [];

  constructor(readonly sheet: string) {}

  /** Adds a column and returns its absolute reference. */
  add(list: XlsxCell[]): string {
    const col = colName(this.columns.push(list) - 1);
    return `${quoted(this.sheet)}!$${col}$1:$${col}$${list.length}`;
  }

  xml(): string {
    const height = Math.max(...this.columns.map((l) => l.length));
    const rows: string[] = [];
    for (let r = 0; r < height; r++) {
      const row = this.columns.map((l, c) => {
        const raw = l[r];
        const v = isRich(raw) ? (plain(raw) as string) : raw;
        const ref = `${colName(c)}${r + 1}`;
        if (v && typeof v === 'object' && !(v instanceof Date)) {
          const f = `<f>${esc(v.formula)}</f>`;
          return typeof v.value === 'number'
            ? `<c r="${ref}">${f}<v>${v.value}</v></c>`
            : `<c r="${ref}" t="str">${f}<v>${esc(String(v.value ?? ''))}</v></c>`;
        }
        if (typeof v === 'number') return `<c r="${ref}"><v>${v}</v></c>`;
        return v == null
          ? ''
          : `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${esc(String(v))}</t></is></c>`;
      });
      rows.push(`<row r="${r + 1}">${row.join('')}</row>`);
    }
    return `${XML}<worksheet xmlns="${NS_MAIN}"><sheetData>${rows.join('')}</sheetData></worksheet>`;
  }
}

/**
 * How a pie or doughnut with `other` folds its slices, as the grid's charts do: the slices
 * above zero, the first seven kept (their places in the series), the rest summed into one
 * from place `rest` on. Null when it has eight slices or fewer (or no `other`).
 */
export function pieFold(
  chart: XlsxChart,
  rows: XlsxCell[][],
): { kept: number[]; rest: number; other: number } | null {
  const s = chart.series[0];
  if ((chart.type !== 'pie' && chart.type !== 'doughnut') || chart.other === undefined || !s)
    return null;
  const above: Array<[number, number]> = [];
  for (let r = s.values.from; r <= s.values.to; r++) {
    const v = plain(rows[r]?.[s.values.col]);
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) above.push([r - s.values.from, v]);
  }
  if (above.length <= SLICES) return null;
  const kept = above.slice(0, SLICES - 1).map(([k]) => k);
  const other = above.slice(SLICES - 1).reduce((t, [, v]) => t + v, 0);
  return { kept, rest: kept[kept.length - 1] + 1, other };
}

/**
 * The chart part of an `XlsxChart` on sheet `sheet` (its name in the file), whose first data
 * row is file row `first`. Series of a bar chart drawn as lines or areas become line and area
 * charts on the same axes (a combo); series on the secondary axis get their own chart and
 * value axis at the right, as Excel writes them. A pie or doughnut that folds its slices
 * (`other`) reads them from `helpers`; without `helpers` it shows every category.
 */
export function chartXml(
  chart: XlsxChart,
  sheet: string,
  first: number,
  rows: XlsxCell[][],
  columns: XlsxColumn[],
  helpers?: ChartHelpers,
): string {
  const round = chart.type === 'pie' || chart.type === 'doughnut';
  const cat = chart.categories ? cells(chart.categories, sheet, first, rows) : null;
  const labels = cat
    ? (chart.categoryLabels ?? cat.values.map((v) => (v == null ? '' : String(v))))
    : null;
  const catXml = cat && labels ? `<c:cat>${strRef(cat.ref, labels)}</c:cat>` : '';
  const dLbls = `<c:dLbls>${chart.dataLabels ? (round ? LABELS_PERCENT : LABELS_ON) : LABELS_OFF}</c:dLbls>`;
  const formatOf = (col: number) => columns[col]?.numFmt ?? 'General';
  const percent = chart.grouping === 'percentStacked';

  const series = round ? chart.series.slice(0, 1) : chart.series;
  const head = (i: number) =>
    `<c:ser><c:idx val="${i}"/><c:order val="${i}"/><c:tx><c:v>${esc(series[i].name)}</c:v></c:tx>`;
  const valXml = (i: number) => {
    const val = cells(series[i].values, sheet, first, rows);
    return numRef(val.ref, val.values, formatOf(series[i].values.col));
  };
  const ser = (i: number, kind: 'bar' | 'line' | 'area'): string => {
    const color = hex(series[i].color);
    const tail = `${catXml}<c:val>${valXml(i)}</c:val>`;
    if (kind === 'bar')
      return `${head(i)}${fill(color)}<c:invertIfNegative val="0"/>${tail}</c:ser>`;
    if (kind === 'area') return `${head(i)}${areaLook(color, !!chart.grouping)}${tail}</c:ser>`;
    return `${head(i)}${stroke(color)}<c:marker><c:symbol val="none"/></c:marker>${tail}<c:smooth val="0"/></c:ser>`;
  };

  /** The one series of a pie or doughnut: every category, or the folded slices. */
  const slices = (): string => {
    const fold = helpers ? pieFold(chart, rows) : null;
    const dPt = (colors: Array<string | undefined>) =>
      colors
        .map((c, k) => {
          const h = hex(c);
          return h ? `<c:dPt><c:idx val="${k}"/><c:bubble3D val="0"/>${fill(h)}</c:dPt>` : '';
        })
        .join('');
    if (!fold || !helpers) {
      return `${head(0)}${dPt(chart.pointColors ?? [])}${catXml}<c:val>${valXml(0)}</c:val></c:ser>`;
    }
    // the folded slices on the hidden sheet, each a formula over this sheet's cells
    const s = series[0].values;
    const name = quoted(sheet);
    const at = (col: number, k: number) => `${name}!$${colName(col)}$${first + k}`;
    const valueOf = (k: number) => plain(rows[s.from + k]?.[s.col]) as number;
    const nameCells: XlsxCell[] = fold.kept.map((k) => {
      const text = labels?.[k] ?? String(k + 1);
      const c = chart.categories;
      // a text cell is followed; a number or date is written as the grid shows it
      return c && typeof plain(rows[c.from + k]?.[c.col]) === 'string'
        ? { formula: at(c.col, c.from + k), value: text }
        : text;
    });
    const valueCells: XlsxCell[] = fold.kept.map((k) => ({
      formula: at(s.col, s.from + k),
      value: valueOf(k),
    }));
    // the rest: what is above zero from the first folded place on, as the grid sums it
    nameCells.push(chart.other ?? '');
    valueCells.push({
      formula: `SUMIF(${at(s.col, s.from + fold.rest)}:$${colName(s.col)}$${first + s.to},">0")`,
      value: fold.other,
    });
    const nameRef = helpers.add(nameCells);
    const valueRef = helpers.add(valueCells);
    const names = nameCells.map((c) => String(plain(c) ?? ''));
    const values = valueCells.map((c) => plain(c));
    const colors = [...fold.kept.map((k) => chart.pointColors?.[k]), chart.otherColor];
    return (
      `${head(0)}${dPt(colors)}<c:cat>${strRef(nameRef, names)}</c:cat>` +
      `<c:val>${numRef(valueRef, values, formatOf(s.col))}</c:val></c:ser>`
    );
  };

  const scaling = (fixed: boolean) =>
    `<c:scaling><c:orientation val="minMax"/>` +
    `${fixed && chart.yMax !== undefined ? `<c:max val="${chart.yMax}"/>` : ''}` +
    `${fixed && chart.yMin !== undefined ? `<c:min val="${chart.yMin}"/>` : ''}</c:scaling>`;
  const valFormat = percent
    ? '<c:numFmt formatCode="0%" sourceLinked="0"/>'
    : `<c:numFmt formatCode="${esc(series.length ? formatOf(series[0].values.col) : 'General')}" sourceLinked="1"/>`;
  const TICKS =
    '<c:majorTickMark val="out"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/>';

  let plot: string;
  if (round) {
    plot =
      chart.type === 'pie'
        ? `<c:pieChart><c:varyColors val="1"/>${series.length ? slices() : ''}${dLbls}` +
          `<c:firstSliceAng val="0"/></c:pieChart>`
        : // the grid's hole is 58% of the doughnut
          `<c:doughnutChart><c:varyColors val="1"/>${series.length ? slices() : ''}${dLbls}` +
          `<c:firstSliceAng val="0"/><c:holeSize val="58"/></c:doughnutChart>`;
  } else if (chart.type === 'scatter') {
    const xs = chart.xValues ? cells(chart.xValues, sheet, first, rows) : null;
    const xXml = xs
      ? `<c:xVal>${numRef(xs.ref, xs.values, formatOf(chart.xValues!.col))}</c:xVal>`
      : '';
    plot =
      `<c:scatterChart><c:scatterStyle val="lineMarker"/><c:varyColors val="0"/>` +
      series
        .map(
          (s, i) =>
            `${head(i)}${pointLook(hex(s.color))}${xXml}<c:yVal>${valXml(i)}</c:yVal><c:smooth val="0"/></c:ser>`,
        )
        .join('') +
      `${dLbls}<c:axId val="1"/><c:axId val="2"/></c:scatterChart>` +
      // two value axes: x along the bottom, y up the left
      `<c:valAx><c:axId val="1"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/>` +
      `<c:axPos val="b"/><c:majorGridlines/>${chart.xTitle ? title(chart.xTitle) : ''}` +
      `<c:numFmt formatCode="${esc(chart.xValues ? formatOf(chart.xValues.col) : 'General')}" sourceLinked="1"/>` +
      `${TICKS}<c:crossAx val="2"/><c:crosses val="autoZero"/><c:crossBetween val="midCat"/></c:valAx>` +
      `<c:valAx><c:axId val="2"/>${scaling(true)}<c:delete val="0"/><c:axPos val="l"/><c:majorGridlines/>` +
      `${chart.yTitle ? title(chart.yTitle) : ''}${valFormat}${TICKS}<c:crossAx val="1"/>` +
      `<c:crosses val="autoZero"/><c:crossBetween val="midCat"/></c:valAx>`;
  } else {
    const base = chart.type as 'bar' | 'line' | 'area';
    const kindOf = (i: number) => series[i].type ?? base;
    // a second value axis only when series sit on both; stacked charts have one
    const twoAxes =
      !chart.grouping && series.some((s) => s.secondary) && series.some((s) => !s.secondary);
    const groups: Array<{ kind: 'bar' | 'line' | 'area'; secondary: boolean; list: number[] }> = [];
    series.forEach((s, i) => {
      const kind = kindOf(i);
      const secondary = twoAxes && !!s.secondary;
      let g = groups.find((x) => x.kind === kind && x.secondary === secondary);
      if (!g) groups.push((g = { kind, secondary, list: [] }));
      g.list.push(i);
    });
    // Excel draws the chart groups in order: bars, then areas, then lines over them
    const rank = { bar: 0, area: 1, line: 2 };
    groups.sort((a, b) => Number(a.secondary) - Number(b.secondary) || rank[a.kind] - rank[b.kind]);
    const ax = (secondary: boolean) =>
      secondary ? '<c:axId val="3"/><c:axId val="4"/>' : '<c:axId val="1"/><c:axId val="2"/>';
    const grouping = chart.grouping ?? 'standard';
    plot = groups
      .map((g) => {
        const list = g.list.map((i) => ser(i, g.kind)).join('');
        if (g.kind === 'bar')
          return (
            `<c:barChart><c:barDir val="col"/><c:grouping val="${chart.grouping ?? 'clustered'}"/><c:varyColors val="0"/>` +
            // stacked bars sit on each other only with a full overlap
            `${list}${dLbls}<c:gapWidth val="150"/>${chart.grouping ? '<c:overlap val="100"/>' : ''}${ax(g.secondary)}</c:barChart>`
          );
        if (g.kind === 'area')
          return `<c:areaChart><c:grouping val="${grouping}"/><c:varyColors val="0"/>${list}${dLbls}${ax(g.secondary)}</c:areaChart>`;
        return (
          `<c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/>` +
          `${list}${dLbls}<c:marker val="1"/>${ax(g.secondary)}</c:lineChart>`
        );
      })
      .join('');
    plot +=
      `<c:catAx><c:axId val="1"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/>` +
      `<c:axPos val="b"/>${chart.xTitle ? title(chart.xTitle) : ''}<c:numFmt formatCode="General" sourceLinked="1"/>` +
      `${TICKS}<c:crossAx val="2"/>` +
      `<c:crosses val="autoZero"/><c:auto val="1"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/><c:noMultiLvlLbl val="0"/></c:catAx>` +
      // the 100% axis is not fixed by yMin / yMax, as in the grid
      `<c:valAx><c:axId val="2"/>${scaling(!percent)}<c:delete val="0"/><c:axPos val="l"/><c:majorGridlines/>` +
      `${chart.yTitle ? title(chart.yTitle) : ''}${valFormat}` +
      `${TICKS}<c:crossAx val="1"/>` +
      `<c:crosses val="autoZero"/><c:crossBetween val="between"/></c:valAx>`;
    if (twoAxes) {
      const second = series.find((s) => s.secondary)!;
      // the secondary category axis is there for Excel's model, not shown
      plot +=
        `<c:catAx><c:axId val="3"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="1"/>` +
        `<c:axPos val="b"/>${TICKS}` +
        `<c:crossAx val="4"/><c:crosses val="autoZero"/><c:auto val="1"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/>` +
        `<c:noMultiLvlLbl val="0"/></c:catAx>` +
        `<c:valAx><c:axId val="4"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/>` +
        `<c:axPos val="r"/><c:numFmt formatCode="${esc(formatOf(second.values.col))}" sourceLinked="1"/>` +
        `${TICKS}<c:crossAx val="3"/>` +
        `<c:crosses val="max"/><c:crossBetween val="between"/></c:valAx>`;
    }
  }

  const pos = { top: 't', right: 'r', bottom: 'b' } as const;
  const at = chart.legend ?? (round ? 'right' : series.length > 1 ? 'top' : 'none');
  const legend =
    at === 'none' ? '' : `<c:legend><c:legendPos val="${pos[at]}"/><c:overlay val="0"/></c:legend>`;
  return (
    `${XML}<c:chartSpace xmlns:c="${NS_C}" xmlns:a="${NS_A}" xmlns:r="${NS_R}">` +
    `<c:roundedCorners val="0"/><c:chart>` +
    (chart.title
      ? `${title(chart.title)}<c:autoTitleDeleted val="0"/>`
      : '<c:autoTitleDeleted val="1"/>') +
    `<c:plotArea><c:layout/>${plot}</c:plotArea>${legend}` +
    `<c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart></c:chartSpace>`
  );
}

/** The width in pixels Excel gives a column written with `<col width>` (default 64). */
function columnPixels(columns: XlsxColumn[], i: number): number {
  const c = columns[i];
  if (!c) return 64;
  return Math.max(6, Math.round((c.width ?? 100) / 7)) * 7;
}

/**
 * The drawing anchor of a chart: from its cell (2 px in) to the cell its size reaches, so
 * every reader places it the same (`twoCellAnchor`, moved but not sized with the cells).
 * `row` is the chart's sheet row, 0-based; the row is as tall as the chart plus 4 px.
 */
export function chartAnchorXml(
  chart: XlsxChart,
  row: number,
  columns: XlsxColumn[],
  id: number,
  rId: string,
): string {
  let col = chart.col;
  let x = 2 + chart.width;
  while (x > columnPixels(columns, col)) x -= columnPixels(columns, col++);
  return (
    `<xdr:twoCellAnchor editAs="oneCell">` +
    `<xdr:from><xdr:col>${chart.col}</xdr:col><xdr:colOff>${2 * EMU}</xdr:colOff><xdr:row>${row}</xdr:row><xdr:rowOff>${2 * EMU}</xdr:rowOff></xdr:from>` +
    `<xdr:to><xdr:col>${col}</xdr:col><xdr:colOff>${Math.round(x * EMU)}</xdr:colOff><xdr:row>${row}</xdr:row><xdr:rowOff>${(2 + chart.height) * EMU}</xdr:rowOff></xdr:to>` +
    `<xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="${id}" name="Chart ${id - 1}"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr>` +
    `<xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm>` +
    `<a:graphic><a:graphicData uri="${NS_C}"><c:chart xmlns:c="${NS_C}" r:id="${rId}"/></a:graphicData></a:graphic>` +
    `</xdr:graphicFrame><xdr:clientData/></xdr:twoCellAnchor>`
  );
}
