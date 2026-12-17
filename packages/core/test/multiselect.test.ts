import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type ColumnDef, type Grid, type GridOptions } from '../src';
import { multiSelectEditor, type MultiSelectEditorOptions } from '../src/editing/multiSelect';
import { tagsRenderer } from '../src/ui/renderers/tags';

interface Row {
  id: number;
  name: string;
  tags: unknown;
  kind?: string;
}

let host: HTMLElement;
let grid: Grid<Row>;

const OPTIONS = [
  { value: 'r', label: 'Red', color: '#e11d48' },
  { value: 'g', label: 'Green' },
  { value: 'b', label: 'Blue' },
  { value: 'y', label: 'Yellow' },
];

function make(
  col: Partial<ColumnDef<Row>> = {},
  ed: MultiSelectEditorOptions = {},
  rows?: Row[],
  extra: Partial<GridOptions<Row>> = {},
) {
  host = document.createElement('div');
  document.body.appendChild(host);
  grid = createGrid<Row>(host, {
    columns: [
      { field: 'name' },
      {
        field: 'tags',
        editor: multiSelectEditor(ed),
        renderer: tagsRenderer({ max: 2 }),
        options: OPTIONS,
        ...col,
      },
    ],
    rowData: rows ?? [
      { id: 1, name: 'Ann', tags: ['r', 'b'] },
      { id: 2, name: 'Bob', tags: null },
      { id: 3, name: 'Cid', tags: 'Green, y' },
      { id: 4, name: 'Dan', tags: ['r', 'g', 'b', 'y'] },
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

const key = (target: Element, k: string, init: KeyboardEventInit = {}) =>
  target.dispatchEvent(
    new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init }),
  );
const editor = () => host.querySelector<HTMLElement>('.gn-editor-multiselect')!;
const box = () => editor().querySelector<HTMLInputElement>('.gn-ms-input')!;
const list = () => document.getElementById(box().getAttribute('aria-controls')!);
const lines = () => [...(list()?.querySelectorAll<HTMLElement>('.gn-list-option') ?? [])];
const lineTexts = () => lines().map((l) => l.textContent);
const checked = () =>
  lines()
    .filter((l) => l.getAttribute('aria-selected') === 'true')
    .map((l) => l.textContent);
const chipTexts = () =>
  [...editor().querySelectorAll('.gn-ms-chip .gn-tag-text')].map((c) => c.textContent);
const cell = (r: number) =>
  host.querySelector<HTMLElement>(`.gn-row[data-r="${r}"] .gn-cell[data-c="1"]`)!;
/** The value of the row at display index `r` (ids are `r + 1`). */
const valueAt = (r: number) => grid.getValue(r + 1, 'tags');
const type = (text: string) => {
  box().value = text;
  box().dispatchEvent(new Event('input', { bubbles: true }));
};

describe('multi select editor', () => {
  it('opens a multi-selectable list on the grid root with the chosen lines checked', () => {
    make();
    grid.startEditing(0, 1);
    expect(document.activeElement).toBe(box());
    const l = list()!;
    expect(l.parentElement).toBe(grid.root);
    expect(l.getAttribute('aria-multiselectable')).toBe('true');
    expect(lineTexts()).toEqual(['Red', 'Green', 'Blue', 'Yellow']);
    expect(checked()).toEqual(['Red', 'Blue']);
    expect(chipTexts()).toEqual(['Red', 'Blue']);
  });

  it('toggles lines with a click and with Space, keeping the list open; Enter saves in option order', () => {
    make();
    grid.startEditing(0, 1);
    key(box(), 'ArrowDown'); // Red
    key(box(), ' ');
    expect(checked()).toEqual(['Blue']);
    lines()[3].click(); // Yellow on
    expect(list()).not.toBeNull();
    expect(checked()).toEqual(['Blue', 'Yellow']);
    key(box(), 'ArrowUp');
    key(box(), 'ArrowUp');
    key(box(), ' '); // Green on
    expect(chipTexts()).toEqual(['Blue', 'Yellow', 'Green']);
    expect(grid.isEditing).toBe(true);
    key(box(), 'Enter');
    expect(grid.isEditing).toBe(false);
    expect(valueAt(0)).toEqual(['g', 'b', 'y']);
  });

  it('removes chips with Backspace on the empty box, with their × and from the chips', () => {
    make();
    grid.startEditing(3, 1);
    expect(chipTexts()).toEqual(['Red', 'Green', 'Blue', 'Yellow']);
    key(box(), 'Backspace');
    expect(chipTexts()).toEqual(['Red', 'Green', 'Blue']);
    const x = editor().querySelectorAll<HTMLButtonElement>('.gn-tag-remove')[0];
    expect(x.getAttribute('aria-label')).toBe('Remove Red');
    x.click();
    expect(chipTexts()).toEqual(['Green', 'Blue']);
    // ArrowLeft goes to the last chip; Delete removes it and the focus goes to its neighbour
    key(box(), 'ArrowLeft');
    expect(document.activeElement?.textContent).toContain('Blue');
    key(document.activeElement!, 'Delete');
    expect(chipTexts()).toEqual(['Green']);
    expect(document.activeElement?.textContent).toContain('Green');
    expect(grid.isEditing).toBe(true);
    key(document.activeElement!, 'ArrowRight');
    expect(document.activeElement).toBe(box());
    key(box(), 'Enter');
    expect(valueAt(3)).toEqual(['g']);
  });

  it('narrows the list as you type; Enter checks the match and clears the box', () => {
    make();
    grid.startEditing(1, 1);
    type('e');
    expect(lineTexts()).toEqual(['Red', 'Green', 'Blue', 'Yellow']);
    type('ue');
    expect(lineTexts()).toEqual(['Blue']);
    key(box(), 'Enter');
    expect(grid.isEditing).toBe(true);
    expect(box().value).toBe('');
    expect(chipTexts()).toEqual(['Blue']);
    expect(lineTexts()).toHaveLength(4);
    key(box(), 'Enter');
    expect(valueAt(1)).toEqual(['b']);
  });

  it('Space types in the box while searching, until the arrows move', () => {
    make();
    grid.startEditing(1, 1);
    type('gr');
    const space = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
    box().dispatchEvent(space);
    expect(space.defaultPrevented).toBe(false);
    key(box(), 'ArrowDown');
    key(box(), ' ');
    expect(chipTexts()).toEqual(['Green']);
  });

  it('Escape cancels; an empty choice saves null; untouched keeps the value as it was', () => {
    make();
    grid.startEditing(0, 1);
    lines()[1].click();
    key(box(), 'Escape');
    expect(grid.isEditing).toBe(false);
    expect(valueAt(0)).toEqual(['r', 'b']);
    grid.startEditing(2, 1);
    key(box(), 'Enter');
    expect(valueAt(2)).toBe('Green, y');
    grid.startEditing(0, 1);
    key(box(), 'Backspace');
    key(box(), 'Backspace');
    key(box(), 'Enter');
    expect(valueAt(0)).toBeNull();
  });

  it('reads a comma-separated text by label or value', () => {
    make();
    grid.startEditing(2, 1);
    expect(chipTexts()).toEqual(['Green', 'Yellow']);
    lines()[0].click();
    key(box(), 'Enter');
    expect(valueAt(2)).toEqual(['r', 'g', 'y']);
  });

  it('creatable: Enter on unmatched text adds it; otherwise it goes to the grid', () => {
    make({}, { creatable: true });
    grid.startEditing(1, 1);
    type('Purple');
    key(box(), 'Enter');
    expect(grid.isEditing).toBe(true);
    expect(chipTexts()).toEqual(['Purple']);
    type('red');
    key(box(), 'Enter'); // names an option: checks it
    key(box(), 'Enter');
    expect(valueAt(1)).toEqual(['r', 'Purple']);
    grid.destroy();
    host.remove();
    make();
    grid.startEditing(1, 1);
    type('Purple');
    key(box(), 'Enter');
    expect(grid.isEditing).toBe(false);
    expect(valueAt(1)).toBeNull();
  });

  it('max: the other lines are disabled once it is reached', () => {
    make({}, { max: 2 });
    grid.startEditing(0, 1);
    expect(lines()[1].getAttribute('aria-disabled')).toBe('true');
    lines()[1].click();
    expect(chipTexts()).toEqual(['Red', 'Blue']);
    key(box(), 'Backspace');
    expect(lines()[1].hasAttribute('aria-disabled')).toBe(false);
  });

  it('lists the row’s own options when options is a function', () => {
    make(
      {
        options: (row: Row) =>
          row.kind === 'fruit'
            ? [
                { value: 'a', label: 'Apple' },
                { value: 'p', label: 'Pear' },
              ]
            : ['x', 'z'],
      },
      {},
      [
        { id: 1, name: 'Ann', tags: ['p'], kind: 'fruit' },
        { id: 2, name: 'Bob', tags: ['z'] },
      ],
    );
    expect(cell(0).textContent).toBe('Pear');
    grid.startEditing(0, 1);
    expect(lineTexts()).toEqual(['Apple', 'Pear']);
    lines()[0].click();
    key(box(), 'Enter');
    expect(valueAt(0)).toEqual(['a', 'p']);
    grid.startEditing(1, 1);
    expect(lineTexts()).toEqual(['x', 'z']);
  });

  it('keeps the focus in the box on presses in the list and on chips', () => {
    make();
    grid.startEditing(0, 1);
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    list()!.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true);
    const onChip = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    editor().querySelector('.gn-ms-chip')!.dispatchEvent(onChip);
    expect(onChip.defaultPrevented).toBe(true);
  });

  it('closes its list with the editor', () => {
    make();
    grid.startEditing(0, 1);
    expect(list()).not.toBeNull();
    key(box(), 'Tab');
    expect(grid.isEditing).toBe(false);
    expect(host.querySelector('.gn-ms-list')).toBeNull();
  });
});

describe('tags renderer', () => {
  it('draws a chip per value with its label, "+N" past max, and a title naming all', () => {
    make();
    const tags = [...cell(0).querySelectorAll('.gn-tag')].map((t) => t.textContent);
    expect(tags).toEqual(['Red', 'Blue']);
    const many = cell(3);
    expect([...many.querySelectorAll('.gn-tag')].map((t) => t.textContent)).toEqual([
      'Red',
      'Green',
      '+2',
    ]);
    expect(many.querySelector('.gn-tag-more')).not.toBeNull();
    expect(many.querySelector<HTMLElement>('.gn-tags')!.title).toBe('Red, Green, Blue, Yellow');
    expect(cell(1).querySelector('.gn-tag')).toBeNull();
  });

  it('splits a comma-separated text and takes the option’s colour, or the given one', () => {
    make({ renderer: tagsRenderer({ colors: { g: 'rgb(1, 2, 3)' } }) });
    const tags = [...cell(2).querySelectorAll<HTMLElement>('.gn-tag')];
    expect(tags.map((t) => t.textContent)).toEqual(['Green', 'Yellow']);
    expect(tags[0].style.getPropertyValue('--gn-tag-color')).toBe('rgb(1, 2, 3)');
    const red = cell(0).querySelector<HTMLElement>('.gn-tag')!;
    expect(red.style.getPropertyValue('--gn-tag-color')).toBe('#e11d48');
    // a palette slot for the others
    expect(tags[1].className).toMatch(/gn-tag-c\d/);
  });

  it('shows a single value as one chip and takes "+N" text from localeText', () => {
    make(
      {},
      {},
      [
        { id: 1, name: 'Ann', tags: ['r', 'g', 'b'] },
        { id: 2, name: 'B', tags: 'b' },
      ],
      {
        localeText: { tagsMore: '{count} more' } as never,
      },
    );
    expect(cell(0).querySelector('.gn-tag-more')!.textContent).toBe('1 more');
    expect(cell(1).textContent).toBe('Blue');
  });
});
