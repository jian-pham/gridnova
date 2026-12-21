import { afterEach, describe, expect, it } from 'vitest';
import { buildXlsx, createGrid, readXlsxSheet, type Grid, type GridOptions } from '../src';

interface Row {
  id: number;
  name: string;
  qty: number;
  day?: string;
}

const hosts: HTMLElement[] = [];
const grids: Grid<Row>[] = [];

function make(options: Partial<GridOptions<Row>> = {}): Grid<Row> {
  const host = document.createElement('div');
  document.body.appendChild(host);
  hosts.push(host);
  const grid = createGrid<Row>(host, {
    columns: [{ field: 'name' }, { field: 'qty', type: 'number' }],
    rowData: [
      { id: 1, name: 'Ann', qty: 3, day: '2024-01-05' },
      { id: 2, name: 'Bob', qty: 1200, day: '2024-02-01' },
      { id: 3, name: 'Cy', qty: -4, day: '2024-03-01' },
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

/** The parts of a stored (uncompressed) zip, as text. */
function parts(bytes: Uint8Array): Map<string, string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const dec = new TextDecoder();
  const out = new Map<string, string>();
  let p = 0;
  while (view.getUint32(p, true) === 0x04034b50) {
    const size = view.getUint32(p + 18, true);
    const nameLen = view.getUint16(p + 26, true);
    const name = dec.decode(bytes.subarray(p + 30, p + 30 + nameLen));
    const start = p + 30 + nameLen;
    out.set(name, dec.decode(bytes.subarray(start, start + size)));
    p = start + size;
  }
  return out;
}

const sheetOf = (bytes: Uint8Array) => parts(bytes).get('xl/worksheets/sheet1.xml')!;
const stylesOf = (bytes: Uint8Array) => parts(bytes).get('xl/styles.xml')!;

const ruledQty = (
  conditionalFormats: NonNullable<GridOptions<Row>['columns']>[number]['conditionalFormats'],
): Partial<GridOptions<Row>> => ({
  columns: [{ field: 'name' }, { field: 'qty', type: 'number', conditionalFormats }],
});

describe("Excel export with conditionalFormats: 'rules'", () => {
  it('writes comparisons as cellIs rules with their look', () => {
    const grid = make(
      ruledQty([
        { condition: { op: 'gt', value: 1000 }, style: { color: '#dc2626', fontWeight: '700' } },
        { condition: { op: 'between', value: 1, value2: 10 }, className: 'gn-cf-good' },
      ]),
    );
    const bytes = grid.getExcelBytes({ conditionalFormats: 'rules' });
    const xml = sheetOf(bytes);
    // the last rule first: it wins in the grid where both apply
    expect(xml).toContain(
      '<conditionalFormatting sqref="B2:B4">' +
        '<cfRule type="cellIs" dxfId="0" priority="1" operator="between"><formula>1</formula><formula>10</formula></cfRule>' +
        '<cfRule type="cellIs" dxfId="1" priority="2" operator="greaterThan"><formula>1000</formula></cfRule>' +
        '</conditionalFormatting>',
    );
    // after the merges and before the dropdowns, as the schema orders them
    expect(xml.indexOf('<conditionalFormatting')).toBeGreaterThan(xml.indexOf('</sheetData>'));
    const styles = stylesOf(bytes);
    expect(styles).toContain(
      '<dxfs count="2"><dxf><font><color rgb="FF16A34A"/></font><fill><patternFill><bgColor rgb="FFE8F6ED"/></patternFill></fill></dxf>' +
        '<dxf><font><b/><color rgb="FFDC2626"/></font></dxf></dxfs>',
    );
  });

  it('keeps the default output and the static styles without the option', () => {
    const grid = make(
      ruledQty([{ condition: { op: 'gt', value: 1000 }, style: { color: '#dc2626' } }]),
    );
    expect(sheetOf(grid.getExcelBytes())).not.toContain('conditionalFormatting');
    const statics = sheetOf(grid.getExcelBytes({ includeCellStyles: true }));
    expect(statics).not.toContain('conditionalFormatting');
    expect(statics).toMatch(/<c r="B3" s="\d+"><v>1200<\/v>/);
    // as rules, the cell itself is plain: Excel colors it
    const ruled = sheetOf(
      grid.getExcelBytes({ includeCellStyles: true, conditionalFormats: 'rules' }),
    );
    expect(ruled).toContain('<c r="B3"><v>1200</v>');
  });

  it('guards comparisons Excel would pass on an empty cell', () => {
    const grid = make(ruledQty([{ condition: { op: 'lt', value: 5 }, style: { color: '#f00' } }]));
    // Excel reads an empty cell as 0 < 5; the grid does not
    expect(sheetOf(grid.getExcelBytes({ conditionalFormats: 'rules' }))).toContain(
      '<cfRule type="expression" dxfId="0" priority="1"><formula>AND(ISNUMBER(B2),B2&lt;5)</formula></cfRule>',
    );
  });

  it('writes text tests on the first cell, wildcards kept as text', () => {
    const grid = make({
      columns: [
        {
          field: 'name',
          conditionalFormats: [
            { condition: { op: 'contains', value: 'a*' }, style: { color: '#00f' } },
            { condition: { op: 'startsWith', value: 'B' }, style: { color: '#0f0' } },
            { condition: { op: 'equals', value: 'Cy' }, style: { color: '#f00' } },
            { condition: { op: 'blank' }, style: { backgroundColor: '#eee' } },
          ],
        },
        { field: 'qty', type: 'number' },
      ],
    });
    const xml = sheetOf(grid.getExcelBytes({ conditionalFormats: 'rules' }));
    expect(xml).toContain(
      '<cfRule type="containsBlanks" dxfId="0" priority="1"><formula>LEN(A2)=0</formula></cfRule>',
    );
    expect(xml).toContain('<formula>LOWER(A2)=&quot;cy&quot;</formula>');
    expect(xml).toContain(
      '<cfRule type="beginsWith" dxfId="2" priority="3" operator="beginsWith" text="B"><formula>LEFT(A2,LEN(&quot;B&quot;))=&quot;B&quot;</formula></cfRule>',
    );
    expect(xml).toContain(
      'operator="containsText" text="a*"><formula>NOT(ISERROR(SEARCH(&quot;a~*&quot;,A2)))</formula>',
    );
  });

  it('writes color scales, data bars and row formulas', () => {
    const grid = make({
      columns: [
        { field: 'name' },
        {
          field: 'qty',
          type: 'number',
          renderer: 'bar',
          conditionalFormats: [
            { colorScale: { colors: ['#ffffff', '#ff0000'] } },
            { formula: 'qty > 10 AND name <> "x"', style: { fontStyle: 'italic' } },
          ],
        },
      ],
    });
    const xml = sheetOf(grid.getExcelBytes({ conditionalFormats: 'rules' }));
    // a negative value: the bar starts at the lowest value, as in the grid
    expect(xml).toContain(
      '<cfRule type="dataBar" priority="1"><dataBar><cfvo type="min"/><cfvo type="max"/><color rgb="FF4F46E5"/></dataBar></cfRule>',
    );
    expect(xml).toContain(
      '<cfRule type="expression" dxfId="0" priority="2"><formula>AND(B2&gt;10,A2&lt;&gt;&quot;x&quot;)</formula></cfRule>',
    );
    expect(xml).toContain(
      '<cfRule type="colorScale" priority="3"><colorScale><cfvo type="min"/><cfvo type="max"/><color rgb="FFFFFFFF"/><color rgb="FFFF0000"/></colorScale></cfRule>',
    );
  });

  it('leaves a column with a rule Excel cannot hold to the static styles', () => {
    const grid = make(
      ruledQty([
        { condition: { op: 'gt', value: 1000 }, style: { color: '#dc2626' } },
        { when: (p) => (p.value as number) < 0, style: { color: '#00f' } },
      ]),
    );
    const xml = sheetOf(
      grid.getExcelBytes({ conditionalFormats: 'rules', includeCellStyles: true }),
    );
    expect(xml).not.toContain('conditionalFormatting');
    expect(xml).toMatch(/<c r="B3" s="\d+"><v>1200<\/v>/);
  });

  it('keeps group rows out of the ranges and compares dates by day', () => {
    const grid = make({
      columns: [
        { field: 'name' },
        {
          field: 'day',
          type: 'date',
          conditionalFormats: [
            { condition: { op: 'gte', value: '2024-02-01' }, style: { color: '#f00' } },
            { condition: { op: 'equals', value: '2024-01-05' }, style: { color: '#0f0' } },
          ],
        },
      ],
    });
    grid.setGroupBy(['name']);
    grid.expandAll();
    const xml = sheetOf(grid.getExcelBytes({ conditionalFormats: 'rules' }));
    expect(xml).toContain('<conditionalFormatting sqref="B3 B5 B7">');
    expect(xml).toContain('<formula>AND(ISNUMBER(B3),INT(B3)=45296)</formula>');
    expect(xml).toContain('operator="greaterThanOrEqual"><formula>45323</formula>');
  });

  it('opens again with readXlsx', async () => {
    const grid = make(
      ruledQty([{ condition: { op: 'gt', value: 1000 }, style: { color: '#f00' } }]),
    );
    const sheet = await readXlsxSheet(grid.getExcelBytes({ conditionalFormats: 'rules' }));
    expect(sheet.cells[2]).toEqual(['Bob', 1200]);
  });

  it('buildXlsx takes rules of your own, first one first', () => {
    const bytes = buildXlsx({
      name: 'S',
      columns: [{ header: 'A' }],
      rows: [[1], [2], [3]],
      conditionalFormats: [
        {
          col: 0,
          rows: [[1, 2]],
          rules: [
            { type: 'expression', formula: 'A3>1', format: { bold: true }, stop: true },
            { type: 'notContainsBlanks', format: { italic: true } },
          ],
        },
      ],
    });
    expect(sheetOf(bytes)).toContain(
      '<conditionalFormatting sqref="A3:A4"><cfRule type="expression" dxfId="0" priority="1" stopIfTrue="1"><formula>A3&gt;1</formula></cfRule>' +
        '<cfRule type="notContainsBlanks" dxfId="1" priority="2"><formula>LEN(A3)&gt;0</formula></cfRule></conditionalFormatting>',
    );
  });
});
