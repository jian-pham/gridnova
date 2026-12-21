import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type Grid, type GridOptions } from '../src';
import {
  treeLabel,
  treePath,
  treeSelectEditor,
  treeSelectRenderer,
  type TreeOption,
  type TreeSelectOptions,
} from '../src/editing/treeSelect';

interface Row {
  id: number;
  place: unknown;
}

const tree: TreeOption[] = [
  {
    value: 'asia',
    label: 'Asia',
    children: [
      {
        value: 'vn',
        label: 'Vietnam',
        children: [
          { value: 'han', label: 'Hanoi' },
          { value: 'hcm', label: 'HCMC' },
        ],
      },
      { value: 'jp', label: 'Japan', children: [{ value: 'tyo', label: 'Tokyo' }] },
    ],
  },
  {
    value: 'eu',
    label: 'Europe',
    children: [{ value: 'fr', label: 'France', children: [{ value: 'par', label: 'Paris' }] }],
  },
];

let host: HTMLElement;
let grid: Grid<Row>;

function make(
  ts: Partial<TreeSelectOptions<Row>> = {},
  place: unknown = 'hcm',
  extra: Partial<GridOptions<Row>> = {},
) {
  host = document.createElement('div');
  document.body.appendChild(host);
  const o = { tree, ...ts };
  grid = createGrid<Row>(host, {
    columns: [
      { field: 'id' },
      { field: 'place', editor: treeSelectEditor(o), renderer: treeSelectRenderer(o) },
    ],
    rowData: [
      { id: 1, place },
      { id: 2, place: null },
    ],
    getRowId: (r) => r.id,
    editable: true,
    ...extra,
  });
}

afterEach(() => {
  grid?.destroy();
  host?.remove();
});

const key = (k: string, init: KeyboardEventInit = {}) =>
  box().dispatchEvent(
    new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init }),
  );
const box = () =>
  host.querySelector<HTMLElement>('.gn-treeselect-input') ??
  host.querySelector<HTMLElement>('.gn-editor-treeselect')!;
const popup = () => document.getElementById(box().getAttribute('aria-controls')!);
const items = () => [...(popup()?.querySelectorAll<HTMLElement>('[role="treeitem"]') ?? [])];
const labels = () => items().map((i) => i.querySelector('.gn-tree-label')!.textContent);
const active = () => popup()?.querySelector('.gn-active .gn-tree-label')?.textContent;
const item = (label: string) =>
  items().find((i) => i.querySelector('.gn-tree-label')!.textContent === label)!;
const type = (text: string) => {
  const input = box() as HTMLInputElement;
  input.value = text;
  input.dispatchEvent(new Event('input', { bubbles: true }));
};
const cellText = (r: number) =>
  host.querySelector(`.gn-row[data-r="${r}"] .gn-cell[aria-colindex="2"]`)!.textContent;

describe('tree helpers', () => {
  it('finds the path and the label of a value', () => {
    expect(treePath(tree, 'hcm').map((n) => n.label)).toEqual(['Asia', 'Vietnam', 'HCMC']);
    expect(treePath(tree, 'nowhere')).toEqual([]);
    expect(treePath(tree, null)).toEqual([]);
    expect(treeLabel(tree, 'hcm')).toBe('HCMC');
    expect(treeLabel(tree, 'hcm', { showPath: true })).toBe('Asia / Vietnam / HCMC');
    expect(treeLabel(tree, 'par', { showPath: true, separator: ' > ' })).toBe(
      'Europe > France > Paris',
    );
    expect(treeLabel(tree, ['han', 'tyo'])).toBe('Hanoi, Tokyo');
    expect(treeLabel(tree, 'gone')).toBe('gone');
    expect(treeLabel(tree, null)).toBe('');
  });
});

describe('tree select editor', () => {
  it('shows the path in the cell and opens on the current value’s branch', () => {
    make({ showPath: true });
    expect(cellText(0)).toBe('Asia / Vietnam / HCMC');
    grid.startEditing(0, 1);
    const ed = host.querySelector('.gn-editor-treeselect')!;
    expect(ed.contains(document.activeElement)).toBe(true);
    expect(box().getAttribute('role')).toBe('combobox');
    expect((box() as HTMLInputElement).placeholder).toBe('Asia / Vietnam / HCMC');
    expect(popup()!.parentElement).toBe(grid.root);
    expect(popup()!.getAttribute('role')).toBe('tree');
    expect(labels()).toEqual(['Asia', 'Vietnam', 'Hanoi', 'HCMC', 'Japan', 'Europe']);
    expect(active()).toBe('HCMC');
    expect(item('HCMC').getAttribute('aria-selected')).toBe('true');
    expect(item('HCMC').getAttribute('aria-level')).toBe('3');
    expect(item('Vietnam').getAttribute('aria-expanded')).toBe('true');
    expect(item('Japan').getAttribute('aria-expanded')).toBe('false');
  });

  it('moves with the keys and saves with Enter', () => {
    make();
    grid.startEditing(0, 1);
    key('ArrowUp');
    expect(active()).toBe('Hanoi');
    // Left: to the parent, then closes it
    key('ArrowLeft');
    expect(active()).toBe('Vietnam');
    key('ArrowLeft');
    expect(labels()).toEqual(['Asia', 'Vietnam', 'Japan', 'Europe']);
    // Right: opens, then into the first child
    key('ArrowRight');
    expect(labels()).toContain('Hanoi');
    key('ArrowRight');
    expect(active()).toBe('Hanoi');
    key('End');
    expect(active()).toBe('Europe');
    key('Home');
    expect(active()).toBe('Asia');
    key('ArrowDown');
    key('ArrowDown');
    key('Enter');
    expect(grid.isEditing).toBe(false);
    expect(grid.getValue(1, 'place')).toBe('han');
    expect(document.querySelector('.gn-tree-list')).toBeNull();
  });

  it('mirrors Left and Right in RTL', () => {
    make({}, 'hcm', { rtl: true });
    grid.startEditing(0, 1);
    key('ArrowRight'); // back: to the parent
    expect(active()).toBe('Vietnam');
    key('ArrowRight');
    expect(labels()).not.toContain('Hanoi');
    key('ArrowLeft');
    expect(labels()).toContain('Hanoi');
  });

  it('searches, opening the branches that match and marking the text', () => {
    make({}, null);
    grid.startEditing(0, 1);
    expect(labels()).toEqual(['Asia', 'Europe']);
    type('par');
    expect(labels()).toEqual(['Europe', 'France', 'Paris']);
    expect(active()).toBe('Paris');
    expect(item('Paris').querySelector('mark.gn-tree-match')!.textContent).toBe('Par');
    type('zzz');
    expect(popup()!.querySelector('.gn-tree-empty')!.textContent).toBe('No matches');
    type('to');
    expect(labels()).toEqual(['Asia', 'Japan', 'Tokyo']);
    key('Enter');
    expect(grid.getValue(1, 'place')).toBe('tyo');
  });

  it('starts the search with the typed key', () => {
    make({}, null);
    grid.setFocusedCell(0, 'place');
    grid.elements.scroller.dispatchEvent(new KeyboardEvent('keydown', { key: 'h', bubbles: true }));
    expect(grid.isEditing).toBe(true);
    expect((box() as HTMLInputElement).value).toBe('h');
    expect(labels()).toContain('Hanoi');
  });

  it('picks with a click, toggles with the chevron, cancels with Escape', () => {
    make();
    grid.startEditing(0, 1);
    item('Japan').querySelector<HTMLElement>('.gn-tree-toggle')!.click();
    expect(labels()).toContain('Tokyo');
    expect(grid.isEditing).toBe(true);
    key('ArrowDown');
    key('Escape');
    expect(grid.isEditing).toBe(false);
    expect(grid.getValue(1, 'place')).toBe('hcm');
    grid.startEditing(0, 1);
    item('Hanoi').click();
    expect(grid.isEditing).toBe(false);
    expect(grid.getValue(1, 'place')).toBe('han');
  });

  it('leafOnly: a branch opens instead of being picked', () => {
    make({ leafOnly: true }, null);
    grid.startEditing(0, 1);
    key('ArrowDown');
    expect(active()).toBe('Asia');
    key('Enter');
    expect(grid.isEditing).toBe(true);
    expect(labels()).toContain('Vietnam');
    item('Japan').click();
    expect(grid.isEditing).toBe(true);
    expect(labels()).toContain('Tokyo');
  });

  it('without search the box itself takes the keys', () => {
    make({ search: false, showPath: true });
    grid.startEditing(0, 1);
    const ed = host.querySelector<HTMLElement>('.gn-editor-treeselect')!;
    expect(document.activeElement).toBe(ed);
    expect(ed.querySelector('.gn-treeselect-text')!.textContent).toBe('Asia / Vietnam / HCMC');
    key('ArrowDown');
    key('Enter');
    expect(grid.getValue(1, 'place')).toBe('jp');
  });
});

describe('tree select, multiple', () => {
  it('checks with tri-state parents and saves the leaves', () => {
    make({ multiple: true, leafOnly: true }, ['han']);
    expect(cellText(0)).toBe('Hanoi');
    grid.startEditing(0, 1);
    expect(popup()!.getAttribute('aria-multiselectable')).toBe('true');
    expect(item('Hanoi').getAttribute('aria-checked')).toBe('true');
    expect(item('Vietnam').getAttribute('aria-checked')).toBe('mixed');
    expect(item('Asia').getAttribute('aria-checked')).toBe('mixed');
    expect(item('Vietnam').querySelector('.gn-tree-check.gn-mixed')).not.toBeNull();
    // Space on HCMC: all of Vietnam
    key('ArrowDown');
    expect(active()).toBe('HCMC');
    key(' ');
    expect(item('Vietnam').getAttribute('aria-checked')).toBe('true');
    expect(item('Asia').getAttribute('aria-checked')).toBe('mixed');
    expect(grid.isEditing).toBe(true);
    // a click on Asia checks the rest of it (Tokyo, closed)
    item('Asia').click();
    expect(item('Asia').getAttribute('aria-checked')).toBe('true');
    expect((box() as HTMLInputElement).placeholder).toBe('Hanoi, HCMC, Tokyo');
    key('Enter');
    expect(grid.isEditing).toBe(false);
    expect(grid.getValue(1, 'place')).toEqual(['han', 'hcm', 'tyo']);
    // and unchecks all of it
    grid.startEditing(0, 1);
    item('Asia').click();
    key('Enter');
    expect(grid.getValue(1, 'place')).toEqual([]);
  });

  it('without leafOnly a fully checked branch stands for all under it', () => {
    make({ multiple: true }, ['jp']);
    grid.startEditing(0, 1);
    item('Japan').querySelector<HTMLElement>('.gn-tree-toggle')!.click();
    expect(item('Tokyo').getAttribute('aria-checked')).toBe('true');
    grid.stopEditing();
    expect(grid.getValue(1, 'place')).toEqual(['jp']);
    grid.startEditing(0, 1);
    item('Japan').querySelector<HTMLElement>('.gn-tree-toggle')!.click();
    item('Tokyo').click();
    expect(item('Japan').getAttribute('aria-checked')).toBe('false');
    item('Vietnam').click();
    grid.stopEditing();
    expect(grid.getValue(1, 'place')).toEqual(['vn']);
  });

  it('Space types into a search unless the arrows moved first', () => {
    make({ multiple: true }, []);
    grid.startEditing(0, 1);
    type('ha');
    expect(key(' ')).toBe(true); // not taken: goes to the box
    key('ArrowDown');
    key(' ');
    expect(item('Hanoi').getAttribute('aria-checked')).toBe('true');
  });
});
