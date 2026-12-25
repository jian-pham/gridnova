import { afterEach, describe, expect, it } from 'vitest';
import {
  buildXlsx,
  createGrid,
  getWorkbookBytes,
  type ExportChart,
  type Grid,
  type GridOptions,
} from 'gridnova';
import { packageProblems, zipParts } from '../../core/test/helpers/xlsxParts';
import { chartOrderProblems } from '../../core/test/helpers/chartSchema';

interface Row {
  id: number;
  month: string;
  sales: number;
  cost: number;
  margin: number;
}

const hosts: HTMLElement[] = [];
const grids: Grid<Row>[] = [];

function make(options: Partial<GridOptions<Row>> = {}): Grid<Row> {
  const host = document.createElement('div');
  document.body.appendChild(host);
  hosts.push(host);
  const grid = createGrid<Row>(host, {
    columns: [
      { field: 'month' },
      { field: 'sales', type: 'number' },
      { field: 'cost', type: 'number' },
      { field: 'margin', type: 'number' },
    ],
    rowData: [
      { id: 1, month: 'Jan', sales: 10, cost: 4, margin: 0.6 },
      { id: 2, month: 'Feb', sales: 12, cost: 5, margin: 0.58 },
      { id: 3, month: 'Mar', sales: 9, cost: 6, margin: 0.33 },
    ],
    getRowId: (r) => r.id,
    ...options,
  });
  grids.push(grid);
  return grid;
}

afterEach(() => {
  grids.splice(0).forEach((g) => g.destroy());
  hosts.splice(0).forEach((h) => h.remove());
});

const all = { startRow: 0, endRow: 2, startCol: 0, endCol: 3 };

/** A stand-in for a chart drawn on a canvas (jsdom has none): a 1 × 1 PNG. */
const picture: ExportChart = {
  toCanvas: async () =>
    ({
      width: 2,
      height: 2,
      toDataURL: () =>
        'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    }) as unknown as HTMLCanvasElement,
};

/** Every element of a chart part that the 2006 schema orders, in the order found. */
const tags = (xml: string) => [...xml.matchAll(/<(c:[A-Za-z]+)/g)].map((m) => m[1]);

describe('native Excel charts', () => {
  it('writes a bar chart over the exported cells, with its parts wired up', () => {
    const grid = make();
    const chart = grid.openChart({ type: 'bar', range: all, title: 'Sales' })!;
    chart.setFormat({ colors: { sales: '#0f766e' }, hidden: ['margin'], yTitle: 'EUR' });
    // pictures stay the default: the sync export leaves the chart out, as before
    expect(zipParts(grid.getExcelBytes({ charts: [chart] })).has('xl/charts/chart1.xml')).toBe(
      false,
    );
    const parts = zipParts(grid.getExcelBytes({ charts: [chart], chartFormat: 'native' }));
    expect(packageProblems(parts)).toEqual([]);
    const xml = parts.get('xl/charts/chart1.xml')!;
    expect(xml).toContain('<c:barChart><c:barDir val="col"/><c:grouping val="clustered"/>');
    // categories and values point to the cells, with the grid's values cached
    expect(xml).toContain("<c:f>'Sheet1'!$A$2:$A$4</c:f>");
    expect(xml).toContain("<c:f>'Sheet1'!$B$2:$B$4</c:f>");
    expect(xml).toContain("<c:f>'Sheet1'!$C$2:$C$4</c:f>");
    expect(xml).not.toContain('$D$2'); // the hidden series
    expect(xml).toContain('<c:pt idx="1"><c:v>12</c:v></c:pt>');
    expect(xml).toContain('<c:pt idx="2"><c:v>Mar</c:v></c:pt>');
    expect(xml).toContain('<a:srgbClr val="0F766E"/>');
    expect(xml).toContain('<a:t>Sales</a:t>');
    expect(xml).toContain('<a:t>EUR</a:t>');
    expect(xml).toContain('<c:legendPos val="t"/>');
    // the sheet's drawing holds a chart frame, related to the chart part
    expect(parts.get('xl/worksheets/sheet1.xml')).toContain('<drawing r:id="rId3"/>');
    expect(parts.get('xl/drawings/drawing1.xml')).toContain(
      '<c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="rId1"/>',
    );
    expect(parts.get('xl/drawings/_rels/drawing1.xml.rels')).toContain(
      'relationships/chart" Target="../charts/chart1.xml"/>',
    );
    expect(parts.get('[Content_Types].xml')).toContain(
      '<Override PartName="/xl/charts/chart1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>',
    );
    // placed after an empty row under the data: rows 1-4 used, row 6 holds it (0-based 5)
    expect(parts.get('xl/drawings/drawing1.xml')).toContain('<xdr:row>5</xdr:row>');
  });

  it('writes elements in the order the chart schema asks', () => {
    const grid = make();
    const chart = grid.openChart({ type: 'line', range: all })!;
    chart.setFormat({ dataLabels: true, yMin: 0, yMax: 20, xTitle: 'Month', legend: 'bottom' });
    const xml = zipParts(grid.getExcelBytes({ charts: [chart], chartFormat: 'native' })).get(
      'xl/charts/chart1.xml',
    )!;
    const t = tags(xml);
    const order = (...names: string[]) => {
      const at = names.map((n) => t.indexOf(n));
      expect(at.every((x) => x >= 0)).toBe(true);
      expect([...at].sort((a, b) => a - b)).toEqual(at);
    };
    order('c:roundedCorners', 'c:chart', 'c:plotArea', 'c:legend', 'c:plotVisOnly');
    order('c:lineChart', 'c:grouping', 'c:ser', 'c:axId', 'c:catAx');
    expect(xml).toMatch(
      /<\/c:ser><c:dLbls>(?:(?!<\/c:dLbls>).)*<\/c:dLbls><c:marker val="1"\/><c:axId val="1"\/>/,
    );
    expect(xml).toContain('<c:marker><c:symbol val="none"/></c:marker><c:cat>');
    const ser = tags(xml.slice(xml.indexOf('<c:ser>'), xml.indexOf('</c:ser>')));
    const inSer = ['c:idx', 'c:order', 'c:tx', 'c:spPr', 'c:marker', 'c:cat', 'c:val', 'c:smooth'];
    expect(ser.filter((x) => inSer.includes(x))).toEqual(inSer);
    const val = tags(xml.slice(xml.indexOf('<c:valAx>'), xml.indexOf('</c:valAx>')));
    const inVal = ['c:axId', 'c:scaling', 'c:orientation', 'c:max', 'c:min', 'c:delete', 'c:axPos'];
    expect(val.slice(1, 8)).toEqual(inVal);
    expect(xml).toContain('<c:showVal val="1"/>');
    expect(xml).toContain('<c:legendPos val="b"/>');
    expect(xml).toContain('<a:t>Month</a:t>');
    // the default title is the series names
    expect(xml).toContain('<a:t>sales, cost, margin</a:t>');
  });

  it('writes a combo with a secondary axis as Excel does', () => {
    const grid = make();
    const chart = grid.openChart({
      type: 'combo',
      range: all,
      series: { margin: { type: 'line', axis: 'secondary' } },
    })!;
    const xml = zipParts(grid.getExcelBytes({ charts: [chart], chartFormat: 'native' })).get(
      'xl/charts/chart1.xml',
    )!;
    // sales as bars, cost as a line on the first axis, margin a line on the second
    expect(xml.match(/<c:barChart>/g)).toHaveLength(1);
    expect(xml.match(/<c:lineChart>/g)).toHaveLength(2);
    expect(xml).toMatch(/<c:barChart>.*\$B\$2.*<\/c:barChart>/);
    expect(xml).toMatch(
      /<c:lineChart>(?:(?!<\/c:lineChart>).)*\$D\$2.*?<c:axId val="3"\/><c:axId val="4"\/><\/c:lineChart>/,
    );
    expect(xml).toContain('<c:axPos val="r"/>');
    expect(xml).toContain('<c:crosses val="max"/>');
    expect(xml.match(/<c:valAx>/g)).toHaveLength(2);
    expect(xml.match(/<c:catAx>/g)).toHaveLength(2);
  });

  it('writes a pie of the first series, colored by category', () => {
    const grid = make();
    const chart = grid.openChart({ type: 'pie', range: all })!;
    chart.setFormat({ colors: { Feb: 'rgb(255, 0, 0)' } });
    const xml = zipParts(grid.getExcelBytes({ charts: [chart], chartFormat: 'native' })).get(
      'xl/charts/chart1.xml',
    )!;
    expect(xml).toContain('<c:pieChart><c:varyColors val="1"/>');
    expect(xml.match(/<c:ser>/g)).toHaveLength(1);
    expect(xml).toContain(
      '<c:dPt><c:idx val="1"/><c:bubble3D val="0"/><c:spPr><a:solidFill><a:srgbClr val="FF0000"/>',
    );
    expect(xml).toContain('<c:legendPos val="r"/>');
    expect(xml).not.toContain('c:valAx');
  });

  it('keeps other kinds and charts it cannot point to cells as pictures', async () => {
    const grid = make();
    const area = grid.openChart({ type: 'radar', range: all })!;
    const bar = grid.openChart({ type: 'bar', range: all })!;
    // other kinds are left out of the sync export (no canvas), as before
    const sync = zipParts(grid.getExcelBytes({ charts: [area, bar], chartFormat: 'native' }));
    expect([...sync.keys()].filter((k) => k.startsWith('xl/charts/'))).toEqual([
      'xl/charts/chart1.xml',
    ]);
    // with the async export the radar chart is a picture
    (area as { toCanvas: ExportChart['toCanvas'] }).toCanvas = picture.toCanvas;
    const parts = zipParts(
      await grid.getExcelBytesAsync({ charts: [area, bar], chartFormat: 'native' }),
    );
    expect(packageProblems(parts)).toEqual([]);
    expect(parts.has('xl/media/image1.png')).toBe(true);
    expect(parts.has('xl/charts/chart1.xml')).toBe(true);
    const drawing = parts.get('xl/drawings/drawing1.xml')!;
    // the picture in row 6, the chart in row 8, in the order given
    expect(drawing).toMatch(/<xdr:pic>/);
    expect(drawing.indexOf('<xdr:row>5</xdr:row>')).toBeLessThan(
      drawing.indexOf('<xdr:row>7</xdr:row>'),
    );
    const rels = parts.get('xl/drawings/_rels/drawing1.xml.rels')!;
    expect(rels).toContain(
      'Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image"',
    );
    expect(rels).toContain(
      'Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart"',
    );
    // a sort that turns the chart's rows round: it cannot follow the cells
    grid.setSortModel([{ colId: 'sales', dir: 'desc' }]);
    const sorted = zipParts(grid.getExcelBytes({ charts: [bar], chartFormat: 'native' }));
    expect(sorted.has('xl/charts/chart1.xml')).toBe(true); // display order: still one run
    grid.setColumnVisible('cost', false);
    const without = zipParts(
      grid.getExcelBytes({ charts: [bar], chartFormat: 'native', columns: ['month', 'sales'] }),
    );
    expect(without.has('xl/charts/chart1.xml')).toBe(false);
  });

  it('numbers charts across the sheets of a workbook', () => {
    const a = make();
    const b = make();
    const ca = a.openChart({ type: 'bar', range: all })!;
    const cb = b.openChart({ type: 'line', range: all })!;
    const parts = zipParts(
      getWorkbookBytes([
        { grid: a, sheetName: 'One', options: { charts: [ca], chartFormat: 'native' } },
        // a chart of another grid is not over this sheet's cells
        { grid: b, sheetName: 'Two', options: { charts: [cb, ca], chartFormat: 'native' } },
      ]),
    );
    expect(packageProblems(parts)).toEqual([]);
    expect(parts.get('xl/charts/chart1.xml')).toContain("'One'!$B$2:$B$4");
    expect(parts.get('xl/charts/chart2.xml')).toContain("'Two'!$B$2:$B$4");
    expect(parts.has('xl/charts/chart3.xml')).toBe(false);
  });

  it('writes charts given to buildXlsx', () => {
    const parts = zipParts(
      buildXlsx({
        name: 'S',
        columns: [
          { header: 'x', width: 70 },
          { header: 'y', numFmt: '0.0' },
        ],
        rows: [['a', 1], ['b', { formula: 'B2*2', value: 2 }], [], []],
        charts: [
          {
            row: 3,
            col: 0,
            width: 300,
            height: 200,
            type: 'bar',
            categories: { col: 0, from: 0, to: 1 },
            series: [{ name: 'y', values: { col: 1, from: 0, to: 1 } }],
          },
        ],
      }),
    );
    expect(packageProblems(parts)).toEqual([]);
    const xml = parts.get('xl/charts/chart1.xml')!;
    // a formula's cached result; the column's number format
    expect(xml).toContain('<c:pt idx="1"><c:v>2</c:v></c:pt>');
    expect(xml).toContain('<c:formatCode>0.0</c:formatCode>');
    expect(xml).toContain('<c:autoTitleDeleted val="1"/>');
    expect(xml).not.toContain('<c:legend>'); // one series
    // the row grows to the chart; 302 px run over 70 + 98 + 64 + 64 px into the fifth column
    const sheet = parts.get('xl/worksheets/sheet1.xml')!;
    expect(sheet).toMatch(/<row r="5" ht="153" customHeight="1">/);
    const drawing = parts.get('xl/drawings/drawing1.xml')!;
    expect(drawing).toContain(`<xdr:to><xdr:col>4</xdr:col><xdr:colOff>${6 * 9525}</xdr:colOff>`);
  });
});

describe('native Excel charts: more kinds', () => {
  const native = (grid: Grid<Row>, chart: ExportChart) =>
    zipParts(grid.getExcelBytes({ charts: [chart], chartFormat: 'native' }));

  it('writes every kind in the order the chart schema asks', () => {
    const kinds = [
      'bar',
      'line',
      'pie',
      'combo',
      'area',
      'scatter',
      'doughnut',
      'stackedBar',
      'percentBar',
      'stackedArea',
    ] as const;
    for (const type of kinds) {
      const grid = make();
      const chart = grid.openChart({ type, range: all, title: type })!;
      chart.setFormat({ dataLabels: true, xTitle: 'x', yTitle: 'y', yMin: 0, legend: 'bottom' });
      const parts = native(grid, chart);
      expect(packageProblems(parts), type).toEqual([]);
      const xml = parts.get('xl/charts/chart1.xml');
      expect(xml, type).toBeDefined();
      expect(chartOrderProblems(xml!), type).toEqual([]);
    }
  });

  it('writes areas, over each other or stacked', () => {
    const grid = make();
    const area = grid.openChart({ type: 'area', range: all })!;
    area.setFormat({ colors: { sales: '#0f766e' } });
    let xml = native(grid, area).get('xl/charts/chart1.xml')!;
    expect(xml).toContain('<c:areaChart><c:grouping val="standard"/><c:varyColors val="0"/>');
    expect(xml.match(/<c:ser>/g)).toHaveLength(3);
    // see-through as the grid draws it, with its edge in full
    expect(xml).toContain(
      '<a:solidFill><a:srgbClr val="0F766E"><a:alpha val="22000"/></a:srgbClr></a:solidFill>',
    );
    expect(xml).not.toContain('<c:lineChart>');
    const stacked = grid.openChart({ type: 'stackedArea', range: all })!;
    stacked.setFormat({ colors: { sales: '#0f766e' } });
    xml = native(grid, stacked).get('xl/charts/chart1.xml')!;
    expect(xml).toContain('<c:areaChart><c:grouping val="stacked"/>');
    expect(xml).toContain('<a:alpha val="55000"/>');
    // a series drawn as an area in a bar chart: a combo of bars and an area
    const combo = grid.openChart({ type: 'bar', range: all, series: { cost: { type: 'area' } } })!;
    xml = native(grid, combo).get('xl/charts/chart1.xml')!;
    expect(xml).toMatch(/<c:barChart>.*<\/c:barChart><c:areaChart>.*\$C\$2.*<\/c:areaChart>/);
  });

  it('stacks bars, to 100% for the percent kind, on one axis', () => {
    const grid = make();
    const stacked = grid.openChart({
      type: 'stackedBar',
      range: all,
      series: { margin: { axis: 'secondary' } },
    })!;
    let xml = native(grid, stacked).get('xl/charts/chart1.xml')!;
    expect(xml).toContain('<c:barDir val="col"/><c:grouping val="stacked"/>');
    expect(xml).toContain('<c:gapWidth val="150"/><c:overlap val="100"/>');
    // the grid stacks every series on one axis, whatever a series asked for
    expect(xml.match(/<c:valAx>/g)).toHaveLength(1);
    expect(xml.match(/<c:barChart>/g)).toHaveLength(1);
    const percent = grid.openChart({ type: 'percentBar', range: all })!;
    percent.setFormat({ yMax: 50 });
    xml = native(grid, percent).get('xl/charts/chart1.xml')!;
    expect(xml).toContain('<c:grouping val="percentStacked"/>');
    expect(xml).toContain('<c:numFmt formatCode="0%" sourceLinked="0"/>');
    // the 100% axis is not fixed, as in the grid
    expect(xml).not.toContain('<c:max ');
  });

  it('writes a scatter of the first series against the others', () => {
    const grid = make();
    const chart = grid.openChart({ type: 'scatter', range: all })!;
    chart.setFormat({ colors: { cost: '#ff0000' } });
    const xml = native(grid, chart).get('xl/charts/chart1.xml')!;
    expect(xml).toContain('<c:scatterChart><c:scatterStyle val="lineMarker"/>');
    // sales is x; cost and margin are points over it, without a line between them
    expect(xml.match(/<c:ser>/g)).toHaveLength(2);
    expect(xml.match(/<c:xVal><c:numRef><c:f>'Sheet1'!\$B\$2:\$B\$4<\/c:f>/g)).toHaveLength(2);
    expect(xml).toContain("<c:yVal><c:numRef><c:f>'Sheet1'!$C$2:$C$4</c:f>");
    expect(xml).toContain("<c:yVal><c:numRef><c:f>'Sheet1'!$D$2:$D$4</c:f>");
    expect(xml).toContain('<a:ln w="19050"><a:noFill/></a:ln>');
    expect(xml).toContain('<c:symbol val="circle"/>');
    expect(xml).toContain('<a:srgbClr val="FF0000"/>');
    expect(xml.match(/<c:valAx>/g)).toHaveLength(2);
    expect(xml).not.toContain('<c:catAx>');
    expect(xml).not.toContain('<c:cat>');
    // one series: the points are numbered
    chart.setFormat({ hidden: ['cost', 'margin'] });
    const one = native(grid, chart).get('xl/charts/chart1.xml')!;
    expect(one).not.toContain('<c:xVal>');
    expect(one).toContain("<c:yVal><c:numRef><c:f>'Sheet1'!$B$2:$B$4</c:f>");
  });

  it('writes a doughnut with the grid hole and percent labels', () => {
    const grid = make();
    const chart = grid.openChart({ type: 'doughnut', range: all })!;
    chart.setFormat({ dataLabels: true });
    const xml = native(grid, chart).get('xl/charts/chart1.xml')!;
    expect(xml).toContain('<c:doughnutChart><c:varyColors val="1"/>');
    expect(xml).toContain('<c:firstSliceAng val="0"/><c:holeSize val="58"/></c:doughnutChart>');
    expect(xml).toContain('<c:showVal val="0"/>');
    expect(xml).toContain('<c:showPercent val="1"/>');
    expect(xml).toContain('<c:legendPos val="r"/>');
    expect(xml.match(/<c:ser>/g)).toHaveLength(1);
  });
});

describe('pie "Other" in native Excel charts', () => {
  /** 12 months; March is 0 and May below 0, so 10 slices are above zero. */
  const year = () => {
    const names = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
    return names.map((month, i) => ({
      id: i + 1,
      month,
      sales: i === 2 ? 0 : i === 4 ? -5 : 10 + i,
      cost: 1,
      margin: 0,
    }));
  };
  const range = { startRow: 0, endRow: 11, startCol: 0, endCol: 1 };

  it('folds the slices past the eighth into "Other" on a hidden sheet', () => {
    for (const type of ['pie', 'doughnut'] as const) {
      const grid = make({ rowData: year() });
      const chart = grid.openChart({ type, range })!;
      chart.setFormat({ colors: { Oct: '#00ff00' } });
      for (let i = 1; i <= 8; i++) chart.element.style.setProperty(`--gn-chart-${i}`, `#00000${i}`);
      const parts = zipParts(grid.getExcelBytes({ charts: [chart], chartFormat: 'native' }));
      expect(packageProblems(parts)).toEqual([]);
      const xml = parts.get('xl/charts/chart1.xml')!;
      expect(chartOrderProblems(xml)).toEqual([]);
      // the chart reads the hidden sheet's eight cells
      expect(xml).toContain("<c:cat><c:strRef><c:f>'Chart data'!$A$1:$A$8</c:f>");
      expect(xml).toContain("<c:val><c:numRef><c:f>'Chart data'!$B$1:$B$8</c:f>");
      expect(xml).toContain('<c:pt idx="7"><c:v>Other</c:v></c:pt>');
      // Jan Feb Apr Jun Jul Aug Sep kept; Oct Nov Dec folded: 19 + 20 + 21
      expect(xml).toContain('<c:pt idx="2"><c:v>Apr</c:v></c:pt>');
      expect(xml).toContain('<c:pt idx="7"><c:v>60</c:v></c:pt>');
      const book = parts.get('xl/workbook.xml')!;
      expect(book).toContain('<sheet name="Chart data" sheetId="2" state="hidden" r:id="rId2"/>');
      expect(book).toContain('<calcPr fullCalcOnLoad="1"/>');
      const helper = parts.get('xl/worksheets/sheet2.xml')!;
      expect(helper).toContain(`<c r="A1" t="str"><f>'Sheet1'!$A$2</f><v>Jan</v></c>`);
      expect(helper).toContain(`<c r="B3"><f>'Sheet1'!$B$5</f><v>13</v></c>`);
      expect(helper).toContain(
        `<c r="B8"><f>SUMIF('Sheet1'!$B$11:$B$13,&quot;&gt;0&quot;)</f><v>60</v></c>`,
      );
      expect(helper).toContain('<c r="A8" t="inlineStr"><is><t xml:space="preserve">Other</t>');
      // Oct is folded: its color is not used; the eighth slot is Other's
      expect(xml).not.toContain('00FF00');
      expect(xml.match(/<c:dPt>/g)).toHaveLength(8);
      expect(xml).toContain(
        '<c:dPt><c:idx val="7"/><c:bubble3D val="0"/><c:spPr><a:solidFill><a:srgbClr val="000008"/>',
      );
    }
  });

  it('colors slices by their place among those above zero, without folding eight', () => {
    const grid = make({ rowData: year().slice(0, 8) });
    const chart = grid.openChart({ type: 'pie', range: { ...range, endRow: 7 } })!;
    chart.setFormat({ colors: { Apr: '#00ff00' } });
    // the theme's slot colors, as the stylesheet gives them
    for (let i = 1; i <= 8; i++) chart.element.style.setProperty(`--gn-chart-${i}`, `#00000${i}`);
    const parts = zipParts(grid.getExcelBytes({ charts: [chart], chartFormat: 'native' }));
    const xml = parts.get('xl/charts/chart1.xml')!;
    // 6 slices above zero: every category is in the file, no hidden sheet
    expect(parts.has('xl/worksheets/sheet2.xml')).toBe(false);
    expect(xml).toContain("<c:f>'Sheet1'!$B$2:$B$9</c:f>");
    expect(xml).toContain(
      '<c:dPt><c:idx val="3"/><c:bubble3D val="0"/><c:spPr><a:solidFill><a:srgbClr val="00FF00"/>',
    );
    // March (0) and May (below 0) are not slices, so get no color
    expect(xml).not.toContain('<c:dPt><c:idx val="2"/>');
    expect(xml).not.toContain('<c:dPt><c:idx val="4"/>');
    expect(xml.match(/<c:dPt>/g)).toHaveLength(6);
    // the slices after the gaps take the next slots: Jun is the fourth slice
    expect(xml).toContain(
      '<c:dPt><c:idx val="5"/><c:bubble3D val="0"/><c:spPr><a:solidFill><a:srgbClr val="000004"/>',
    );
  });

  it('names the hidden sheet apart from the sheets and the lists', () => {
    const parts = zipParts(
      buildXlsx({
        name: 'Chart data',
        columns: [{ header: 'x' }, { header: 'y' }],
        rows: [...Array.from({ length: 10 }, (_, i) => [`c${i}`, i + 1]), [], []],
        validations: [{ col: 0, list: Array.from({ length: 80 }, (_, i) => `item ${i}`) }],
        charts: [
          {
            row: 11,
            col: 0,
            width: 300,
            height: 200,
            type: 'pie',
            other: 'Rest',
            categories: { col: 0, from: 0, to: 9 },
            series: [{ name: 'y', values: { col: 1, from: 0, to: 9 } }],
          },
        ],
      }),
    );
    expect(packageProblems(parts)).toEqual([]);
    const book = parts.get('xl/workbook.xml')!;
    expect(book).toContain('<sheet name="Lists" sheetId="2" state="hidden" r:id="rId2"/>');
    expect(book).toContain('<sheet name="Chart data (2)" sheetId="3" state="hidden" r:id="rId3"/>');
    expect(parts.get('xl/charts/chart1.xml')).toContain("'Chart data (2)'!$A$1:$A$8");
    expect(parts.get('xl/worksheets/sheet3.xml')).toContain(
      `<f>SUMIF('Chart data'!$B$9:$B$11,&quot;&gt;0&quot;)</f><v>27</v>`,
    );
  });
});
