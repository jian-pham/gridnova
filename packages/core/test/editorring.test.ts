import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type Grid, type GridOptions } from '../src';

interface Row {
  id: number;
  name: string;
  done: boolean;
}

let grid: Grid<Row> | undefined;

afterEach(() => {
  grid?.destroy();
  grid = undefined;
  document.body.innerHTML = '';
});

function make(extra: Partial<GridOptions<Row>> = {}): Grid<Row> {
  const host = document.createElement('div');
  document.body.appendChild(host);
  grid = createGrid<Row>(host, {
    columns: [
      { field: 'name', header: 'Name' },
      { field: 'done', header: 'Done', type: 'boolean' },
    ],
    rowData: [
      { id: 1, name: 'a', done: false },
      { id: 2, name: 'b', done: true },
    ],
    getRowId: (r) => r.id,
    editable: true,
    ...extra,
  });
  return grid;
}

const ring = (g: Grid<Row>) => g.root.querySelector<HTMLElement>(':scope > .gn-editor-ring');

describe('editor ring layer', () => {
  it('follows the open editor on a layer of the root and goes with it', () => {
    const g = make();
    expect(ring(g)).toBeNull();
    expect(g.startEditing(0, 0)).toBe(true);
    const el = ring(g);
    expect(el).not.toBeNull();
    // right after the scroller, so the toolbar and the side panel stay over it
    expect(el!.previousElementSibling).toBe(g.elements.scroller);
    expect(el!.getAttribute('aria-hidden')).toBe('true');
    // jsdom has no layout: nothing of the editor shows, so the editor keeps its own ring
    expect(el!.hidden).toBe(true);
    expect(g.root.querySelector('.gn-editor')!.classList.contains('gn-editor-ringed')).toBe(false);
    g.stopEditing(true);
    expect(ring(g)).toBeNull();
  });

  it('is not used for the check box editor', () => {
    const g = make();
    g.startEditing(0, 1);
    expect(ring(g)).toBeNull();
  });

  it('goes away when the grid is destroyed with the editor open', () => {
    const g = make();
    g.startEditing(0, 0);
    const root = g.root;
    g.destroy();
    grid = undefined;
    expect(root.querySelector('.gn-editor-ring')).toBeNull();
  });

  it('follows the focused editor of a row in full-row editing and goes with the row', () => {
    const g = make({ editType: 'row' });
    const tab = () =>
      document.activeElement!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }),
      );
    g.setFocusedCell(0, 'name');
    g.elements.scroller.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
    );
    expect(g.isRowEditing).toBe(true);
    expect(ring(g)).not.toBeNull();
    // onto the check box: no ring
    tab();
    expect(ring(g)).toBeNull();
    // round to the text editor again
    tab();
    expect(ring(g)).not.toBeNull();
    g.root
      .querySelector('.gn-editor')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(g.isRowEditing).toBe(false);
    expect(ring(g)).toBeNull();
  });
});
