import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DateControl, DateParams } from '../src';
import { calendarDate } from '../src/ui/DateField';
import { createDate, nativeDate } from '../src/ui/dateControl';

let control: DateControl | undefined;
let container: HTMLElement;

function make(p: Partial<DateParams> = {}, factory = calendarDate): DateControl {
  container = document.createElement('div');
  document.body.appendChild(container);
  control = factory({ value: null, locale: 'en-US', container, onChange: () => {}, ...p });
  container.appendChild(control.el);
  return control;
}

afterEach(() => {
  control?.destroy?.();
  control = undefined;
  container.remove();
});

const box = () => control!.el.querySelector<HTMLInputElement>('.gn-date-field-input')!;
const type = (text: string) => {
  box().value = text;
  box().dispatchEvent(new Event('input', { bubbles: true }));
};
const calendar = () => container.querySelector<HTMLElement>('.gn-calendar');
const day = (date: string) => calendar()!.querySelector<HTMLElement>(`[data-date="${date}"]`)!;
const openWithButton = () =>
  control!.el.querySelector<HTMLButtonElement>('.gn-date-field-btn')!.click();

describe('the grid date box', () => {
  it('shows the locale date, takes typed dates and tells them', () => {
    const onChange = vi.fn();
    make({ value: new Date(2024, 0, 15), onChange, className: 'gn-input' });
    expect(control!.el.className).toBe('gn-date-field gn-input');
    expect(box().value).toBe('01/15/2024');

    type('2/3/2024');
    expect(onChange).toHaveBeenLastCalledWith(new Date(2024, 1, 3));
    expect(control!.value).toEqual(new Date(2024, 1, 3));

    type('31/31/2024');
    expect(box().getAttribute('aria-invalid')).toBe('true');
    expect(onChange).toHaveBeenCalledTimes(1);

    type('');
    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  it('opens the calendar from its button and takes a picked day', () => {
    const onChange = vi.fn();
    make({ value: new Date(2024, 0, 15), onChange });
    expect(calendar()).toBeNull();
    openWithButton();
    expect(calendar()).not.toBeNull();
    day('2024-01-20').click();
    expect(onChange).toHaveBeenLastCalledWith(new Date(2024, 0, 20));
    expect(box().value).toBe('01/20/2024');
    expect(calendar()).toBeNull();
  });

  it('opens with Alt+Down, and Escape closes only the calendar', () => {
    make();
    const key = (k: string, init: KeyboardEventInit = {}) => {
      const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init });
      box().dispatchEvent(e);
      return e;
    };
    const outer = vi.fn();
    container.addEventListener('keydown', outer);
    key('ArrowDown', { altKey: true });
    expect(calendar()).not.toBeNull();
    key('Escape');
    expect(calendar()).toBeNull();
    expect(outer).not.toHaveBeenCalled();
    // closed: Escape goes on to what holds the box
    key('Escape');
    expect(outer).toHaveBeenCalledTimes(1);
  });

  it('picks a range of days', () => {
    const onChange = vi.fn();
    make({ mode: 'range', value: [new Date(2024, 0, 2), new Date(2024, 0, 5)], onChange });
    expect(box().value).toBe('01/02/2024 – 01/05/2024');
    openWithButton();
    day('2024-01-10').click();
    expect(onChange).not.toHaveBeenCalled();
    day('2024-01-12').click();
    expect(onChange).toHaveBeenLastCalledWith([new Date(2024, 0, 10), new Date(2024, 0, 12)]);
  });

  it('keeps typed text as it is with `text`, and writes a pick as the owner formats it', () => {
    const onInput = vi.fn();
    make({
      mode: 'range',
      // the calendar opens on the range the text names, when the owner can tell it
      value: [new Date(2024, 0, 1), new Date(2024, 0, 1)],
      text: {
        value: '>2024-01-01',
        onInput,
        format: (v) => (Array.isArray(v) ? `${v[0].getDate()}..${v[1].getDate()}` : '?'),
      },
    });
    expect(box().value).toBe('>2024-01-01');
    type('<2024-02-01 | >2024-03-01');
    expect(onInput).toHaveBeenLastCalledWith('<2024-02-01 | >2024-03-01');
    expect(box().getAttribute('aria-invalid')).toBeNull();

    openWithButton();
    day('2024-01-10').click();
    day('2024-01-12').click();
    expect(box().value).toBe('10..12');
    expect(onInput).toHaveBeenLastCalledWith('10..12');
  });

  it('can be made read-only', () => {
    make();
    control!.disabled = true;
    expect(box().disabled).toBe(true);
    openWithButton();
    expect(calendar()).toBeNull();
  });
});

describe('the browser date box', () => {
  it('is an input type=date, two for a range', () => {
    const onChange = vi.fn();
    make({ value: new Date(2024, 0, 15), onChange, className: 'gn-input' }, nativeDate);
    const input = control!.el as HTMLInputElement;
    expect(input.type).toBe('date');
    expect(input.className).toBe('gn-input');
    expect(input.value).toBe('2024-01-15');
    input.value = '2024-02-03';
    input.dispatchEvent(new Event('change'));
    expect(onChange).toHaveBeenLastCalledWith(new Date(2024, 1, 3));
    control = undefined;
    container.remove();

    make({ mode: 'range', onChange }, nativeDate);
    const [a, b] = control!.el.querySelectorAll('input');
    a.value = '2024-03-05';
    a.dispatchEvent(new Event('change'));
    expect(onChange).toHaveBeenCalledTimes(1); // waits for the other end
    b.value = '2024-03-01';
    b.dispatchEvent(new Event('change'));
    expect(onChange).toHaveBeenLastCalledWith([new Date(2024, 2, 1), new Date(2024, 2, 5)]);
  });

  it('is a plain text box with `text`', () => {
    const onInput = vi.fn();
    make({ text: { value: '>1', onInput, format: String } }, nativeDate);
    const input = control!.el as HTMLInputElement;
    expect(input.type).toBe('text');
    expect(input.value).toBe('>1');
  });
});

describe('createDate', () => {
  const params = (): DateParams => ({
    value: null,
    container: document.body,
    onChange: () => {},
  });

  it("takes the app's own, else the browser's when asked or without the calendar", () => {
    const mine = vi.fn(() => ({ el: document.createElement('span'), value: null, focus() {} }));
    expect(createDate({ components: { date: mine } }, calendarDate, params()).el.tagName).toBe(
      'SPAN',
    );
    expect(mine).toHaveBeenCalledWith(expect.objectContaining({ container: document.body }));
    expect(createDate({ nativeControls: true }, calendarDate, params()).el.tagName).toBe('INPUT');
    expect(createDate({}, undefined, params()).el.tagName).toBe('INPUT');
    const own = createDate({ locale: 'vi-VN' }, calendarDate, params());
    expect(own.el.classList.contains('gn-date-field')).toBe(true);
    own.destroy?.();
  });
});
