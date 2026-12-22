import { afterEach, describe, expect, it, vi } from 'vitest';
import { Calendar, firstDayOfWeek, type CalendarOptions } from '../src/ui/Calendar';

let cal: Calendar | undefined;
let anchor: HTMLElement;

function make(extra: Partial<CalendarOptions> = {}, at = new Date(2024, 0, 15)) {
  anchor = document.createElement('input');
  document.body.appendChild(anchor);
  cal = new Calendar({ container: document.body, locale: 'en-US', ...extra });
  if (extra.mode === 'range') cal.setRange(at, null);
  else cal.setValue(at);
  cal.show(anchor);
  return cal;
}

afterEach(() => {
  cal?.destroy();
  cal = undefined;
  anchor?.remove();
});

const key = (k: string, init: KeyboardEventInit = {}) => {
  const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init });
  return cal!.handleKey(e);
};
const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const days = () => [...cal!.el.querySelectorAll<HTMLElement>('.gn-cal-day')];
const day = (date: string) => cal!.el.querySelector<HTMLElement>(`[data-date="${date}"]`)!;

const picked = (list: Element) => list.querySelector('.gn-time-picked')?.textContent;

describe('Calendar', () => {
  it('starts the week on the locale’s first day: Sunday in en-US, Monday in vi-VN', () => {
    expect(firstDayOfWeek('en-US')).toBe(0);
    expect(firstDayOfWeek('vi-VN')).toBe(1);
    make();
    expect(days()[0].dataset.date).toBe('2023-12-31');
    expect(cal!.el.querySelector('.gn-cal-weekday')!.getAttribute('aria-label')).toBe('Sunday');
    expect(cal!.el.querySelector('.gn-cal-title')!.textContent).toBe('January 2024');
    cal!.destroy();
    make({ locale: 'vi-VN' });
    expect(days()[0].dataset.date).toBe('2024-01-01');
    expect(days()).toHaveLength(42);
  });

  it('is a themed popup on its container with grid roles, the picked day and today marked', () => {
    make();
    expect(cal!.el.parentElement).toBe(document.body);
    expect(cal!.el.getAttribute('role')).toBe('dialog');
    expect(cal!.el.querySelector('[role="grid"]')).not.toBeNull();
    expect(anchor.getAttribute('aria-expanded')).toBe('true');
    expect(anchor.getAttribute('aria-activedescendant')).toBe(day('2024-01-15').id);
    expect(day('2024-01-15').getAttribute('aria-selected')).toBe('true');
    cal!.setActive(new Date());
    expect(cal!.el.querySelector('[aria-current="date"]')!.getAttribute('data-date')).toBe(
      iso(new Date()),
    );
    cal!.hide();
    expect(cal!.el.isConnected).toBe(false);
    expect(anchor.getAttribute('aria-expanded')).toBe('false');
  });

  it('moves with the keys: arrows, PageUp / PageDown, Shift for a year, Home / End', () => {
    const onActiveChange = vi.fn();
    make({ onActiveChange });
    key('ArrowRight');
    expect(iso(cal!.active)).toBe('2024-01-16');
    key('ArrowDown');
    expect(iso(cal!.active)).toBe('2024-01-23');
    key('ArrowLeft');
    key('ArrowUp');
    expect(iso(cal!.active)).toBe('2024-01-15');
    key('PageDown');
    expect(iso(cal!.active)).toBe('2024-02-15');
    key('PageUp', { shiftKey: true });
    expect(iso(cal!.active)).toBe('2023-02-15');
    // 15 Feb 2023 is a Wednesday; the week runs Sunday to Saturday in en-US
    key('Home');
    expect(iso(cal!.active)).toBe('2023-02-12');
    key('End');
    expect(iso(cal!.active)).toBe('2023-02-18');
    expect(onActiveChange).toHaveBeenLastCalledWith(cal!.active);
    expect(cal!.el.querySelector('.gn-cal-active')!.getAttribute('data-date')).toBe('2023-02-18');
  });

  it('mirrors Left / Right in RTL', () => {
    make({ rtl: true });
    expect(cal!.el.dir).toBe('rtl');
    key('ArrowRight');
    expect(iso(cal!.active)).toBe('2024-01-14');
    key('ArrowLeft');
    key('ArrowLeft');
    expect(iso(cal!.active)).toBe('2024-01-16');
  });

  it('picks with Enter or a click; Today and Clear', () => {
    const onSelect = vi.fn();
    make({ onSelect });
    key('ArrowRight');
    key('Enter');
    expect(iso(onSelect.mock.calls[0][0])).toBe('2024-01-16');
    day('2024-01-20').click();
    expect(iso(onSelect.mock.calls[1][0])).toBe('2024-01-20');
    cal!.el.querySelector<HTMLElement>('.gn-cal-today')!.click();
    expect(iso(onSelect.mock.calls[2][0])).toBe(iso(new Date()));
    cal!.el.querySelector<HTMLElement>('.gn-cal-clear')!.click();
    expect(onSelect).toHaveBeenLastCalledWith(null);
  });

  it('cannot pick days outside min / max, and the keyboard stays within them', () => {
    const onSelect = vi.fn();
    make({ onSelect, min: new Date(2024, 0, 10), max: new Date(2024, 0, 20) });
    expect(day('2024-01-09').getAttribute('aria-disabled')).toBe('true');
    expect(day('2024-01-21').classList.contains('gn-cal-disabled')).toBe(true);
    expect(day('2024-01-10').getAttribute('aria-disabled')).toBeNull();
    day('2024-01-25').click();
    expect(onSelect).not.toHaveBeenCalled();
    key('PageDown');
    expect(iso(cal!.active)).toBe('2024-01-20');
    key('ArrowUp');
    key('ArrowUp');
    expect(iso(cal!.active)).toBe('2024-01-10');
  });

  it('range: the second pick ends it whichever side it is, with a preview between', () => {
    const onRangeSelect = vi.fn();
    make({ mode: 'range', onRangeSelect });
    cal!.setRange(null, null);
    day('2024-01-20').click();
    expect(onRangeSelect).toHaveBeenLastCalledWith(new Date(2024, 0, 20), null, false);
    day('2024-01-12').dispatchEvent(new MouseEvent('mouseenter'));
    expect(day('2024-01-15').classList.contains('gn-cal-in-range')).toBe(true);
    expect(day('2024-01-15').classList.contains('gn-cal-preview')).toBe(true);
    expect(day('2024-01-21').classList.contains('gn-cal-in-range')).toBe(false);
    day('2024-01-12').click();
    expect(onRangeSelect).toHaveBeenLastCalledWith(
      new Date(2024, 0, 12),
      new Date(2024, 0, 20),
      true,
    );
    expect(day('2024-01-12').classList.contains('gn-cal-range-start')).toBe(true);
    expect(day('2024-01-20').classList.contains('gn-cal-range-end')).toBe(true);
    expect(cal!.el.querySelectorAll('[aria-selected="true"]')).toHaveLength(2);
  });

  it('the title switches to the months of the year; Escape goes back, then closes', () => {
    const onClose = vi.fn();
    make({ onClose });
    cal!.el.querySelector<HTMLElement>('.gn-cal-title')!.click();
    expect(cal!.choosingMonth).toBe(true);
    expect(cal!.el.querySelectorAll('.gn-cal-month')).toHaveLength(12);
    key('ArrowDown'); // three months on
    expect(cal!.active.getMonth()).toBe(3);
    key('PageDown');
    expect(cal!.active.getFullYear()).toBe(2025);
    cal!.el.querySelector<HTMLElement>('[data-month="5"]')!.click();
    expect(cal!.choosingMonth).toBe(false);
    expect(iso(cal!.active)).toBe('2025-06-15');
    cal!.el.querySelector<HTMLElement>('.gn-cal-title')!.click();
    expect(key('Escape')).toBe(true);
    expect(cal!.choosingMonth).toBe(false);
    expect(cal!.open).toBe(true);
    expect(key('Escape')).toBe(true);
    expect(cal!.open).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(1);
    // closed: Escape is not the calendar's
    expect(key('Escape')).toBe(false);
  });

  it('the title goes up to the years of a decade, then the decades of a century', () => {
    make();
    const title = () => cal!.el.querySelector<HTMLElement>('.gn-cal-title')!;
    const prev = cal!.el.querySelector<HTMLElement>('.gn-cal-prev')!;
    title().click(); // months
    title().click(); // years
    expect(title().textContent).toBe('2020 – 2029');
    const years = [...cal!.el.querySelectorAll<HTMLElement>('.gn-cal-year')];
    expect(years.map((y) => y.textContent)).toEqual([
      '2019',
      '2020',
      '2021',
      '2022',
      '2023',
      '2024',
      '2025',
      '2026',
      '2027',
      '2028',
      '2029',
      '2030',
    ]);
    expect(years[0].classList.contains('gn-cal-outside')).toBe(true);
    expect(years[5].classList.contains('gn-cal-selected')).toBe(true);
    expect(prev.getAttribute('aria-label')).toBe('Previous decade');
    prev.click();
    expect(title().textContent).toBe('2010 – 2019');
    title().click(); // decades
    expect(title().textContent).toBe('2000 – 2099');
    expect(title().classList.contains('gn-cal-title-top')).toBe(true);
    const decades = [...cal!.el.querySelectorAll<HTMLElement>('.gn-cal-decade')];
    expect(decades).toHaveLength(12);
    expect(decades[0].textContent).toBe('1990 – 1999');
    expect(decades[2].classList.contains('gn-cal-active')).toBe(true); // 2010s, paged to
    expect(decades[3].classList.contains('gn-cal-selected')).toBe(true); // 2024 is in the 2020s
    title().click(); // the top: nothing above
    expect(title().textContent).toBe('2000 – 2099');
    prev.click();
    expect(title().textContent).toBe('1900 – 1999');
    cal!.el.querySelector<HTMLElement>('[data-decade="1980"]')!.click();
    expect(title().textContent).toBe('1980 – 1989');
    cal!.el.querySelector<HTMLElement>('[data-year="1987"]')!.click();
    expect(title().textContent).toBe('1987');
    cal!.el.querySelector<HTMLElement>('[data-month="2"]')!.click();
    expect(iso(cal!.active)).toBe('1987-03-15');
  });

  it('keys in the years and decades: arrows, PageUp / PageDown, Enter down, Escape up', () => {
    make();
    const title = () => cal!.el.querySelector<HTMLElement>('.gn-cal-title')!;
    title().click();
    title().click();
    key('ArrowRight');
    expect(cal!.active.getFullYear()).toBe(2025);
    key('ArrowDown'); // a row: three years
    expect(cal!.active.getFullYear()).toBe(2028);
    key('PageUp'); // a decade
    expect(cal!.active.getFullYear()).toBe(2018);
    title().click();
    key('ArrowLeft'); // a decade back
    expect(title().textContent).toBe('2000 – 2099');
    expect(cal!.active.getFullYear()).toBe(2008);
    key('PageDown'); // a century
    expect(title().textContent).toBe('2100 – 2199');
    key('Escape'); // decades → years
    expect(title().textContent).toBe('2100 – 2109');
    key('Enter'); // years → months
    expect(title().textContent).toBe('2108');
    key('Escape'); // months → days
    expect(cal!.choosingMonth).toBe(false);
    expect(title().textContent).toBe('January 2108');
    expect(cal!.open).toBe(true);
  });

  it('greys out years and decades wholly outside min / max', () => {
    make({ min: new Date(2021, 5, 1), max: new Date(2026, 1, 1) });
    const title = () => cal!.el.querySelector<HTMLElement>('.gn-cal-title')!;
    title().click();
    expect(cal!.el.querySelector('[data-month="0"]')!.classList.contains('gn-cal-disabled')).toBe(
      false,
    );
    title().click();
    const off = [...cal!.el.querySelectorAll('.gn-cal-year.gn-cal-disabled')].map(
      (y) => y.textContent,
    );
    expect(off).toEqual(['2019', '2020', '2027', '2028', '2029', '2030']);
    title().click();
    const on = [...cal!.el.querySelectorAll('.gn-cal-decade:not(.gn-cal-disabled)')].map(
      (y) => y.textContent,
    );
    expect(on).toEqual(['2020 – 2029']);
  });

  it('a month with min and max inside it can be picked', () => {
    make({ min: new Date(2024, 0, 10), max: new Date(2024, 0, 20) });
    cal!.el.querySelector<HTMLElement>('.gn-cal-title')!.click();
    expect(cal!.el.querySelector('[data-month="0"]')!.classList.contains('gn-cal-disabled')).toBe(
      false,
    );
  });

  it('prev / next buttons page the months', () => {
    make();
    cal!.el.querySelector<HTMLElement>('.gn-cal-next')!.click();
    expect(cal!.el.querySelector('.gn-cal-title')!.textContent).toBe('February 2024');
    cal!.el.querySelector<HTMLElement>('.gn-cal-prev')!.click();
    cal!.el.querySelector<HTMLElement>('.gn-cal-prev')!.click();
    expect(cal!.el.querySelector('.gn-cal-title')!.textContent).toBe('December 2023');
  });

  it('a press on the calendar keeps the focus where it is; one outside closes it', () => {
    make();
    anchor.focus();
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    day('2024-01-03').dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true);
    expect(cal!.open).toBe(true);
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(cal!.open).toBe(false);
  });

  it('time row: 24 hours or AM / PM, keys step a column, a click picks a value', () => {
    const onTimeChange = vi.fn();
    make({ time: true, hour12: false, onTimeChange }, new Date(2024, 0, 15, 14, 5));
    const hours = cal!.el.querySelector<HTMLElement>('.gn-cal-hours')!;
    const minutes = cal!.el.querySelector<HTMLElement>('.gn-cal-minutes')!;
    expect(hours.getAttribute('role')).toBe('listbox');
    expect([picked(hours), picked(minutes)]).toEqual(['14', '05']);
    expect(cal!.el.querySelector('.gn-cal-period')).toBeNull();
    hours.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(onTimeChange).toHaveBeenLastCalledWith(15, 5);
    minutes.querySelector<HTMLElement>('[data-value="42"]')!.click();
    expect(onTimeChange).toHaveBeenLastCalledWith(15, 42);
    expect(cal!.withTime(new Date(2024, 0, 1))).toEqual(new Date(2024, 0, 1, 15, 42));
    cal!.destroy();

    make({ time: true }, new Date(2024, 0, 15, 14, 5));
    expect(picked(cal!.el.querySelector('.gn-cal-hours')!)).toBe('02');
    const period = cal!.el.querySelector<HTMLElement>('.gn-cal-period')!;
    expect(picked(period)).toBe('PM');
    period.querySelector<HTMLElement>('[data-value="0"]')!.click();
    expect(picked(period)).toBe('AM');
    expect(cal!.time).toEqual({ hours: 2, minutes: 5 });
  });

  it("time row: the time editor's columns, digits move on, a/p set the period", () => {
    const onTimeChange = vi.fn();
    make({ time: true, hour12: true, onTimeChange }, new Date(2024, 0, 15, 9, 0));
    const hours = cal!.el.querySelector<HTMLElement>('.gn-cal-hours')!;
    const minutes = cal!.el.querySelector<HTMLElement>('.gn-cal-minutes')!;
    expect(hours.classList.contains('gn-time-list')).toBe(true);
    expect(cal!.el.querySelector('.gn-time-seconds')).toBeNull();
    // an arrow over and under each column (and AM / PM)
    expect(cal!.el.querySelectorAll('.gn-time-up').length).toBe(3);
    cal!.el.querySelector<HTMLButtonElement>('.gn-time-down')!.click();
    expect(onTimeChange).toHaveBeenLastCalledWith(10, 0);
    cal!.el.querySelectorAll<HTMLButtonElement>('.gn-time-down')[2].click();
    expect(onTimeChange).toHaveBeenLastCalledWith(22, 0);
    hours.focus();
    const press = (k: string) =>
      (document.activeElement as HTMLElement).dispatchEvent(
        new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }),
      );
    press('1');
    press('1');
    expect(document.activeElement).toBe(minutes);
    press('4');
    press('5');
    press('p');
    expect(onTimeChange).toHaveBeenLastCalledWith(23, 45);
    expect(cal!.time).toEqual({ hours: 23, minutes: 45 });
    expect(picked(hours)).toBe('11');
  });

  it('a press in a time column may take the focus; elsewhere it stays put', () => {
    make({ time: true, hour12: false }, new Date(2024, 0, 15, 9, 0));
    const press = (el: Element) => {
      const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
      el.dispatchEvent(down);
      return down.defaultPrevented;
    };
    expect(press(cal!.el.querySelector('.gn-cal-minutes .gn-time-item')!)).toBe(false);
    expect(press(cal!.el.querySelector('.gn-time-up')!)).toBe(true);
    expect(press(day('2024-01-03'))).toBe(true);
  });

  it('keys pressed in the calendar itself do not reach what holds it', () => {
    const outer = vi.fn();
    document.body.addEventListener('keydown', outer);
    make();
    cal!.focus();
    cal!.el
      .querySelector('.gn-cal-body')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(iso(cal!.active)).toBe('2024-01-16');
    expect(outer).not.toHaveBeenCalled();
    document.body.removeEventListener('keydown', outer);
  });
});
