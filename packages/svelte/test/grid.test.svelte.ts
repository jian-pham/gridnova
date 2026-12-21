import { flushSync, mount, unmount } from 'svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cell, type Grid, type GridNovaProps } from '../src';
import Badge from './Badge.svelte';
import Page from './Page.svelte';

interface Row {
  id: number;
  name: string;
}

const rows = (): Row[] => [
  { id: 1, name: 'Ann' },
  { id: 2, name: 'Bob' },
];

let host: HTMLElement;
let app: ReturnType<typeof mount> | null = null;
afterEach(() => {
  if (app) unmount(app);
  app = null;
  host?.remove();
});

/** Mounts <Page> (which sets a context) with reactive props, as a parent would pass them. */
function render(initial: Partial<GridNovaProps<Row>>) {
  host = document.createElement('div');
  document.body.appendChild(host);
  const props = $state({ api: null as Grid<Row> | null, ...initial }) as GridNovaProps<Row>;
  app = mount(Page, { target: host, props });
  flushSync();
  return props;
}

const names = () => [...host.querySelectorAll('.gn-cell[data-c="0"]')].map((c) => c.textContent);

describe('<GridNova> for Svelte', () => {
  it('renders rows, binds the API and follows prop changes', () => {
    const props = render({
      columns: [{ field: 'name' }],
      rowData: rows(),
      getRowId: (r) => r.id,
    });
    expect(props.api).not.toBeNull();
    expect(names()).toEqual(['Ann', 'Bob']);

    const setOptions = vi.spyOn(props.api!, 'setOptions');
    props.rowData = [{ id: 3, name: 'Cid' }];
    flushSync();
    expect(names()).toEqual(['Cid']);
    props.theme = 'gn-theme-dark';
    flushSync();
    expect(setOptions).toHaveBeenCalledWith({ theme: 'gn-theme-dark' });
    expect(host.querySelector('.gn-root')!.classList.contains('gn-theme-dark')).toBe(true);
  });

  it('calls on… props for grid events, the current handler each time', () => {
    const first = vi.fn();
    const second = vi.fn();
    const props = render({
      columns: [{ field: 'name' }],
      rowData: rows(),
      getRowId: (r) => r.id,
      onCellValueChanged: first,
    });
    props.api!.setValue(1, 'name', 'Ann B');
    expect(first).toHaveBeenCalledOnce();
    expect(first.mock.calls[0][0].newValue).toBe('Ann B');
    props.onCellValueChanged = second;
    flushSync();
    props.api!.setValue(2, 'name', 'Bob B');
    expect(second).toHaveBeenCalledOnce();
    expect(first).toHaveBeenCalledOnce();
  });

  it('mounts Svelte components in cells with the parent contexts, and unmounts them', () => {
    const props = render({
      columns: [{ field: 'name', renderer: (p) => cell(Badge, { value: String(p.value) }) }],
      rowData: rows(),
      getRowId: (r) => r.id,
      detailRenderer: ({ data }) => cell(Badge, { value: `lines of ${data.name}` }),
    });
    const badges = [...host.querySelectorAll('.gn-cell .badge')];
    expect(badges.map((b) => b.textContent)).toEqual(['Ann', 'Bob']);
    expect(badges[0].classList.contains('badge-dark')).toBe(true);

    props.api!.setDetailOpen(1, true);
    expect(host.querySelector('.gn-detail .badge')?.textContent).toBe('lines of Ann');

    unmount(app!);
    app = null;
    expect(host.querySelector('.badge')).toBeNull();
    expect(host.querySelector('.gn-root')).toBeNull();
  });
});
