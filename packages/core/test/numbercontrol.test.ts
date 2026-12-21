import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGrid, type Grid, type NumberFactory } from '../src';
import { createNumber, nativeNumber, numberBox } from '../src/ui/numberControl';

const type = (box: HTMLInputElement, text: string) => {
  box.value = text;
  box.dispatchEvent(new Event('input', { bubbles: true }));
};

describe('the grid number box', () => {
  it('takes numbers the locale way and tells each new one', () => {
    const onChange = vi.fn();
    const c = numberBox({ value: 1234.5, locale: 'de-DE', className: 'gn-input', onChange });
    const box = c.el as HTMLInputElement;
    expect(box.type).toBe('text');
    expect(box.className).toBe('gn-number-box gn-input');
    expect(box.value).toBe('1234,5');
    type(box, '12,25');
    expect(onChange).toHaveBeenLastCalledWith(12.25);
    // on the way to a number: nothing yet
    type(box, '-');
    expect(onChange).toHaveBeenCalledTimes(1);
    type(box, '');
    expect(onChange).toHaveBeenLastCalledWith(null);
    c.value = 3;
    expect(box.value).toBe('3');
    expect(c.value).toBe(3);
    c.destroy?.();
  });
});

describe('the browser number box', () => {
  it('is an input type=number with the limits', () => {
    const onChange = vi.fn();
    const c = nativeNumber({ value: 5, min: 1, max: 9, decimals: 0, onChange });
    const box = c.el as HTMLInputElement;
    expect([box.type, box.min, box.max, box.step, box.value]).toEqual([
      'number',
      '1',
      '9',
      '1',
      '5',
    ]);
    type(box, '7');
    expect(onChange).toHaveBeenLastCalledWith(7);
  });
});

describe('createNumber', () => {
  it("takes the app's own, the browser's with nativeControls, else the grid's", () => {
    const p = { value: null, onChange: () => {} };
    const mine = vi.fn(() => ({ el: document.createElement('span'), value: null, focus() {} }));
    expect(createNumber({ components: { number: mine }, locale: 'vi-VN' }, p).el.tagName).toBe(
      'SPAN',
    );
    expect(mine).toHaveBeenCalledWith(expect.objectContaining({ locale: 'vi-VN' }));
    expect((createNumber({ nativeControls: true }, p).el as HTMLInputElement).type).toBe('number');
    expect(createNumber({}, p).el.classList.contains('gn-number-box')).toBe(true);
  });
});

describe("the grid's number boxes", () => {
  let host: HTMLElement;
  let grid: Grid<{ id: number; qty: number }>;
  afterEach(() => {
    grid.destroy();
    host.remove();
  });

  it("are the app's own with components.number: pager and row form", async () => {
    const made: string[] = [];
    const mine: NumberFactory = (p) => {
      made.push(p.className ?? '');
      const box = document.createElement('input');
      box.className = `mine ${p.className ?? ''}`;
      box.value = p.value === null ? '' : String(p.value);
      return {
        el: box,
        get value() {
          return box.value === '' ? null : Number(box.value);
        },
        set value(n) {
          box.value = n === null ? '' : String(n);
        },
        focus: () => box.focus(),
      };
    };
    host = document.createElement('div');
    document.body.appendChild(host);
    grid = createGrid(host, {
      columns: [{ field: 'qty', type: 'number' }],
      rowData: Array.from({ length: 30 }, (_, i) => ({ id: i + 1, qty: i })),
      getRowId: (r) => r.id,
      pagination: true,
      pageSize: 10,
      editable: true,
      components: { number: mine },
    });
    const pager = host.querySelector<HTMLInputElement>('.gn-pager-input')!;
    expect(pager.classList.contains('mine')).toBe(true);
    expect(pager.value).toBe('1');
    pager.value = '3';
    pager.dispatchEvent(new Event('change', { bubbles: true }));
    expect(grid.getPage()).toBe(2);

    const done = grid.openRowForm(5);
    const qty = host.querySelector<HTMLInputElement>('dialog.gn-row-form input.mine')!;
    expect(qty.value).toBe('4');
    qty.value = '40';
    host
      .querySelector('dialog.gn-row-form form')!
      .dispatchEvent(new Event('submit', { cancelable: true }));
    await done;
    expect(grid.getRowData().find((r) => r.id === 5)!.qty).toBe(40);
    expect(made).toContain('gn-input gn-input-number');
  });
});
