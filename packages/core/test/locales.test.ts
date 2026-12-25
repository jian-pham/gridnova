import { describe, expect, it } from 'vitest';
import { DEFAULT_LOCALE_TEXT } from '../src/core/locale';
import { locale, vi } from './fixtures/vi';
import { createGrid } from '../src';

const english = DEFAULT_LOCALE_TEXT as Record<string, string>;
const texts = vi as Record<string, string>;
const placeholders = (s: string): string[] => [...new Set(s.match(/\{\w+\}/g) ?? [])].sort();

describe('the translation of the tests', () => {
  it('has exactly the English key set', () => {
    // A key added to English without a translation fails here, by name.
    expect(Object.keys(texts).sort()).toEqual(Object.keys(english).sort());
  });

  it('keeps every {placeholder} of the English text', () => {
    const wrong = Object.keys(english).filter(
      (k) => k in texts && placeholders(texts[k]).join() !== placeholders(english[k]).join(),
    );
    expect(wrong).toEqual([]);
  });
});

describe("using an app's own translation", () => {
  it('shows translated text in the grid', () => {
    const el = document.createElement('div');
    document.body.appendChild(el);
    const grid = createGrid(el, {
      columns: [{ field: 'a' }],
      rowData: [],
      localeText: vi,
      locale,
    });
    expect(el.textContent).toContain('Không có dòng nào');
    grid.destroy();
    el.remove();
  });

  it('changes language at run time with setOptions', () => {
    const el = document.createElement('div');
    document.body.appendChild(el);
    const grid = createGrid(el, {
      columns: [{ field: 'a' }],
      rowData: [{ a: 1 }, { a: 2 }],
      toolbar: true,
      pagination: true,
    });
    const search = () => el.querySelector<HTMLInputElement>('.gn-toolbar input')!;
    const pager = () => el.querySelector('[data-text="pagerPage"]')!.textContent;
    expect(search().placeholder).toBe(DEFAULT_LOCALE_TEXT.toolbarSearch);
    expect(pager()).toBe('Page');
    grid.setOptions({ localeText: vi, locale });
    expect(search().placeholder).toBe(vi.toolbarSearch);
    expect(pager()).toBe(vi.pagerPage);
    expect(vi.pagerPage).not.toBe('Page');
    grid.destroy();
    el.remove();
  });
});
