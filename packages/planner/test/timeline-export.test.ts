import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, readXlsx, type Grid } from 'gridnova';

interface Task {
  id: number;
  name: string;
  start?: string;
  end?: string;
  color?: string;
}

let grid: Grid<Task>;
let host: HTMLElement;

afterEach(() => {
  grid?.destroy();
  host?.remove();
});

function make(rows: Task[], color?: string | ((t: Task) => string | undefined)) {
  host = document.createElement('div');
  document.body.appendChild(host);
  grid = createGrid<Task>(host, {
    columns: [
      { field: 'name' },
      { field: 'start', hidden: true },
      { field: 'end', hidden: true },
      {
        colId: 'plan',
        header: 'Plan',
        renderer: 'timeline',
        width: 300,
        timeline: { start: 'start', end: 'end', from: '2026-03-01', to: '2026-03-31', color },
      },
    ],
    rowData: rows,
    getRowId: (r) => r.id,
  });
}

const TASKS: Task[] = [
  { id: 1, name: 'Dig', start: '2026-03-02', end: '2026-03-04' },
  { id: 2, name: 'Sign', start: '2026-03-16' },
  { id: 3, name: 'Later' },
];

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

describe('timeline columns in exports', () => {
  it('writes each row’s dates as text in CSV and Excel', async () => {
    make(TASKS);
    expect(grid.getCsv().split('\r\n')).toEqual([
      'name,Plan',
      'Dig,"Mar 2, 2026 – Mar 4, 2026"',
      'Sign,"Mar 16, 2026"',
      'Later,',
    ]);
    const cells = await readXlsx(grid.getExcelBytes());
    expect(cells.slice(0, 3).map((r) => r.slice(0, 2))).toEqual([
      ['name', 'Plan'],
      ['Dig', 'Mar 2, 2026 – Mar 4, 2026'],
      ['Sign', 'Mar 16, 2026'],
    ]);
    expect(cells[3]?.[1] ?? null).toBe(null);
  });

  it('draws the bars on the printed page, with the dates for screen readers', () => {
    make(TASKS, (t) => (t.id === 1 ? '#16a34a' : 'red;} body{display:none'));
    const page = grid.getPrintHtml();
    expect(page).toContain(
      '<div class="tl"><span class="tl-bar b-0" role="img" aria-label="Mar 2, 2026 – Mar 4, 2026"></span></div>',
    );
    expect(page).toContain('.b-0 { left: 3.33%; width: 10%; background: #16a34a; }');
    expect(page).toContain('tl-bar tl-milestone b-1');
    // a colour that is not one is not written into the page
    expect(page).not.toContain('display:none');
    expect(page).toContain('.b-1 { left: 50%; background: #4f46e5; }');
    expect(page).not.toContain('style=');
  });

  it('draws the bars in the PDF instead of the dates', () => {
    make(TASKS);
    const pdf = new TextDecoder('latin1').decode(grid.getPdfBytes({ compress: false }));
    // the bar: a filled box in the accent colour
    expect(pdf).toMatch(/q 0\.31 0\.27 0\.9 rg [\d.]+ [\d.]+ [\d.]+ [\d.]+ re f Q/);
    // the milestone: a filled diamond
    expect(pdf).toMatch(/q 0\.31 0\.27 0\.9 rg [\d.]+ [\d.]+ m ([\d.]+ [\d.]+ l ){3}f Q/);
    expect(pdf).not.toContain('Mar 2, 2026');
  });

  it('draws a Gantt chart in Excel: a shape per bar, the dates kept but not shown', () => {
    make(TASKS, (t) => (t.id === 1 ? '#16a34a' : undefined));
    const files = parts(grid.getExcelBytes());
    const sheet = files.get('xl/worksheets/sheet1.xml')!;
    expect(sheet).toContain('<drawing r:id="rId3"/>');
    const drawing = files.get('xl/drawings/drawing1.xml')!;
    const anchors = drawing.match(/<xdr:twoCellAnchor[\s\S]*?<\/xdr:twoCellAnchor>/g)!;
    expect(anchors).toHaveLength(2); // the task without dates draws nothing
    const [dig, sign] = anchors;
    expect(dig).toContain('editAs="twoCell"');
    expect(dig).toContain('prst="rect"');
    expect(dig).toContain('<a:srgbClr val="16A34A"/>');
    expect(dig).toContain('descr="Mar 2, 2026 – Mar 4, 2026"');
    // in the Plan column (index 1), on the first data row (row 1, 0-based, under the header)
    const offs = (a: string, end: 'from' | 'to') => {
      const m = new RegExp(
        `<xdr:${end}><xdr:col>(\\d+)</xdr:col><xdr:colOff>(\\d+)</xdr:colOff><xdr:row>(\\d+)</xdr:row>`,
      ).exec(a)!;
      return [Number(m[1]), Number(m[2]), Number(m[3])];
    };
    // the axis is March (30 days) over 301 pixels (43 character units): days 1 to 4
    const px = 9525;
    expect(offs(dig, 'from')).toEqual([1, Math.round((301 / 30) * px), 1]);
    expect(offs(dig, 'to')).toEqual([1, Math.round(((301 * 4) / 30) * px), 1]);
    expect(sign).toContain('prst="diamond"');
    expect(sign).toContain('<a:srgbClr val="4F46E5"/>');
    expect(offs(sign, 'from')[2]).toBe(2);
    // the dates stay in the cells, under a format that hides them
    expect(files.get('xl/styles.xml')).toContain('formatCode=";;;"');
    expect(files.get('[Content_Types].xml')).toContain('/xl/drawings/drawing1.xml');
  });

  it('writes plain dates in Excel with timelineBars: false', () => {
    make(TASKS);
    const files = parts(grid.getExcelBytes({ timelineBars: false }));
    expect(files.has('xl/drawings/drawing1.xml')).toBe(false);
    expect(files.get('xl/styles.xml')).not.toContain(';;;');
  });
});
