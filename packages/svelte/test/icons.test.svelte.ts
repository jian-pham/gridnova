import { flushSync, mount, unmount } from 'svelte';
import { afterEach, describe, expect, it } from 'vitest';
import { cell, convertIcons, toIconSpec, type Grid, type GridNovaProps } from '../src';
import Arrow from './Arrow.svelte';
import Page from './Page.svelte';

interface Row {
  id: number;
  name: string;
}

let host: HTMLElement;
let app: ReturnType<typeof mount> | null = null;
afterEach(() => {
  if (app) unmount(app);
  app = null;
  host?.remove();
});

function render(initial: Partial<GridNovaProps<Row>>) {
  host = document.createElement('div');
  document.body.appendChild(host);
  const props = $state({ api: null as Grid<Row> | null, ...initial }) as GridNovaProps<Row>;
  app = mount(Page, { target: host, props });
  flushSync();
  return props;
}

describe('Svelte components as icons', () => {
  it('turns a component, or cell(component, props), into its SVG markup', () => {
    const plain = toIconSpec(Arrow) as string;
    expect(plain).toMatch(/^<svg[^>]*class="my-arrow"/);
    expect(plain).toContain('width="12"');
    expect(plain).not.toContain('<!--');
    expect(toIconSpec(cell(Arrow, { size: 20 }))).toContain('width="20"');
  });

  it('passes the core forms through', () => {
    const fn = () => document.createElement('i');
    expect(toIconSpec('<i class="fa"></i>')).toBe('<i class="fa"></i>');
    expect(toIconSpec(fn)).toBe(fn);
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    expect(toIconSpec(svg)).toBe(svg);
    expect(toIconSpec(undefined)).toBeUndefined();
  });

  it('converts an icons object once, so an unchanged prop stays equal', () => {
    const icons = { sort: Arrow };
    expect(convertIcons(icons)).toBe(convertIcons(icons));
    expect(convertIcons(undefined)).toBeUndefined();
  });

  it('draws the grid with them, and follows a new icons prop', () => {
    const props = render({
      columns: [{ field: 'name' }],
      rowData: [{ id: 1, name: 'Ann' }],
      getRowId: (r) => r.id,
      icons: { sort: Arrow },
    });
    const root = props.api!.elements.root;
    expect(decodeURIComponent(root.style.getPropertyValue('--gn-icon-arrow'))).toContain(
      'my-arrow',
    );
    props.icons = { sort: cell(Arrow, { size: 30 }) };
    flushSync();
    expect(decodeURIComponent(root.style.getPropertyValue('--gn-icon-arrow'))).toContain(
      'width="30"',
    );
  });
});
