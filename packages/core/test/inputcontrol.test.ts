import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGrid, type Grid, type InputFactory } from '../src';
import { createInput, textInput } from '../src/ui/inputControl';

describe('the grid text box', () => {
  it('is an input that tells each change', () => {
    const onInput = vi.fn();
    const c = textInput({ value: 'a', kind: 'search', className: 'x', label: 'Find', onInput });
    const box = c.el as HTMLInputElement;
    expect([box.tagName, box.type, box.className, box.value]).toEqual([
      'INPUT',
      'search',
      'x',
      'a',
    ]);
    expect(box.getAttribute('aria-label')).toBe('Find');
    box.value = 'ab';
    box.dispatchEvent(new Event('input'));
    expect(onInput).toHaveBeenLastCalledWith('ab');
    c.value = 'z';
    expect(box.value).toBe('z');
    expect(onInput).toHaveBeenCalledTimes(1);
  });

  it('is a textarea when multiline', () => {
    expect(textInput({ value: '', kind: 'multiline', onInput() {} }).el.tagName).toBe('TEXTAREA');
  });

  it("is the app's own with components.input", () => {
    const mine = vi.fn(() => ({ el: document.createElement('span'), value: '', focus() {} }));
    expect(
      createInput({ components: { input: mine } }, { value: '', onInput() {} }).el.tagName,
    ).toBe('SPAN');
    expect(createInput({}, { value: '', onInput() {} }).el.tagName).toBe('INPUT');
  });
});

describe("the grid's text boxes with components.input", () => {
  let host: HTMLElement;
  let grid: Grid<{ id: number; team: string; note: string }>;
  afterEach(() => {
    grid.destroy();
    host.remove();
  });

  /** A text box of the app's: an input inside a wrapper. */
  const mine: InputFactory = (p) => {
    const wrap = document.createElement('span');
    wrap.className = `mine ${p.className ?? ''}`;
    const box = document.createElement('input');
    box.value = p.value;
    box.addEventListener('input', () => p.onInput(box.value));
    wrap.appendChild(box);
    return {
      el: wrap,
      get value() {
        return box.value;
      },
      set value(v) {
        box.value = v;
      },
      focus: () => box.focus(),
    };
  };

  const type = (box: HTMLInputElement, text: string) => {
    box.value = text;
    box.dispatchEvent(new Event('input', { bubbles: true }));
  };

  it('fills the filter row, filter popup, side panel, find bar and row form', async () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    grid = createGrid(host, {
      columns: [{ field: 'team' }, { field: 'note' }],
      filterRow: true,
      rowData: [
        { id: 1, team: 'Alpha', note: 'x' },
        { id: 2, team: 'Beta', note: 'y' },
      ],
      getRowId: (r) => r.id,
      editable: true,
      sidePanel: { open: 'columns' },
      components: { input: mine },
    });

    // filter row
    expect(host.querySelector('.mine.gn-filter-input')).not.toBeNull();

    // filter popup search
    host.querySelector<HTMLElement>('.gn-header-leaf[data-col-id="team"] .gn-filter-btn')!.click();
    const search = host.querySelector<HTMLElement>('.gn-filter-menu .mine.gn-fm-search')!;
    type(search.querySelector('input')!, 'alp');
    const shown = [...host.querySelectorAll<HTMLElement>('.gn-fm-list .gn-fm-item')].filter(
      (i) => !i.hidden,
    );
    expect(shown).toHaveLength(1);
    expect(shown[0].textContent).toContain('Alpha');
    host
      .querySelector<HTMLElement>('.gn-filter-menu .gn-fm-cancel, .gn-filter-menu .gn-fm-apply')
      ?.click();

    // side panel search
    expect(host.querySelector('.gn-side .mine.gn-side-search')).not.toBeNull();

    // find bar
    grid.openFind();
    expect(host.querySelectorAll('.gn-find .mine.gn-find-input')).toHaveLength(2);

    // row form text field
    const done = grid.openRowForm(1);
    const note = host.querySelector<HTMLElement>(
      'dialog.gn-row-form .mine.gn-input[data-name="note"]',
    )!;
    type(note.querySelector('input')!, 'changed');
    host
      .querySelector('dialog.gn-row-form form')!
      .dispatchEvent(new Event('submit', { cancelable: true }));
    await done;
    expect(grid.getRowData().find((r) => r.id === 1)!.note).toBe('changed');
  });
});
