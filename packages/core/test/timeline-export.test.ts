import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, readXlsx, type Grid } from '../src';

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
});
