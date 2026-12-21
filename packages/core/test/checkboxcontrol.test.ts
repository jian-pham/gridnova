import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGrid, type CheckboxFactory, type Grid } from '../src';
import { checkboxInput, createCheckbox } from '../src/ui/checkboxControl';

describe('the grid check box', () => {
  it('is an input type=checkbox that tells its ticks', () => {
    const onChange = vi.fn();
    const c = checkboxInput({ checked: true, className: 'gn-fm-check', label: 'A', onChange });
    const box = c.el as HTMLInputElement;
    expect([box.type, box.className, box.checked, box.getAttribute('aria-label')]).toEqual([
      'checkbox',
      'gn-fm-check',
      true,
      'A',
    ]);
    document.body.appendChild(box);
    box.click();
    box.remove();
    expect(onChange).toHaveBeenLastCalledWith(false);
    c.indeterminate = true;
    expect(box.indeterminate).toBe(true);
    c.checked = true;
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('stays out of the tab order and assistive tech when only drawn', () => {
    const box = checkboxInput({ checked: false, decorative: true, onChange: () => {} }).el;
    expect(box.tabIndex).toBe(-1);
    expect(box.getAttribute('aria-hidden')).toBe('true');
  });

  it("is the app's own with components.checkbox", () => {
    const mine = vi.fn(() => ({
      el: document.createElement('span'),
      checked: false,
      indeterminate: false,
      focus() {},
    }));
    expect(
      createCheckbox({ components: { checkbox: mine } }, { checked: true, onChange() {} }).el
        .tagName,
    ).toBe('SPAN');
    expect(createCheckbox({}, { checked: true, onChange() {} }).el.tagName).toBe('INPUT');
  });
});

describe("the grid's check boxes with components.checkbox", () => {
  let host: HTMLElement;
  let grid: Grid<{ id: number; team: string; vip: boolean }>;
  afterEach(() => {
    grid.destroy();
    host.remove();
  });

  /** A check box of the app's: a button with aria-checked. */
  const mine: CheckboxFactory = (p) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `mine ${p.className ?? ''}`;
    let on = p.checked;
    const paint = () => b.setAttribute('aria-checked', String(on));
    b.addEventListener('click', () => {
      on = !on;
      paint();
      p.onChange(on);
    });
    paint();
    return {
      el: b,
      get checked() {
        return on;
      },
      set checked(v) {
        on = v;
        paint();
      },
      indeterminate: false,
      focus: () => b.focus(),
    };
  };

  it('fills the filter popup, side panel, find bar and row form', async () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    grid = createGrid(host, {
      columns: [{ field: 'team' }, { field: 'vip', type: 'boolean' }],
      rowData: [
        { id: 1, team: 'A', vip: false },
        { id: 2, team: 'B', vip: true },
      ],
      getRowId: (r) => r.id,
      editable: true,
      sidePanel: { open: 'columns' },
      components: { checkbox: mine },
    });

    // filter popup: untick B
    host.querySelector<HTMLElement>('.gn-header-leaf[data-col-id="team"] .gn-filter-btn')!.click();
    const popup = host.querySelector<HTMLElement>('.gn-filter-menu')!;
    expect(popup.querySelector('.gn-fm-all .mine')).not.toBeNull();
    const items = [...popup.querySelectorAll<HTMLElement>('.gn-fm-list .gn-fm-item')];
    items
      .find((i) => i.textContent?.includes('B'))!
      .querySelector<HTMLElement>('.mine')!
      .click();
    popup.querySelector<HTMLElement>('.gn-fm-apply')!.click();
    expect(grid.getDisplayedRows().map((r) => r.id)).toEqual([1]);
    grid.setFilterModel({});

    // side panel: hide a column
    const side = host.querySelector<HTMLElement>('.gn-side-item[data-col-id="vip"] .mine')!;
    side.click();
    expect(grid.getColumns().find((c) => c.colId === 'vip')!.hidden).toBe(true);
    side.click();

    // find bar
    grid.openFind();
    expect(host.querySelectorAll('.gn-find-options .mine')).toHaveLength(2);

    // row form
    const done = grid.openRowForm(1);
    const vip = host.querySelector<HTMLElement>('dialog.gn-row-form .mine.gn-field-check')!;
    vip.click();
    host
      .querySelector('dialog.gn-row-form form')!
      .dispatchEvent(new Event('submit', { cancelable: true }));
    await done;
    expect(grid.getRowData().find((r) => r.id === 1)!.vip).toBe(true);
  });
});
