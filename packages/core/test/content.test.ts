import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type Grid, type GridOptions } from '../src';

interface Row {
  id: number;
  region: string | null;
  name: string;
  qty: number;
}

let host: HTMLElement;
let grid: Grid<Row>;

const rows = (): Row[] => [
  { id: 1, region: 'North', name: 'a', qty: 1 },
  { id: 2, region: 'North', name: 'b', qty: 2 },
  { id: 3, region: 'North', name: 'c', qty: 3 },
  { id: 4, region: 'South', name: 'd', qty: 4 },
  { id: 5, region: null, name: 'e', qty: 5 },
  { id: 6, region: null, name: 'f', qty: 6 },
];

function make(options: Partial<GridOptions<Row>> = {}): Grid<Row> {
  host = document.createElement('div');
  document.body.appendChild(host);
  return createGrid<Row>(host, {
    columns: [
      { field: 'region', merge: true },
      { field: 'name' },
      { field: 'qty', type: 'number' },
    ],
    rowData: rows(),
    getRowId: (r) => r.id,
    ...options,
  });
}

afterEach(() => {
  grid.destroy();
  host.remove();
});

const cell = (row: number, col: number) =>
  host.querySelector<HTMLElement>(`.gn-row[data-r="${row}"] .gn-cell[data-c="${col}"]`)!;

describe('cell content', () => {
  it('inserts { html } as markup and plain strings as text', () => {
    grid = make({
      columns: [
        { field: 'name', renderer: (p) => ({ html: `<b class="tag">${p.value}</b>` }) },
        { field: 'region', renderer: (p) => `<i>${p.value}</i>` },
      ],
    });
    expect(cell(0, 0).querySelector('b.tag')?.textContent).toBe('a');
    expect(cell(0, 1).textContent).toBe('<i>North</i>');
    expect(cell(0, 1).querySelector('i')).toBeNull();
  });

  it('takes { html } in header renderers', () => {
    grid = make({
      columns: [{ field: 'name', headerRenderer: () => ({ html: '<em>Name</em>' }) }],
    });
    expect(host.querySelector('.gn-header-leaf em')?.textContent).toBe('Name');
  });
});

describe('merged cells', () => {
  it('starts a merge after a row whose cell sits under a colSpan', () => {
    // row 0 is a section row: its name cell spans the region column, as in a grouped report
    grid = make({
      columns: [
        { field: 'name', colSpan: (p) => (p.row.id === 1 ? 2 : 1) },
        { field: 'region', merge: true },
      ],
    });
    expect(cell(1, 1).classList.contains('gn-cell-merged')).toBe(true);
    expect(cell(1, 1).textContent).toBe('North');
    expect(cell(2, 1).classList.contains('gn-cell-merged-cont')).toBe(true);
  });

  it('stretches the first cell of a run and empties the others', () => {
    grid = make();
    const first = cell(0, 0);
    expect(first.classList.contains('gn-cell-merged')).toBe(true);
    expect(first.style.height).toBe(`${3 * 34}px`);
    expect(cell(1, 0).classList.contains('gn-cell-merged-cont')).toBe(true);
    expect(cell(1, 0).textContent).toBe('');
    expect(cell(3, 0).classList.contains('gn-cell-merged')).toBe(false); // single South
    expect(cell(4, 0).classList.contains('gn-cell-merged')).toBe(false); // blanks never merge
  });

  it('follows sorting and edits', () => {
    grid = make({ editable: true });
    grid.setSortModel([{ colId: 'qty', dir: 'desc' }]); // f e d c b a: North run is now rows 3..5
    expect(cell(3, 0).style.height).toBe(`${3 * 34}px`);
    grid.setValue(2, 'region', 'South'); // b leaves the North run, joins nothing (c, a around it)
    expect(cell(3, 0).classList.contains('gn-cell-merged')).toBe(false);
  });

  it('uses a custom rule', () => {
    grid = make({
      columns: [{ field: 'qty', merge: (a, b) => a.qty % 2 === b.qty % 2 }, { field: 'name' }],
    });
    expect(cell(0, 0).classList.contains('gn-cell-merged')).toBe(false);
  });

  it('focuses the row under the pointer, not the first row of the run', () => {
    grid = make({ editable: true });
    const merged = cell(0, 0);
    // jsdom puts every box at 0: the third row of the run starts at 2 * rowHeight
    merged.dispatchEvent(
      new MouseEvent('mousedown', { bubbles: true, button: 0, clientY: 2 * 34 + 5 }),
    );
    expect(grid.getFocusedCell()).toMatchObject({ rowIndex: 2, colIndex: 0 });
    // the merged cell shows the focus of the hidden rows under it
    expect(merged.classList.contains('gn-cell-focus')).toBe(true);
    expect(cell(2, 0).classList.contains('gn-cell-focus')).toBe(false);
    // the editor opens on the merged cell and writes to the focused row
    expect(grid.startEditing()).toBe(true);
    const input = merged.querySelector<HTMLInputElement>('input.gn-editor')!;
    input.value = 'West';
    grid.stopEditing();
    expect(grid.getDisplayedRows().map((r) => r.region)).toEqual([
      'North',
      'North',
      'West',
      'South',
      null,
      null,
    ]);
  });

  it('moves over a whole merged cell with the arrow keys', () => {
    grid = make({ enableRangeSelection: true });
    const key = (k: string, shiftKey = false) =>
      grid.elements.scroller.dispatchEvent(
        new KeyboardEvent('keydown', { key: k, shiftKey, bubbles: true }),
      );
    grid.setFocusedCell(0, 0);
    key('ArrowDown');
    expect(grid.getFocusedCell()).toMatchObject({ rowIndex: 3, colIndex: 0 });
    key('ArrowUp'); // into the merged cell from below
    expect(grid.getFocusedCell()).toMatchObject({ rowIndex: 2 });
    key('ArrowUp'); // out of the top: nowhere to go
    expect(grid.getFocusedCell()).toMatchObject({ rowIndex: 0 });
  });

  it('draws a range with one outline: unfilled active cell, square on the last cell', () => {
    grid = make({ enableRangeSelection: true, editable: true });
    grid.setFocusedCell(3, 1);
    for (const k of ['ArrowDown', 'ArrowRight'])
      grid.elements.scroller.dispatchEvent(
        new KeyboardEvent('keydown', { key: k, shiftKey: true, bubbles: true }),
      );
    const start = cell(3, 1);
    expect(start.classList.contains('gn-cell-range-active')).toBe(true);
    expect(start.classList.contains('gn-cell-range')).toBe(false);
    expect(cell(4, 2).classList.contains('gn-cell-range')).toBe(true);
    expect(host.querySelectorAll('.gn-cell-focus')).toHaveLength(0);
    const handles = [...host.querySelectorAll<HTMLElement>('.gn-range-handle')];
    expect(handles.filter((h) => !h.hidden)).toHaveLength(1);
    // back to a single cell: the focus outline returns
    grid.setFocusedCell(3, 1);
    expect(start.classList.contains('gn-cell-focus')).toBe(true);
    expect(start.classList.contains('gn-cell-range-active')).toBe(false);
  });

  it('grows a range to take whole merged cells', () => {
    grid = make({ enableRangeSelection: true });
    grid.setFocusedCell(1, 1);
    grid.elements.scroller.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowLeft', shiftKey: true, bubbles: true }),
    );
    expect(grid.getSelectedRange()).toEqual({ startRow: 0, endRow: 2, startCol: 0, endCol: 1 });
    // a single merged cell is not a range
    grid.setFocusedCell(1, 0);
    expect(grid.getSelectedRange()).toEqual({ startRow: 1, endRow: 1, startCol: 0, endCol: 0 });
  });
});

describe('icons', () => {
  const svg = '<svg viewBox="0 0 24 24"><path d="M12 19V5"/></svg>';

  it('uses SVG as a mask and other markup as DOM', () => {
    grid = make({
      checkboxColumn: true,
      icons: { sort: svg, check: '<i class="fa fa-check"></i>' },
    });
    expect(grid.root.style.getPropertyValue('--gn-icon-arrow')).toContain('data:image/svg+xml');
    grid.selectRows([1]);
    const box = host.querySelector('.gn-row[data-r="0"] .gn-checkbox')!;
    expect(box.querySelector('.gn-icon-check i.fa-check')).not.toBeNull();
    expect(box.classList.contains('gn-has-icon-check')).toBe(true);
  });

  it('calls a factory for each icon', () => {
    let calls = 0;
    grid = make({
      icons: {
        sort: () => {
          calls++;
          const s = document.createElement('span');
          s.className = 'my-sort';
          return s;
        },
      },
    });
    grid.setSortModel([{ colId: 'qty', dir: 'asc' }]);
    expect(host.querySelector('.gn-sort .my-sort')).not.toBeNull();
    expect(calls).toBeGreaterThan(0);
  });

  it('marks a required column with * or with icons.required', () => {
    const columns = [{ field: 'name', required: true }, { field: 'qty' }] as const;
    const marks = () => [...host.querySelectorAll<HTMLElement>('.gn-header-leaf .gn-required')];
    grid = make({ columns: [...columns] });
    expect(marks().map((m) => m.textContent)).toEqual(['*']);
    expect(marks()[0].parentElement!.getAttribute('aria-required')).toBe('true');

    grid.setOptions({ icons: { required: svg } });
    expect(marks().map((m) => m.textContent)).toEqual(['']);
    expect(marks()[0].classList.contains('gn-required-mask')).toBe(true);
    expect(grid.root.style.getPropertyValue('--gn-icon-required')).toContain('data:image/svg+xml');

    grid.setOptions({ icons: { required: '<i class="fa fa-asterisk"></i>' } });
    expect(marks()[0].querySelector('.gn-icon-required i.fa-asterisk')).not.toBeNull();
    expect(marks()[0].classList.contains('gn-required-mask')).toBe(false);

    grid.setOptions({ icons: undefined });
    expect(marks().map((m) => m.textContent)).toEqual(['*']);
  });
});

describe('cell and row styles', () => {
  it('applies cellStyle, rowStyle and marks rich content for centering', () => {
    grid = make({
      columns: [
        {
          field: 'qty',
          type: 'number',
          cellStyle: (p) =>
            (p.value as number) > 2 ? { color: 'red', '--accent': 'blue' } : undefined,
        },
        { field: 'name', renderer: (p) => ({ html: `<b>${p.value}</b>` }) },
        { field: 'region', cellStyle: { fontWeight: '600' } },
      ],
      rowStyle: (n) => (n.data.id === 1 ? { opacity: '0.5' } : undefined),
    });
    expect(cell(0, 0).style.color).toBe('');
    expect(cell(2, 0).style.color).toBe('red');
    expect(cell(2, 0).style.getPropertyValue('--accent')).toBe('blue');
    expect(cell(0, 2).style.fontWeight).toBe('600');
    expect(cell(0, 1).classList.contains('gn-cell-rich')).toBe(true);
    expect(cell(0, 2).classList.contains('gn-cell-rich')).toBe(false);
    expect(host.querySelector<HTMLElement>('.gn-row[data-r="0"]')!.style.opacity).toBe('0.5');
  });
});

describe('mounted content', () => {
  it('mounts into cells and cleans up when cells go away', () => {
    const live = new Set<string>();
    grid = make({
      columns: [
        {
          field: 'name',
          renderer: (p) => ({
            mount: (el) => {
              el.textContent = `[${p.value}]`;
              live.add(p.value as string);
              return () => live.delete(p.value as string);
            },
          }),
        },
      ],
    });
    expect(cell(0, 0).textContent).toBe('[a]');
    expect(cell(0, 0).classList.contains('gn-cell-rich')).toBe(true);
    expect(live.size).toBe(6);
    grid.setRowData([{ id: 9, region: 'X', name: 'z', qty: 1 }]);
    expect([...live]).toEqual(['z']);
    grid.destroy();
    expect(live.size).toBe(0);
  });

  it('passes renderer output through adaptContent', () => {
    grid = make({
      columns: [{ field: 'name', renderer: (p) => ({ tag: p.value }) as never }],
      adaptContent: (out) =>
        out && typeof out === 'object' && 'tag' in out
          ? `<${(out as { tag: string }).tag}>`
          : (out as never),
    });
    expect(cell(0, 0).textContent).toBe('<a>');
  });
});
