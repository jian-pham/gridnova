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
  return createGrid<Row>(host, {
    columns: [{ field: 'name' }, { field: 'qty', type: 'number' }],
    rowData: [
      { id: 1, name: 'Ann', qty: 10 },
      { id: 2, name: 'Bob', qty: 5 },
      { id: 3, name: 'Cid', qty: 1 },
    ],
    getRowId: (r) => r.id,
    locale: 'en-US',
    ...options,
  });
}

afterEach(() => {
  grid?.destroy();
  host?.remove();
});

const frame = () => new Promise((r) => requestAnimationFrame(r));
const bar = () => host.querySelector<HTMLElement>('.gn-statusbar')!;
const side = (s: 'left' | 'right') =>
  [...bar().querySelectorAll<HTMLElement>(`.gn-statusbar-${s} > .gn-statusbar-panel`)].map(
    (p) => p.dataset.id,
  );
const panel = (id: string) =>
  bar().querySelector<HTMLElement>(`.gn-statusbar-panel[data-id="${id}"]`);

describe('status bar panels', () => {
  it('lays out built-in ids and panels of the app on both sides, in order', async () => {
    grid = make({
      statusBar: {
        panels: [
          { id: 'version', align: 'right', render: () => 'v1.2' },
          'selected',
          'rows',
          'aggregates',
          { id: 'logo', render: () => ({ html: '<b>ACME</b>' }) },
        ],
      },
    });
    await frame();
    expect(side('left')).toEqual(['selected', 'rows', 'logo']);
    expect(side('right')).toEqual(['version', 'aggregates']);
    expect(panel('rows')!.textContent).toBe('3 rows');
    expect(panel('selected')!.textContent).toBe('');
    expect(panel('version')!.textContent).toBe('v1.2');
    expect(panel('logo')!.innerHTML).toBe('<b>ACME</b>');
    // the legacy elements are not in the bar
    expect(bar().querySelector('.gn-statusbar-rows')).toBeNull();
    expect(bar().querySelector('.gn-statusbar-values')).toBeNull();
  });

  it('updates the built-in panels and calls update on the same changes', async () => {
    const update = vi.fn((api: Grid<Row>) => `shown ${api.getDisplayedRows().length}`);
    grid = make({
      statusBar: {
        panels: ['rows', 'selected', { id: 'mine', render: () => 'start', update }],
      },
    });
    await frame();
    expect(panel('mine')!.textContent).toBe('shown 3');
    const calls = update.mock.calls.length;
    await frame();
    expect(update.mock.calls.length).toBe(calls); // nothing changed, no call

    grid.setQuickFilter('b');
    grid.selectRows([2]);
    await frame();
    expect(panel('rows')!.textContent).toBe('1 of 3 rows');
    expect(panel('selected')!.textContent).toBe('1 selected');
    expect(panel('mine')!.textContent).toBe('shown 1');

    grid.setQuickFilter('');
    grid.setSelectedRange({ startRow: 0, endRow: 2, startCol: 1, endCol: 1 });
    await frame();
    expect(update.mock.calls.length).toBeGreaterThan(calls + 1);
  });

  it('keeps content when update returns nothing', async () => {
    const node = document.createElement('i');
    node.textContent = 'live';
    grid = make({
      statusBar: {
        panels: [
          {
            id: 'mine',
            render: () => node,
            update: (api) => {
              node.textContent = String(api.getDisplayedRows().length);
            },
          },
        ],
      },
    });
    await frame();
    expect(panel('mine')!.firstChild).toBe(node);
    expect(node.textContent).toBe('3');
  });

  it('replaces a built-in panel with one of the same id', async () => {
    grid = make({
      statusBar: { panels: [{ id: 'rows', render: (api) => `${api.getDisplayedRows().length}!` }] },
    });
    await frame();
    expect(panel('rows')!.textContent).toBe('3!');
    expect(panel('rows')!.classList.contains('gn-statusbar-custom')).toBe(true);
  });

  it('moves a built-in panel with align and keeps its aggregates option', async () => {
    grid = make({
      statusBar: { aggregates: ['max'], panels: [{ id: 'aggregates', align: 'left' }] },
    });
    grid.setSelectedRange({ startRow: 0, endRow: 2, startCol: 1, endCol: 1 });
    await frame();
    expect(side('left')).toEqual(['aggregates']);
    expect(
      panel('aggregates')!.querySelector('.gn-statusbar-max .gn-statusbar-value')!.textContent,
    ).toBe('10');
    expect(panel('aggregates')!.querySelector('.gn-statusbar-sum')).toBeNull();
  });

  it('mounts and cleans up { mount } content, and rebuilds on a new option', async () => {
    const cleanup = vi.fn();
    grid = make({
      statusBar: {
        panels: [
          {
            id: 'mounted',
            render: () => ({
              mount: (el) => {
                el.textContent = 'mounted';
                return cleanup;
              },
            }),
          },
        ],
      },
    });
    await frame();
    expect(panel('mounted')!.textContent).toBe('mounted');
    grid.setOptions({ statusBar: { panels: ['rows'] } });
    await frame();
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(panel('mounted')).toBeNull();
    expect(panel('rows')!.textContent).toBe('3 rows');

    // back to the old bar
    grid.setOptions({ statusBar: true });
    await frame();
    expect(bar().querySelector('.gn-statusbar-rows')!.textContent).toBe('3 rows');
    expect(bar().querySelector('.gn-statusbar-left')).toBeNull();
  });

  it('runs the cleanups when the grid is destroyed', async () => {
    const cleanup = vi.fn();
    grid = make({
      statusBar: { panels: [{ id: 'm', render: () => ({ mount: () => cleanup }) }] },
    });
    await frame();
    grid.destroy();
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it('skips entries with an unknown id and no content', async () => {
    grid = make({ statusBar: { panels: [{ id: 'nothing' }, 'rows'] } });
    await frame();
    expect(side('left')).toEqual(['rows']);
  });
});
