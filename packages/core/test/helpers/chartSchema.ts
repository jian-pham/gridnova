/**
 * The order the 2006 DrawingML chart schema (ECMA-376, `dml-chart.xsd`) gives the children
 * of the elements the export writes, and a check of a chart part against it: every child is
 * one the schema allows there, in its place. Not a full validator (counts and required
 * elements are not checked), but Excel refuses a part whose elements are out of order.
 */
const SER_BAR =
  'idx order tx spPr invertIfNegative pictureOptions dPt dLbls trendline errBars cat val shape extLst';
const SER_LINE = 'idx order tx spPr marker dPt dLbls trendline errBars cat val smooth extLst';
const SER_AREA = 'idx order tx spPr pictureOptions dPt dLbls trendline errBars cat val extLst';
const SER_PIE = 'idx order tx spPr explosion dPt dLbls cat val extLst';
const SER_SCATTER = 'idx order tx spPr marker dPt dLbls trendline errBars xVal yVal smooth extLst';
const AXIS_HEAD =
  'axId scaling delete axPos majorGridlines minorGridlines title numFmt majorTickMark minorTickMark tickLblPos spPr txPr crossAx crosses';

const ORDER: Record<string, string> = {
  chartSpace:
    'date1904 lang roundedCorners style clrMapOvr pivotSource protection chart spPr txPr externalData printSettings userShapes extLst',
  chart:
    'title autoTitleDeleted pivotFmts view3D floor sideWall backWall plotArea legend plotVisOnly dispBlanksAs showDLblsOverMax extLst',
  barChart: 'barDir grouping varyColors ser dLbls gapWidth overlap serLines axId extLst',
  lineChart:
    'grouping varyColors ser dLbls dropLines hiLowLines upDownBars marker smooth axId extLst',
  areaChart: 'grouping varyColors ser dLbls dropLines axId extLst',
  pieChart: 'varyColors ser dLbls firstSliceAng extLst',
  doughnutChart: 'varyColors ser dLbls firstSliceAng holeSize extLst',
  scatterChart: 'scatterStyle varyColors ser dLbls axId extLst',
  catAx: `${AXIS_HEAD} auto lblAlgn lblOffset tickLblSkip tickMarkSkip noMultiLvlLbl extLst`,
  valAx: `${AXIS_HEAD} crossBetween majorUnit minorUnit dispUnits extLst`,
  scaling: 'logBase orientation max min extLst',
  marker: 'symbol size spPr extLst',
  dPt: 'idx invertIfNegative marker bubble3D explosion spPr pictureOptions extLst',
  dLbls:
    'dLbl delete numFmt spPr txPr dLblPos showLegendKey showVal showCatName showSerName showPercent showBubbleSize separator showLeaderLines leaderLines extLst',
  legend: 'legendPos legendEntry layout overlay spPr txPr extLst',
  title: 'tx layout overlay spPr txPr extLst',
  numRef: 'f numCache extLst',
  strRef: 'f strCache extLst',
  numCache: 'formatCode ptCount pt extLst',
  strCache: 'ptCount pt extLst',
};

const SER: Record<string, string> = {
  barChart: SER_BAR,
  lineChart: SER_LINE,
  areaChart: SER_AREA,
  pieChart: SER_PIE,
  doughnutChart: SER_PIE,
  scatterChart: SER_SCATTER,
};

const CHARTS = new Set(Object.keys(SER));
const AXES = new Set(['catAx', 'valAx', 'dateAx', 'serAx']);
const NS_C = 'http://schemas.openxmlformats.org/drawingml/2006/chart';

/** Where a chart part breaks the schema's order, as readable lines; empty when it does not. */
export function chartOrderProblems(xml: string): string[] {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) return ['not well-formed'];
  const problems: string[] = [];
  const check = (parent: Element, order: string) => {
    const list = order.split(' ');
    let at = -1;
    for (const child of parent.children) {
      if (child.namespaceURI !== NS_C) continue;
      const i = list.indexOf(child.localName);
      if (i < 0) problems.push(`${parent.localName}: ${child.localName} not allowed`);
      else if (i < at) problems.push(`${parent.localName}: ${child.localName} out of order`);
      else at = i;
    }
  };
  for (const e of doc.getElementsByTagNameNS(NS_C, '*')) {
    const name = e.localName;
    if (name === 'ser') {
      const chart = e.parentElement?.localName ?? '';
      if (SER[chart]) check(e, SER[chart]);
      else problems.push(`ser in ${chart}`);
    } else if (name === 'plotArea') {
      // layout, the chart groups, then the axes
      let stage = 0;
      for (const child of e.children) {
        const n = child.localName;
        const s = n === 'layout' ? 0 : CHARTS.has(n) ? 1 : AXES.has(n) ? 2 : 3;
        if (s < stage) problems.push(`plotArea: ${n} out of order`);
        stage = Math.max(stage, s);
        if (s === 3 && n !== 'dTable' && n !== 'spPr' && n !== 'extLst')
          problems.push(`plotArea: ${n} not allowed`);
      }
    } else if (ORDER[name]) check(e, ORDER[name]);
  }
  return problems;
}
