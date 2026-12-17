import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGrid, type Grid, type GridOptions } from '../src';

interface Row {
  id: number;
  name: string;
}

let host: HTMLElement;
let grid: Grid<Row>;

function make(extra: Partial<GridOptions<Row>> = {}) {
  host = document.createElement('div');
  document.body.appendChild(host);
  grid = createGrid<Row>(host, {
    columns: [{ field: 'name' }],
    rowData: [{ id: 1, name: 'A' }],
    getRowId: (r) => r.id,
    ...extra,
  });
}

const overlay = () => host.querySelector<HTMLElement>('.gn-loading')!;
const root = () => host.querySelector<HTMLElement>('.gn-root')!;
/** The element with role grid: the scroller, which has the keyboard focus. */
const gridEl = () => host.querySelector<HTMLElement>('.gn-scroller')!;

afterEach(() => {
  grid?.destroy();
  host?.remove();
});

describe('loading overlay', () => {
  it('is hidden by default and leaves aria-busy alone', () => {
    make();
    expect(overlay().hidden).toBe(true);
    expect(grid.isLoading).toBe(false);
    expect(gridEl().hasAttribute('aria-busy')).toBe(false);
  });

  it('shows with the loading option, with the default text', () => {
    make({ loading: true });
    expect(overlay().hidden).toBe(false);
    expect(overlay().textContent).toBe('Loading…');
    expect(overlay().getAttribute('role')).toBe('status');
    expect(gridEl().getAttribute('aria-busy')).toBe('true');
    expect(grid.isLoading).toBe(true);
  });

  it('setLoading shows a text of its own, then hides', () => {
    make();
    grid.setLoading('Fetching orders…');
    expect(overlay().hidden).toBe(false);
    expect(overlay().textContent).toBe('Fetching orders…');
    expect(grid.getOptions().loading).toBe('Fetching orders…');
    grid.setLoading(false);
    expect(overlay().hidden).toBe(true);
    expect(gridEl().getAttribute('aria-busy')).toBe('false');
  });

  it('follows setOptions', () => {
    make();
    grid.setOptions({ loading: true });
    expect(overlay().hidden).toBe(false);
    grid.setOptions({ loading: false });
    expect(overlay().hidden).toBe(true);
  });

  it('uses localeText.loading', () => {
    make({ loading: true, localeText: { loading: 'Đang tải…' } });
    expect(overlay().textContent).toBe('Đang tải…');
  });

  it('hides the "no rows" message while loading', () => {
    make({ rowData: [], loading: true });
    const empty = host.querySelector<HTMLElement>('.gn-overlay')!;
    expect(empty.style.display).toBe('none');
    grid.setLoading(false);
    expect(empty.style.display).toBe('');
  });

  it('stays busy while a save runs during loading', async () => {
    make({ editable: true });
    grid.setValue(1, 'name', 'B');
    let finish!: () => void;
    const handler = vi.fn(() => new Promise<void>((r) => (finish = r)));
    grid.setLoading(true);
    const saving = grid.save(handler);
    await new Promise((r) => setTimeout(r, 0));
    grid.setLoading(false);
    expect(gridEl().getAttribute('aria-busy')).toBe('true'); // still saving
    finish();
    await saving;
    expect(gridEl().getAttribute('aria-busy')).toBe('false');
  });

  it('does not cover the header', () => {
    make({ loading: true });
    expect(host.querySelector('.gn-header')!.contains(overlay())).toBe(false);
    expect(overlay().parentElement).toBe(root());
  });
});
