/**
 * Native Excel charts (DrawingML chart parts) for the .xlsx writer: the `chartN.xml` part of
 * an `XlsxChart` and the anchor that places it in the sheet's drawing. Only what every reader
 * of the format knows is written (bar, line and pie charts of the 2006 chart schema, cached
 * values beside the cell references), so Excel 2007 and later and LibreOffice open them.
 */
import type { XlsxCell, XlsxChart, XlsxChartRange, XlsxColumn } from './xlsx';

const NS_C = 'http://schemas.openxmlformats.org/drawingml/2006/chart';
const NS_A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const NS_R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`;

/** Pixels to EMU (English Metric Units), as DrawingML measures. */
export const EMU = 9525;

export const CHART_CONTENT_TYPE =
  'application/vnd.openxmlformats-officedocument.drawingml.chart+xml';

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

const fill = (color: string | null) =>
  color ? `<c:spPr><a:solidFill><a:srgbClr val="${color}"/></a:solidFill></c:spPr>` : '';
const stroke = (color: string | null) =>
  `<c:spPr><a:ln w="28575" cap="rnd">${color ? `<a:solidFill><a:srgbClr val="${color}"/></a:solidFill>` : ''}<a:round/></a:ln></c:spPr>`;

/** A rich-text title, for the chart and its axes. */
const title = (text: string) =>
  `<c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>${esc(text)}</a:t></a:r></a:p></c:rich></c:tx>` +
  `<c:overlay val="0"/></c:title>`;

const LABELS_OFF =
  '<c:showLegendKey val="0"/><c:showVal val="0"/><c:showCatName val="0"/><c:showSerName val="0"/>' +
  '<c:showPercent val="0"/><c:showBubbleSize val="0"/>';
const LABELS_ON = LABELS_OFF.replace('<c:showVal val="0"/>', '<c:showVal val="1"/>');

/** The plain value of a cell (a formula's cached result). */
function plain(v: XlsxCell): unknown {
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
  const name = `'${sheet.replace(/'/g, "''")}'`;
  const ref = `${name}!$${col}$${first + range.from}:$${col}$${first + range.to}`;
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
 * The chart part of an `XlsxChart` on sheet `sheet` (its name in the file), whose first data
 * row is file row `first`. Series of a bar chart drawn as lines become a line chart on the
 * same axes (a combo); series on the secondary axis get their own chart and value axis at
 * the right, as Excel writes them.
 */
export function chartXml(
  chart: XlsxChart,
  sheet: string,
  first: number,
  rows: XlsxCell[][],
  columns: XlsxColumn[],
): string {
  const cat = chart.categories ? cells(chart.categories, sheet, first, rows) : null;
  const labels = cat
    ? (chart.categoryLabels ?? cat.values.map((v) => (v == null ? '' : String(v))))
    : null;
  const catXml = cat && labels ? `<c:cat>${strRef(cat.ref, labels)}</c:cat>` : '';
  const dLbls = `<c:dLbls>${chart.dataLabels ? LABELS_ON : LABELS_OFF}</c:dLbls>`;
  const formatOf = (col: number) => columns[col]?.numFmt ?? 'General';

  const series = chart.type === 'pie' ? chart.series.slice(0, 1) : chart.series;
  const ser = (i: number, kind: 'bar' | 'line' | 'pie'): string => {
    const s = series[i];
    const val = cells(s.values, sheet, first, rows);
    const color = hex(s.color);
    const head = `<c:ser><c:idx val="${i}"/><c:order val="${i}"/><c:tx><c:v>${esc(s.name)}</c:v></c:tx>`;
    const tail = `${catXml}<c:val>${numRef(val.ref, val.values, formatOf(s.values.col))}</c:val>`;
    if (kind === 'bar') return `${head}${fill(color)}<c:invertIfNegative val="0"/>${tail}</c:ser>`;
    if (kind === 'line')
      return `${head}${stroke(color)}<c:marker><c:symbol val="none"/></c:marker>${tail}<c:smooth val="0"/></c:ser>`;
    const points = (chart.pointColors ?? [])
      .map((c, k) => {
        const h = hex(c);
        return h ? `<c:dPt><c:idx val="${k}"/><c:bubble3D val="0"/>${fill(h)}</c:dPt>` : '';
      })
      .join('');
    return `${head}${points}${tail}</c:ser>`;
  };

  let plot: string;
  if (chart.type === 'pie') {
    plot =
      `<c:pieChart><c:varyColors val="1"/>${series.length ? ser(0, 'pie') : ''}${dLbls}` +
      `<c:firstSliceAng val="0"/></c:pieChart>`;
  } else {
    const kindOf = (i: number) => series[i].type ?? chart.type;
    // a second value axis only when series sit on both
    const twoAxes = series.some((s) => s.secondary) && series.some((s) => !s.secondary);
    const groups: Array<{ kind: 'bar' | 'line'; secondary: boolean; list: number[] }> = [];
    series.forEach((s, i) => {
      const kind = kindOf(i) as 'bar' | 'line';
      const secondary = twoAxes && !!s.secondary;
      let g = groups.find((x) => x.kind === kind && x.secondary === secondary);
      if (!g) groups.push((g = { kind, secondary, list: [] }));
      g.list.push(i);
    });
    // Excel draws the chart groups in order: bars first, so lines show over them
    groups.sort((a, b) => Number(a.secondary) - Number(b.secondary) || (a.kind === 'bar' ? -1 : 1));
    const ax = (secondary: boolean) =>
      secondary ? '<c:axId val="3"/><c:axId val="4"/>' : '<c:axId val="1"/><c:axId val="2"/>';
    plot = groups
      .map((g) =>
        g.kind === 'bar'
          ? `<c:barChart><c:barDir val="col"/><c:grouping val="clustered"/><c:varyColors val="0"/>` +
            `${g.list.map((i) => ser(i, 'bar')).join('')}${dLbls}<c:gapWidth val="150"/>${ax(g.secondary)}</c:barChart>`
          : `<c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/>` +
            `${g.list.map((i) => ser(i, 'line')).join('')}${dLbls}<c:marker val="1"/>${ax(g.secondary)}</c:lineChart>`,
      )
      .join('');
    const scaling =
      `<c:scaling><c:orientation val="minMax"/>` +
      `${chart.yMax !== undefined ? `<c:max val="${chart.yMax}"/>` : ''}` +
      `${chart.yMin !== undefined ? `<c:min val="${chart.yMin}"/>` : ''}</c:scaling>`;
    const valFormat = series.length ? formatOf(series[0].values.col) : 'General';
    plot +=
      `<c:catAx><c:axId val="1"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/>` +
      `<c:axPos val="b"/>${chart.xTitle ? title(chart.xTitle) : ''}<c:numFmt formatCode="General" sourceLinked="1"/>` +
      `<c:majorTickMark val="out"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:crossAx val="2"/>` +
      `<c:crosses val="autoZero"/><c:auto val="1"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/><c:noMultiLvlLbl val="0"/></c:catAx>` +
      `<c:valAx><c:axId val="2"/>${scaling}<c:delete val="0"/><c:axPos val="l"/><c:majorGridlines/>` +
      `${chart.yTitle ? title(chart.yTitle) : ''}<c:numFmt formatCode="${esc(valFormat)}" sourceLinked="1"/>` +
      `<c:majorTickMark val="out"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:crossAx val="1"/>` +
      `<c:crosses val="autoZero"/><c:crossBetween val="between"/></c:valAx>`;
    if (twoAxes) {
      const second = series.find((s) => s.secondary)!;
      // the secondary category axis is there for Excel's model, not shown
      plot +=
        `<c:catAx><c:axId val="3"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="1"/>` +
        `<c:axPos val="b"/><c:majorTickMark val="out"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/>` +
        `<c:crossAx val="4"/><c:crosses val="autoZero"/><c:auto val="1"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/>` +
        `<c:noMultiLvlLbl val="0"/></c:catAx>` +
        `<c:valAx><c:axId val="4"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/>` +
        `<c:axPos val="r"/><c:numFmt formatCode="${esc(formatOf(second.values.col))}" sourceLinked="1"/>` +
        `<c:majorTickMark val="out"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:crossAx val="3"/>` +
        `<c:crosses val="max"/><c:crossBetween val="between"/></c:valAx>`;
    }
  }

  const pos = { top: 't', right: 'r', bottom: 'b' } as const;
  const at = chart.legend ?? (chart.type === 'pie' ? 'right' : series.length > 1 ? 'top' : 'none');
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
