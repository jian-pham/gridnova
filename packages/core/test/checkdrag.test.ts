import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type Grid } from '../src';

interface Row {
  id: number;
  name: string;
}

let host: HTMLElement;
let grid: Grid<Row>;

function make(): Grid<Row> {
  host = document.createElement('div');
  document.body.appendChild(host);
  return createGrid<Row>(host, {
    columns: [{ field: 'name' }],
    rowData: Array.from({ length: 8 }, (_, i) => ({ id: i + 1, name: `R${i + 1}` })),
    getRowId: (r) => r.id,
    checkboxColumn: true,
    statusColumn: true,
    rowSelection: 'multiple',
  });
}

afterEach(() => {
  grid?.destroy();
  host?.remove();
});

const checkCell = (r: number) =>
  host.querySelector<HTMLElement>(`.gn-row[data-r="${r}"] .gn-cell-check`)!;
const selected = () => grid.getSelectedRows().map((r) => r.id);

function press(r: number, shiftKey = false) {
  checkCell(r).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, shiftKey }));
}
/** jsdom has no layout: elementFromPoint is stubbed to the cell the pointer is over. */
function moveTo(r: number) {
  const original = document.elementFromPoint;
  document.elementFromPoint = () => checkCell(r);
  document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 5, clientY: 5 }));
  document.elementFromPoint = original;
}
const release = () => document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));

describe('dragging down the checkbox column', () => {
  it('selects every row it passes', () => {
    grid = make();
    press(1);
    expect(selected()).toEqual([2]);
    moveTo(4);
    expect(selected()).toEqual([2, 3, 4, 5]);
    release();
    moveTo(6); // after release the pointer no longer selects
    expect(selected()).toEqual([2, 3, 4, 5]);
  });

  it('gives back rows the drag leaves again, and works upwards', () => {
    grid = make();
    grid.selectRows([8]);
    press(5);
    moveTo(7);
    expect(selected()).toEqual([6, 7, 8]);
    moveTo(2); // back up past the start: 7 and 8 return to what they were
    expect(selected()).toEqual([3, 4, 5, 6, 8]);
    release();
  });

  it('deselects when it starts on a selected row', () => {
    grid = make();
    grid.selectAll();
    press(2);
    moveTo(4);
    release();
    expect(selected()).toEqual([1, 2, 6, 7, 8]);
  });

  it('Shift+click sets the rows from the last one clicked', () => {
    grid = make();
    press(1);
    release();
    press(5, true);
    release();
    expect(selected()).toEqual([2, 3, 4, 5, 6]);
  });

  it('a plain click still toggles one row', () => {
    grid = make();
    press(3);
    release();
    press(3);
    release();
    expect(selected()).toEqual([]);
  });
});

describe('status column', () => {
  it('explains its marks in tooltips', () => {
    grid = make();
    const g = (grid as any).core;
    grid.setValue(1, 'name', 'changed');
    const header = host.querySelector<HTMLElement>('.gn-header-leaf[data-col-id="__status"]')!;
    expect(g.tooltip.contentOf(header).text).toContain('I added');
    const cell = host.querySelector<HTMLElement>('.gn-row[data-r="0"] .gn-cell-status')!;
    expect(g.tooltip.contentOf(cell).text).toBe('Changed, not saved yet');
  });
});
