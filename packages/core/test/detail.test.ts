import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGrid, type Grid, type GridOptions } from '../src';

interface Row {
  id: number;
  name: string;
  lines?: Array<{ sku: string }>;
}

let host: HTMLElement;
let grid: Grid<Row>;
const inner: Grid<{ sku: string }>[] = [];

function make(options: Partial<GridOptions<Row>> = {}): Grid<Row> {
  host = document.createElement('div');
  document.body.appendChild(host);
  return createGrid<Row>(host, {
    columns: [{ field: 'name' }],
    rowData: [
      { id: 1, name: 'Ann', lines: [{ sku: 'A-1' }, { sku: 'A-2' }] },
      { id: 2, name: 'Bob', lines: [] },
      { id: 3, name: 'Cid' },
    ],
    getRowId: (r) => r.id,
    detailRenderer: ({ data }) => {
      const div = document.createElement('div');
      div.className = 'lines';
      div.textContent = (data.lines ?? []).map((l) => l.sku).join(',');
      return div;
    },
    detailHeight: 100,
    ...options,
  });
}

afterEach(() => {
  inner.splice(0).forEach((g) => g.destroy());
  grid?.destroy();
  host?.remove();
  vi.restoreAllMocks();
});

const rowEl = (i: number) => host.querySelector<HTMLElement>(`.gn-row[data-r="${i}"]`)!;
const toggle = (i: number) => rowEl(i).querySelector<HTMLElement>('.gn-detail-toggle');
const panels = () => [...host.querySelectorAll<HTMLElement>('.gn-detail')];
const mousedown = (target: Element) =>
  target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));

describe('master–detail beside the special columns', () => {
  it('starts after them, with a gutter that carries the row state', () => {
    grid = make({ checkboxColumn: true, rowNumbers: true, statusColumn: true, editable: true });
    grid.setDetailOpen(1, true);
    const panel = panels()[0];
    // 36 checkbox + 50 row number + 34 status
    expect(panel.style.left).toBe('120px');
    const gutter = () => host.querySelector<HTMLElement>('.gn-detail-gutter')!;
    expect(gutter().style.width).toBe('120px');
    expect(gutter().style.height).toBe(panel.style.height);
    expect(gutter().classList.contains('gn-detail-gutter-normal')).toBe(true);

    grid.setValue(1, 'name', 'Anna');
    expect(gutter().classList.contains('gn-detail-gutter-changed')).toBe(true);

    grid.setDetailOpen(1, false);
    expect(host.querySelector('.gn-detail-gutter')).toBeNull();
  });

  it('spans the whole width without special columns', () => {
    grid = make();
    grid.setDetailOpen(1, true);
    expect(panels()[0].style.left).toBe('0px');
    expect(host.querySelector('.gn-detail-gutter')).toBeNull();
  });
});

describe('master–detail', () => {
  it('opens a detail panel under the row with its toggle', () => {
    grid = make();
    const onToggle = vi.fn();
    grid.on('rowDetailToggled', onToggle);
    expect(toggle(0)!.classList.contains('gn-closed')).toBe(true);
    mousedown(toggle(0)!);
    expect(grid.isDetailOpen(1)).toBe(true);
    expect(onToggle).toHaveBeenCalledWith(expect.objectContaining({ open: true }));
    expect(panels()).toHaveLength(1);
    const panel = panels()[0];
    expect(panel.textContent).toBe('A-1,A-2');
    expect(panel.style.transform).toBe('translateY(34px)');
    expect(panel.style.height).toBe('100px');
    // the master row keeps its height; the next row moves below the panel
    expect(rowEl(0).style.height).toBe('34px');
    expect(rowEl(1).style.transform).toBe('translateY(134px)');
    expect(toggle(0)!.classList.contains('gn-open')).toBe(true);
    mousedown(toggle(0)!);
    expect(panels()).toHaveLength(0);
    expect(rowEl(1).style.transform).toBe('translateY(34px)');
  });

  it('opens from the API, per-row heights, and only master rows', () => {
    grid = make({
      isRowMaster: (r) => !!r.lines?.length,
      detailHeight: ({ data }) => 50 * (data.lines?.length ?? 1),
    });
    expect(toggle(1)).toBeNull();
    expect(grid.setDetailOpen(2, true)).toBe(false);
    grid.setAllDetailsOpen(true);
    expect(panels()).toHaveLength(1);
    expect(grid.getDetailElement(1)!.style.height).toBe('100px');
    grid.setAllDetailsOpen(false);
    expect(panels()).toHaveLength(0);
  });

  it('keeps the panel content when the master row is redrawn', () => {
    const renders = vi.fn();
    grid = make({
      columns: [{ field: 'name', editable: true }],
      detailRenderer: () => {
        renders();
        return document.createElement('div');
      },
    });
    grid.setDetailOpen(1, true);
    const panel = grid.getDetailElement(1);
    grid.setValue(1, 'name', 'Anna');
    expect(grid.getDetailElement(1)).toBe(panel);
    expect(renders).toHaveBeenCalledTimes(1);
  });

  it('hosts another grid that handles its own events', () => {
    grid = make({
      detailRenderer: ({ data }) => ({
        mount: (el) => {
          const g = createGrid(el, { columns: [{ field: 'sku' }], rowData: data.lines ?? [] });
          inner.push(g);
          return () => g.destroy();
        },
      }),
    });
    const onClick = vi.fn();
    grid.on('cellClick', onClick);
    grid.setDetailOpen(1, true);
    const nested = grid.getDetailElement(1)!.querySelector<HTMLElement>('.gn-cell')!;
    expect(nested.textContent).toBe('A-1');
    mousedown(nested);
    nested.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(onClick).not.toHaveBeenCalled();
    expect(grid.getFocusedCell()).toBeNull();
    expect(inner[0].getFocusedCell()?.rowIndex).toBe(0);
    // closing the panel destroys the nested grid
    const destroy = vi.spyOn(inner[0], 'destroy');
    grid.setDetailOpen(1, false);
    expect(destroy).toHaveBeenCalled();
  });

  it('opens with the right arrow key and closes with the left one', () => {
    grid = make();
    grid.focus();
    grid.setSelectedRange({ startRow: 0, endRow: 0, startCol: 0, endCol: 0 });
    const key = (k: string) =>
      host
        .querySelector('.gn-scroller')!
        .dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
    key('ArrowRight');
    expect(grid.isDetailOpen(1)).toBe(true);
    key('ArrowLeft');
    expect(grid.isDetailOpen(1)).toBe(false);
  });

  it('saves and restores open panels in the grid state', () => {
    grid = make();
    grid.setDetailOpen(3, true);
    expect(grid.getState(['details'])).toEqual({ details: ['3'] });
    const saved = grid.getState();
    grid.destroy();
    host.remove();
    grid = make({ initialState: saved });
    expect(grid.isDetailOpen(3)).toBe(true);
    expect(panels()).toHaveLength(1);
    grid.setState({ details: [] });
    expect(panels()).toHaveLength(0);
  });
});
