import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGrid, type Grid, type GridOptions, type SelectParams } from '../src';
import { choose, itemsOf, labelOf, valueOf } from './helpers/select';

interface Row {
  id: number;
  name: string;
  region: string;
}

let host: HTMLElement;
let grid: Grid<Row>;

function make(extra: Partial<GridOptions<Row>> = {}) {
  host = document.createElement('div');
  document.body.appendChild(host);
  grid = createGrid<Row>(host, {
    columns: [
      { field: 'name', header: 'Name' },
      { field: 'region', header: 'Region', type: 'select', options: ['North', 'South', 'West'] },
    ],
    rowData: [
      { id: 1, name: 'Ann', region: 'North' },
      { id: 2, name: 'Bob', region: 'South' },
      { id: 3, name: 'Cid', region: 'West' },
    ],
    getRowId: (r) => r.id,
    editable: true,
    ...extra,
  });
}

afterEach(() => {
  grid?.destroy();
  host?.remove();
  vi.unstubAllGlobals();
});

const key = (target: Element, k: string, init: KeyboardEventInit = {}) =>
  target.dispatchEvent(
    new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init }),
  );
const editor = () => host.querySelector<HTMLElement>('.gn-editor-select')!;
const list = (control: Element) => document.getElementById(control.getAttribute('aria-controls')!);

describe('select editor', () => {
  it('is the grid’s own drop-down, open with the editor on the current value', () => {
    make();
    grid.startEditing(1, 1);
    const ed = editor();
    expect(ed.classList.contains('gn-select')).toBe(true);
    expect(ed.getAttribute('role')).toBe('combobox');
    expect(document.activeElement).toBe(ed);
    expect(labelOf(ed)).toBe('South');
    // on the grid root, over the cells
    const l = list(ed)!;
    expect(l.parentElement).toBe(grid.root);
    expect(ed.getAttribute('aria-expanded')).toBe('true');
    expect(l.querySelector('.gn-active')!.textContent).toBe('South');
  });

  it('moves with the arrows and saves with Enter, which goes on below', () => {
    make();
    grid.startEditing(0, 1);
    key(editor(), 'ArrowDown');
    expect(labelOf(editor())).toBe('South');
    key(editor(), 'Enter');
    expect(grid.isEditing).toBe(false);
    expect(grid.getValue(1, 'region')).toBe('South');
    expect(grid.getFocusedCell()).toMatchObject({ rowIndex: 1 });
    expect(host.querySelector('.gn-list')).toBeNull();
  });

  it('cancels with Escape and saves a clicked choice', () => {
    make();
    grid.startEditing(0, 1);
    key(editor(), 'ArrowDown');
    key(editor(), 'Escape');
    expect(grid.getValue(1, 'region')).toBe('North');
    grid.startEditing(0, 1);
    choose(editor(), '2');
    expect(grid.isEditing).toBe(false);
    expect(grid.getValue(1, 'region')).toBe('West');
  });

  it('starts on the choice the typed key begins, and jumps as letters are typed', () => {
    make();
    grid.setFocusedCell(0, 'region');
    key(grid.elements.scroller, 'w');
    expect(grid.isEditing).toBe(true);
    expect(labelOf(editor())).toBe('West');
    key(editor(), 's');
    expect(labelOf(editor())).toBe('South');
  });

  it('keeps a value of a required column that is not among the options', () => {
    make({
      columns: [
        { field: 'name' },
        { field: 'region', type: 'select', required: true, options: ['South', 'West'] },
      ],
    });
    grid.startEditing(0, 1);
    expect(itemsOf(editor())).toEqual(['South', 'West']);
    grid.stopEditing();
    expect(grid.getValue(1, 'region')).toBe('North');
  });
});

describe('drop-downs of the grid', () => {
  it('filter row: picks a value, keys step through it closed, Escape only closes the list', () => {
    make({ filterRow: true });
    const sel = host.querySelector('.gn-filter-select')!;
    expect(sel.classList.contains('gn-select')).toBe(true);
    choose(sel, '1');
    expect(grid.getDisplayedRows().map((r) => r.name)).toEqual(['Bob']);
    expect(list(sel)).toBeNull();
    key(sel, 'ArrowDown');
    expect(valueOf(sel)).toBe('2');
    expect(grid.getDisplayedRows().map((r) => r.name)).toEqual(['Cid']);
    key(sel, 'Enter');
    expect(list(sel)).not.toBeNull();
    const esc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true });
    const seen = vi.fn();
    grid.root.addEventListener('keydown', seen);
    sel.dispatchEvent(esc);
    expect(list(sel)).toBeNull();
    expect(seen).not.toHaveBeenCalled();
  });

  it('a scroll of the grid or the page closes the list, one in the list does not', () => {
    make({ filterRow: true });
    const sel = host.querySelector('.gn-filter-select')!;
    sel.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    list(sel)!.dispatchEvent(new Event('scroll'));
    expect(list(sel)).not.toBeNull();
    grid.elements.scroller.dispatchEvent(new Event('scroll'));
    expect(list(sel)).toBeNull();
  });

  it('an editor whose list closed opens it again with the arrows, without saving', () => {
    make();
    grid.startEditing(0, 1);
    grid.elements.scroller.dispatchEvent(new Event('scroll'));
    expect(list(editor())).toBeNull();
    key(editor(), 'ArrowDown');
    expect(grid.isEditing).toBe(true);
    expect(list(editor())).not.toBeNull();
  });

  it('a press outside closes the list', () => {
    make({ filterRow: true });
    const sel = host.querySelector('.gn-filter-select')!;
    sel.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    expect(list(sel)).not.toBeNull();
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(list(sel)).toBeNull();
  });
});

describe('nativeControls and components', () => {
  it('nativeControls: true uses the browser’s select', () => {
    make({ nativeControls: true, filterRow: true });
    expect(host.querySelector('select.gn-filter-select')).not.toBeNull();
    grid.startEditing(0, 1);
    const ed = host.querySelector<HTMLSelectElement>('select.gn-editor-select')!;
    expect([...ed.options].map((o) => o.text)).toEqual(['', 'North', 'South', 'West']);
    ed.value = '2';
    ed.dispatchEvent(new Event('change'));
    expect(grid.getValue(1, 'region')).toBe('West');
  });

  it('nativeControls: "touch" only on touch screens', () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === '(pointer: coarse)' }));
    make({ nativeControls: 'touch', filterRow: true });
    expect(host.querySelector('select.gn-filter-select')).not.toBeNull();
    grid.destroy();
    host.remove();
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    make({ nativeControls: 'touch', filterRow: true });
    expect(host.querySelector('.gn-select.gn-filter-select')).not.toBeNull();
  });

  it('components.select builds every drop-down, over nativeControls', () => {
    const made: Array<{ p: SelectParams; set: (v: string) => void }> = [];
    make({
      nativeControls: true,
      filterRow: true,
      pagination: true,
      components: {
        select: (p) => {
          const el = document.createElement('my-select');
          el.className = p.className ?? '';
          let value = p.value;
          made.push({ p, set: (v) => (value = v) });
          return {
            el,
            get value() {
              return value;
            },
            set value(v) {
              value = v;
            },
            setOptions: () => {},
            focus: () => el.focus(),
          };
        },
      },
    });
    expect(host.querySelector('my-select.gn-filter-select')).not.toBeNull();
    expect(host.querySelector('my-select.gn-pager-select')).not.toBeNull();
    grid.startEditing(0, 1);
    expect(host.querySelector('my-select.gn-editor-select')).not.toBeNull();
    const ed = made.find((x) => x.p.editor)!;
    expect(ed.p.options.map((o) => o.label)).toEqual(['', 'North', 'South', 'West']);
    expect(ed.p.container).toBe(grid.root);
    // the user picks West in the app's control
    ed.set('2');
    ed.p.onChange('2');
    expect(grid.isEditing).toBe(false);
    expect(grid.getValue(1, 'region')).toBe('West');
  });
});
