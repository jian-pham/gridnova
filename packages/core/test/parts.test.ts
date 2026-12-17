import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type ColumnDef, type Grid, type GridOptions } from '../src';
import { dateEditor, dateRangeEditor, dateTimeEditor } from '../src/editing/dateEditors';
import { fileEditor, fileRenderer } from '../src/editing/fileInput';
import { multiSelectEditor } from '../src/editing/multiSelect';
import { numberEditor } from '../src/editing/numberInput';
import { treeSelectEditor, treeSelectRenderer } from '../src/editing/treeSelect';
import { avatarRenderer, imageRenderer } from '../src/ui/renderers/media';
import { ratingEditor, ratingRenderer } from '../src/ui/renderers/rating';
import { progressRenderer, sliderEditor } from '../src/ui/renderers/slider';
import { tagsRenderer } from '../src/ui/renderers/tags';

/*
 * Every element the grid draws carries a `gn-` class, so a page can style any part of it
 * with plain CSS. Content the user's own renderers draw is theirs and is not checked.
 */

type Row = Record<string, any>;

let host: HTMLElement;
let grid: Grid<Row>;

const tree = [{ value: 'a', label: 'A', children: [{ value: 'a1', label: 'A1' }] }];
const rows: Row[] = Array.from({ length: 12 }, (_, i) => ({
  id: i,
  name: `Name ${i}`,
  city: i % 2 ? 'Hanoi' : 'Hue',
  qty: i,
  on: i % 2 === 0,
  day: '2024-01-02',
  when: '2024-01-02T10:00',
  span: ['2024-01-01', '2024-01-05'],
  kind: 'x',
  tags: ['red', 'blue'],
  stars: 3,
  pct: 40,
  who: 'Ann Lee',
  pic: 'a.png',
  file: { name: 'a.txt', size: 10, url: '/a.txt' },
  place: 'a1',
  memo: 'long text',
}));

const columns: ColumnDef<Row>[] = [
  { field: 'name', checkboxSelection: true, rowDrag: true, filter: true },
  { header: 'Place', children: [{ field: 'city', filter: 'set' }] },
  { field: 'qty', type: 'number', aggregate: 'sum', filter: true, editor: numberEditor() },
  { field: 'on', type: 'boolean' },
  { field: 'day', type: 'date', filter: true, editor: dateEditor() },
  { field: 'when', editor: dateTimeEditor() },
  { field: 'span', editor: dateRangeEditor() },
  { field: 'kind', editor: 'select', options: ['x', 'y'] },
  {
    field: 'tags',
    renderer: tagsRenderer(),
    editor: multiSelectEditor({ options: ['red', 'blue'] } as any),
  },
  { field: 'stars', renderer: ratingRenderer(), editor: ratingEditor() },
  { field: 'pct', renderer: progressRenderer(), editor: sliderEditor() },
  { field: 'who', renderer: avatarRenderer() },
  { field: 'pic', renderer: imageRenderer() },
  { field: 'file', renderer: fileRenderer(), editor: fileEditor() },
  {
    field: 'place',
    renderer: treeSelectRenderer({ tree } as any),
    editor: treeSelectEditor({ tree } as any),
  },
  { field: 'memo', editor: 'textarea' },
] as any[];

function make(options: Partial<GridOptions<Row>> = {}): Grid<Row> {
  host = document.createElement('div');
  document.body.appendChild(host);
  return createGrid<Row>(host, {
    columns,
    rowData: rows,
    getRowId: (r) => r.id,
    editable: true,
    ...options,
  });
}

afterEach(() => {
  grid?.destroy();
  host?.remove();
});

/** Elements under the root without a `gn-` class, as `tag in .parent-class`. */
function unnamed(): string[] {
  const root = host.querySelector('.gn-root')!;
  const out = new Set<string>();
  for (const n of [root, ...root.querySelectorAll('*')]) {
    if (n.namespaceURI !== 'http://www.w3.org/1999/xhtml') continue; // icons' SVG
    if ([...n.classList].some((c) => c.startsWith('gn-'))) continue;
    const parent = [...(n.parentElement?.classList ?? [])].find((c) => c.startsWith('gn-'));
    out.add(`<${n.tagName.toLowerCase()}> in .${parent}`);
  }
  return [...out];
}

function check(label: string): void {
  expect(unnamed(), label).toEqual([]);
}

describe('every part has a class', () => {
  it('in the grid, its bars and its pop-ups', () => {
    grid = make({
      sidePanel: true,
      toolbar: true,
      statusBar: true,
      pagination: true,
      groupPanel: true,
      findBar: true,
      rowSelection: 'multiple',
      enableRangeSelection: true,
      rowNumbers: true,
      showFooter: true,
      pinnedTopRowData: [rows[0]],
    } as any);
    check('grid');
    for (const p of ['columns', 'filters', 'pivot'] as const) {
      grid.openSidePanel(p as any);
      check(`side panel ${p}`);
    }
    grid.openHeaderMenu('name', { x: 1, y: 1 });
    check('header menu');
    grid.closeMenu();
    for (const c of ['name', 'city', 'qty', 'day']) {
      grid.openFilterMenu(c, { x: 1, y: 1 });
      check(`filter menu ${c}`);
      grid.closeFilterMenu();
    }
    grid.openFilterBuilder();
    check('filter builder');
    grid.openFind('Name', { replace: true });
    check('find bar');
    grid.closeFind();
    grid.openNoteEditor(1, 'name');
    check('note editor');
    void grid.openRowForm(1);
    check('row form');
  });

  it('in every editor', () => {
    grid = make();
    const cols = grid.getColumns().filter((c) => !c.hidden);
    let opened = 0;
    cols.forEach((c, i) => {
      if (!grid.startEditing(1, i)) return;
      opened++;
      check(`editor of ${c.colId}`);
      grid.stopEditing(true);
    });
    expect(opened).toBeGreaterThan(10);
  });

  it('when grouped, in spreadsheet mode and as cards', () => {
    grid = make({ groupBy: ['city'], spreadsheet: true } as any);
    check('grouped spreadsheet');
    grid.destroy();
    host.remove();
    grid = make({ listView: { breakpoint: 99999 } } as any);
    check('list view');
  });
});

describe('names to style by', () => {
  it('gives the root the id from `id`', () => {
    grid = make({ id: 'orders' });
    expect(host.querySelector('.gn-root')!.id).toBe('orders');
    grid.setOptions({ id: undefined });
    expect(host.querySelector('.gn-root')!.hasAttribute('id')).toBe(false);
  });

  it('marks rows with their id and cells with their column', () => {
    grid = make({ showFooter: true, pinnedTopRowData: [{ ...rows[0], id: 'top' }] } as any);
    const row = host.querySelector<HTMLElement>('.gn-body .gn-row[data-row-id="3"]')!;
    expect(row).not.toBeNull();
    expect(row.querySelector('.gn-cell[data-col-id="qty"]')!.textContent).toBe('3');
    expect(host.querySelector('.gn-pinned-top .gn-row')!.getAttribute('data-row-id')).toBeTruthy();
    expect(host.querySelector('.gn-footer-cell[data-col-id="qty"]')).not.toBeNull();
    expect(host.querySelector('.gn-header-cell[data-col-id="qty"]')).not.toBeNull();
  });
});
