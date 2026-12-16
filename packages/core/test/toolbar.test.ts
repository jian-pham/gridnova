import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGrid, type Grid, type GridOptions } from '../src';

interface Row {
  id: number;
  name: string;
  qty: number;
}

let host: HTMLElement;
let grid: Grid<Row>;

function make(options: Partial<GridOptions<Row>> = {}): Grid<Row> {
  host = document.createElement('div');
  document.body.appendChild(host);
  grid = createGrid<Row>(host, {
    columns: [
      { field: 'name', editable: true },
      { field: 'qty', type: 'number' },
    ],
    rowData: [
      { id: 1, name: 'Ann', qty: 1 },
      { id: 2, name: 'Bob', qty: 2 },
      { id: 3, name: 'Cid', qty: 3 },
    ],
    getRowId: (r) => r.id,
    ...options,
  });
  return grid;
}

afterEach(() => {
  vi.useRealTimers();
  grid?.destroy();
  host?.remove();
  document.querySelectorAll('.gn-menu').forEach((m) => m.remove());
});

const bar = () => host.querySelector<HTMLElement>('.gn-toolbar')!;
const item = (id: string) => bar().querySelector<HTMLElement>(`[data-id="${id}"]`);
const menuLabels = () =>
  [...host.querySelectorAll('.gn-menu .gn-menu-item .gn-menu-label')].map((x) => x.textContent);
const press = (target: HTMLElement, key: string) =>
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));

describe('toolbar', () => {
  it('is off by default', () => {
    make();
    expect(bar().hidden).toBe(true);
    expect(host.querySelector('.gn-root')!.classList.contains('gn-has-toolbar')).toBe(false);
    expect(bar().children.length).toBe(0);
  });

  it('shows the default items with `true`, as a labelled ARIA toolbar', () => {
    make({ toolbar: true });
    expect(bar().hidden).toBe(false);
    expect(bar().getAttribute('role')).toBe('toolbar');
    expect(bar().getAttribute('aria-label')).toBe('Grid toolbar');
    const ids = [...bar().querySelectorAll<HTMLElement>('[data-id]')].map((x) => x.dataset.id);
    expect(ids).toEqual(['search', 'columns', 'filterBuilder', 'density', 'export']);
    expect(bar().querySelector('.gn-toolbar-spacer')).not.toBeNull();
    expect(item('columns')!.getAttribute('aria-haspopup')).toBe('menu');
    expect(host.querySelector('.gn-root')!.classList.contains('gn-has-toolbar')).toBe(true);
  });

  it('filters with the search box after a pause, and clears with Escape', () => {
    vi.useFakeTimers();
    make({ toolbar: ['search'] });
    const input = item('search') as HTMLInputElement;
    expect(input.getAttribute('aria-label')).toBe('Search all columns');
    input.value = 'bo';
    input.dispatchEvent(new Event('input'));
    expect(grid.getDisplayedRowCount()).toBe(3);
    vi.advanceTimersByTime(300);
    expect(grid.getDisplayedRowCount()).toBe(1);
    press(input, 'Escape');
    expect(input.value).toBe('');
    expect(grid.getDisplayedRowCount()).toBe(3);
  });

  it('shows a quick filter set in code', () => {
    make({ toolbar: ['search'] });
    grid.setQuickFilter('ann');
    expect((item('search') as HTMLInputElement).value).toBe('ann');
  });

  it('lists the columns to show and hide', () => {
    make({ toolbar: ['columns'] });
    item('columns')!.click();
    expect(menuLabels()).toEqual(['name', 'qty', 'Show all columns']);
    (host.querySelector('.gn-menu [data-id="column:qty"]') as HTMLElement).click();
    expect(grid.getColumns().find((c) => c.colId === 'qty')!.hidden).toBe(true);
  });

  it('opens the filter builder', () => {
    make({ toolbar: ['filterBuilder'] });
    item('filterBuilder')!.click();
    expect(host.querySelector('.gn-filter-builder')).not.toBeNull();
    grid.setAdvancedFilter({ op: 'and', conditions: [{ colId: 'qty', op: 'gt', value: 1 }] });
    expect(item('filterBuilder')!.getAttribute('aria-pressed')).toBe('true');
  });

  it('changes density from its menu', () => {
    make({ toolbar: ['density'] });
    const seen: string[] = [];
    grid.on('densityChanged', (e) => seen.push(e.density));
    item('density')!.click();
    expect(menuLabels()).toEqual(['Compact', 'Standard', 'Comfortable']);
    (host.querySelector('.gn-menu [data-id="density:compact"]') as HTMLElement).click();
    expect(grid.getDensity()).toBe('compact');
    expect(seen).toEqual(['compact']);
  });

  it('offers the export formats, Word included now that the grid writes it', () => {
    make({ toolbar: ['export'] });
    item('export')!.click();
    expect(menuLabels()).toEqual([
      'Download as CSV',
      'Download as Excel',
      'Download as PDF',
      'Download as Word',
      'Print',
    ]);
    const csv = vi.spyOn(grid, 'exportCsv').mockImplementation(() => {});
    (host.querySelector('.gn-menu [data-id="export:csv"]') as HTMLElement).click();
    expect(csv).toHaveBeenCalledOnce();
  });

  it('adds Word when exportWord exists, and takes the formats and their options', () => {
    make({
      toolbar: {
        items: ['export'],
        exportFormats: ['word', 'csv'],
        exportOptions: { csv: { fileName: 'orders' } },
      },
    });
    const word = vi.fn();
    (grid as unknown as { exportWord: () => void }).exportWord = word;
    const csv = vi.spyOn(grid, 'exportCsv').mockImplementation(() => {});
    item('export')!.click();
    expect(menuLabels()).toEqual(['Download as Word', 'Download as CSV']);
    (host.querySelector('.gn-menu [data-id="export:word"]') as HTMLElement).click();
    expect(word).toHaveBeenCalledOnce();
    item('export')!.click();
    (host.querySelector('.gn-menu [data-id="export:csv"]') as HTMLElement).click();
    expect(csv).toHaveBeenCalledWith({ fileName: 'orders' });
  });

  it('undoes and redoes, disabled when there is nothing to do', () => {
    make({ toolbar: ['undo', 'redo'] });
    const undo = item('undo') as HTMLButtonElement;
    const redo = item('redo') as HTMLButtonElement;
    expect(undo.disabled).toBe(true);
    grid.setValue(1, 'name', 'Zed');
    expect(undo.disabled).toBe(false);
    undo.click();
    expect(grid.getNode(1)!.data.name).toBe('Ann');
    expect(redo.disabled).toBe(false);
    redo.click();
    expect(grid.getNode(1)!.data.name).toBe('Zed');
  });

  it('takes custom buttons, menus and content', () => {
    const clicked = vi.fn();
    make({
      toolbar: [
        { id: 'hello', label: 'Hello', onClick: clicked },
        { id: 'more', label: 'More', items: [{ id: 'x', label: 'X' }] },
        { id: 'own', render: () => ({ html: '<b class="mine">mine</b>' }) },
      ],
    });
    item('hello')!.click();
    expect(clicked).toHaveBeenCalledWith(grid);
    item('more')!.click();
    expect(menuLabels()).toEqual(['X']);
    expect(bar().querySelector('[data-id="own"] .mine')).not.toBeNull();
  });

  it('is one tab stop; the arrow keys move between items', () => {
    make({ toolbar: ['columns', 'density', 'export'] });
    const [a, b, c] = ['columns', 'density', 'export'].map((id) => item(id)!);
    expect([a.tabIndex, b.tabIndex, c.tabIndex]).toEqual([0, -1, -1]);
    a.focus();
    press(a, 'ArrowRight');
    expect(document.activeElement).toBe(b);
    expect([a.tabIndex, b.tabIndex]).toEqual([-1, 0]);
    press(b, 'End');
    expect(document.activeElement).toBe(c);
    press(c, 'ArrowRight');
    expect(document.activeElement).toBe(a);
  });

  it('rebuilds when the option changes, and goes away with false', () => {
    make({ toolbar: ['search'] });
    grid.setOptions({ toolbar: ['print'] });
    expect(item('search')).toBeNull();
    expect(item('print')).not.toBeNull();
    grid.setOptions({ toolbar: false });
    expect(bar().hidden).toBe(true);
  });

  it('takes its texts from localeText', () => {
    make({ toolbar: ['columns'], localeText: { toolbarColumns: 'Cột' } });
    expect(item('columns')!.textContent).toBe('Cột');
    expect(item('columns')!.getAttribute('aria-label')).toBe('Cột');
  });
});

describe('density', () => {
  it('scales row and header heights', () => {
    make({ density: 'compact' });
    const root = host.querySelector<HTMLElement>('.gn-root')!;
    expect(root.style.getPropertyValue('--gn-row-height')).toBe('26px');
    expect(root.style.getPropertyValue('--gn-header-height')).toBe('29px');
    expect(root.classList.contains('gn-density-compact')).toBe(true);
    grid.setDensity('comfortable');
    expect(root.style.getPropertyValue('--gn-row-height')).toBe('44px');
    expect(root.classList.contains('gn-density-comfortable')).toBe(true);
    const row = host.querySelectorAll<HTMLElement>('.gn-pane-center .gn-row')[1];
    expect(row.style.transform).toBe('translateY(44px)');
    grid.setDensity('standard');
    expect(root.style.getPropertyValue('--gn-row-height')).toBe('34px');
    expect(root.className).not.toContain('gn-density');
  });

  it('keeps the given heights by default, and follows setOptions', () => {
    make({ rowHeight: 40 });
    expect(grid.getDensity()).toBe('standard');
    const root = host.querySelector<HTMLElement>('.gn-root')!;
    expect(root.style.getPropertyValue('--gn-row-height')).toBe('40px');
    grid.setOptions({ density: 'compact' });
    expect(root.style.getPropertyValue('--gn-row-height')).toBe('30px');
  });
});
