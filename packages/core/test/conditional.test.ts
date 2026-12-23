import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type ColumnDef, type Grid } from '../src';

interface Row {
  id: number;
  name: string;
  qty: number;
  status: string;
}

let host: HTMLElement;
let grid: Grid<Row>;

function make(qty: Partial<ColumnDef<Row>>): Grid<Row> {
  host = document.createElement('div');
  document.body.appendChild(host);
  return createGrid<Row>(host, {
    columns: [{ field: 'name' }, { field: 'qty', type: 'number', ...qty }, { field: 'status' }],
    rowData: [
      { id: 1, name: 'a', qty: 0, status: 'ok' },
      { id: 2, name: 'b', qty: 50, status: 'late' },
      { id: 3, name: 'c', qty: 100, status: 'late' },
    ],
    getRowId: (r) => r.id,
    editable: true,
  });
}

afterEach(() => {
  grid?.destroy();
  host?.remove();
});

const cell = (r: number) =>
  host.querySelector<HTMLElement>(`.gn-row[data-r="${r}"] .gn-cell[aria-colindex="2"]`)!;

describe('conditional formats', () => {
  it('apply classes and styles by condition, formula and function', () => {
    grid = make({
      conditionalFormats: [
        { condition: { op: 'gte', value: 50 }, className: 'gn-cf-good' },
        { formula: 'status = "late" AND qty > 60', style: { fontWeight: '700' } },
        { when: (p) => p.value === 0, className: 'gn-cf-bad' },
      ],
    });
    expect(cell(0).classList.contains('gn-cf-bad')).toBe(true);
    expect(cell(1).classList.contains('gn-cf-good')).toBe(true);
    expect(cell(1).style.fontWeight).toBe('');
    expect(cell(2).style.fontWeight).toBe('700');
  });

  it('stop at a rule with stop: true, and follow edits', () => {
    grid = make({
      conditionalFormats: [
        { condition: { op: 'gt', value: 10 }, className: 'gn-cf-warn', stop: true },
        { className: 'gn-cf-strong' },
      ],
    });
    expect(cell(1).className).toContain('gn-cf-warn');
    expect(cell(1).className).not.toContain('gn-cf-strong');
    expect(cell(0).className).toContain('gn-cf-strong');
    grid.setValue(1, 'qty', 20);
    expect(cell(0).className).toContain('gn-cf-warn');
  });

  it('color cells on a scale over the column', () => {
    grid = make({ conditionalFormats: [{ colorScale: { colors: ['white', 'green'] } }] });
    const color = (r: number) => cell(r).style.getPropertyValue('--gn-cf-color');
    expect(cell(0).classList.contains('gn-cf-scale')).toBe(true);
    expect(color(0)).toBe('color-mix(in srgb, green 0%, white)');
    expect(color(1)).toBe('color-mix(in srgb, green 50%, white)');
    expect(color(2)).toBe('color-mix(in srgb, green 100%, white)');
  });

  it('set the text color that reads on a scale of hex colors, and leave others alone', () => {
    const text = (r: number) => cell(r).style.getPropertyValue('--gn-cf-text');
    grid = make({ conditionalFormats: [{ colorScale: { colors: ['#ffffff', '#1e3a8a'] } }] });
    expect([text(0), text(2)]).toEqual(['#111', '#fff']);
    grid.destroy();
    grid = make({ conditionalFormats: [{ colorScale: { colors: ['transparent', '#1e3a8a'] } }] });
    expect(text(2)).toBe('');
    expect(cell(2).classList.contains('gn-cf-scale-text')).toBe(false);
  });

  it('use three colors through the middle one', () => {
    grid = make({
      conditionalFormats: [
        { colorScale: { colors: ['red', 'yellow', 'green'], min: 0, max: 200 } },
      ],
    });
    expect(cell(1).style.getPropertyValue('--gn-cf-color')).toBe(
      'color-mix(in srgb, yellow 50%, red)',
    );
    expect(cell(2).style.getPropertyValue('--gn-cf-color')).toBe(
      'color-mix(in srgb, yellow 100%, red)',
    );
  });
});

describe('range-based looks after an edit', () => {
  it('redraw the other cells of the column', () => {
    grid = make({ conditionalFormats: [{ colorScale: { colors: ['white', 'green'] } }] });
    grid.setValue(3, 'qty', 200); // the range is now 0–200
    expect(cell(1).style.getPropertyValue('--gn-cf-color')).toBe(
      'color-mix(in srgb, green 25%, white)',
    );
  });
});
