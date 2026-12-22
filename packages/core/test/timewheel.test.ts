import { afterEach, describe, expect, it, vi } from 'vitest';
import { TimeWheel } from '../src/ui/TimeWheel';

let wheel: TimeWheel;
let changes: number;

function make(hour12 = false, step = 1) {
  changes = 0;
  wheel = new TimeWheel({ hour12, periods: ['AM', 'PM'], step, onChange: () => changes++ });
  document.body.appendChild(wheel.el);
}

afterEach(() => {
  wheel?.el.remove();
  vi.useRealTimers();
});

const lists = () => [...wheel.el.querySelectorAll<HTMLElement>('.gn-time-list')];
const shown = () => lists().map((l) => l.querySelector('.gn-time-picked')?.textContent ?? '');
const key = (k: string, target: HTMLElement = document.activeElement as HTMLElement) =>
  target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));

describe('TimeWheel', () => {
  it('builds listbox columns with arrows, and reads back the picked time', () => {
    make();
    expect(lists().map((l) => l.getAttribute('role'))).toEqual(['listbox', 'listbox', 'listbox']);
    expect(lists().map((l) => l.children.length)).toEqual([24, 60, 60]);
    expect(wheel.el.querySelectorAll('.gn-time-up, .gn-time-down').length).toBe(6);
    expect(wheel.value).toBeNull();
    wheel.value = 13 * 3600 + 5 * 60 + 9;
    expect(shown()).toEqual(['13', '05', '09']);
    expect(wheel.value).toBe(13 * 3600 + 5 * 60 + 9);
    expect(changes).toBe(0); // set from outside: no change told
    wheel.value = null;
    expect(shown()).toEqual(['', '', '']);
  });

  it('12 hours: hours 1–12 and an AM / PM column', () => {
    make(true);
    expect(lists()[0].children.length).toBe(12);
    wheel.value = 0;
    expect(shown()).toEqual(['12', '00', '00', 'AM']);
    wheel.value = 15 * 3600;
    expect(shown()).toEqual(['03', '00', '00', 'PM']);
    wheel.focus(3);
    key('a');
    expect(wheel.value).toBe(3 * 3600);
    expect(changes).toBe(1);
  });

  it('keys move within a column, wrapping, and between columns', () => {
    make();
    wheel.value = 0;
    wheel.focus(0);
    key('ArrowUp');
    expect(shown()[0]).toBe('23');
    key('PageUp');
    expect(shown()[0]).toBe('18');
    key('Home');
    expect(shown()[0]).toBe('00');
    key('End');
    expect(shown()[0]).toBe('23');
    key('ArrowRight');
    expect(document.activeElement).toBe(lists()[1]);
    key('ArrowLeft');
    expect(document.activeElement).toBe(lists()[0]);
  });

  it('the minutes step lands on its multiples', () => {
    make(false, 15);
    wheel.value = 9 * 3600 + 7 * 60;
    wheel.focus(1);
    key('ArrowDown');
    expect(shown()[1]).toBe('15');
    key('ArrowUp');
    key('ArrowUp');
    expect(shown()[1]).toBe('45');
  });

  it('focus on an empty column picks its first value', () => {
    make();
    wheel.focus(1);
    expect(shown()).toEqual(['', '00', '']);
    expect(wheel.value).toBeUndefined();
  });

  it('digits typed apart start over; one no second digit can follow moves on', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    make();
    wheel.focus(0);
    key('1');
    vi.setSystemTime(Date.now() + 2000);
    key('2'); // too late to make 12
    expect(shown()[0]).toBe('02');
    expect(document.activeElement).toBe(lists()[0]);
    key('5'); // 25 is no hour: 5 alone, and on
    expect(shown()[0]).toBe('05');
    expect(document.activeElement).toBe(lists()[1]);
    key('7'); // 70 could not follow: on to the seconds
    expect(shown()[1]).toBe('07');
    expect(document.activeElement).toBe(lists()[2]);
  });
});
