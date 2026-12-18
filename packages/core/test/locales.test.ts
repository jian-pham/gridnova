import { describe, expect, it } from 'vitest';
import { DEFAULT_LOCALE_TEXT } from '../src/core/locale';
import * as vi from '../src/locales/vi';
import * as ja from '../src/locales/ja';
import * as zh from '../src/locales/zh';
import * as ko from '../src/locales/ko';
import * as fr from '../src/locales/fr';
import * as de from '../src/locales/de';
import * as es from '../src/locales/es';
import * as ptBR from '../src/locales/pt-BR';
import * as itLocale from '../src/locales/it';
import * as nl from '../src/locales/nl';
import * as pl from '../src/locales/pl';
import * as ru from '../src/locales/ru';
import * as tr from '../src/locales/tr';
import * as id from '../src/locales/id';
import * as th from '../src/locales/th';
import { createGrid } from '../src';

const LOCALES: Record<string, { texts: Record<string, string>; locale: string }> = {
  vi: { texts: vi.vi, locale: vi.locale },
  ja: { texts: ja.ja, locale: ja.locale },
  zh: { texts: zh.zh, locale: zh.locale },
  ko: { texts: ko.ko, locale: ko.locale },
  fr: { texts: fr.fr, locale: fr.locale },
  de: { texts: de.de, locale: de.locale },
  es: { texts: es.es, locale: es.locale },
  'pt-BR': { texts: ptBR.ptBR, locale: ptBR.locale },
  it: { texts: itLocale.it, locale: itLocale.locale },
  nl: { texts: nl.nl, locale: nl.locale },
  pl: { texts: pl.pl, locale: pl.locale },
  ru: { texts: ru.ru, locale: ru.locale },
  tr: { texts: tr.tr, locale: tr.locale },
  id: { texts: id.id, locale: id.locale },
  th: { texts: th.th, locale: th.locale },
};

const english = DEFAULT_LOCALE_TEXT as Record<string, string>;
const placeholders = (s: string): string[] => [...new Set(s.match(/\{\w+\}/g) ?? [])].sort();

describe.each(Object.entries(LOCALES))('locale %s', (code, { texts, locale }) => {
  it('has exactly the English key set', () => {
    // A key added to English without a translation fails here, by name.
    expect(Object.keys(texts).sort()).toEqual(Object.keys(english).sort());
  });

  it('has a non-empty text for every key', () => {
    const empty = Object.keys(texts).filter((k) => !texts[k]?.trim());
    expect(empty).toEqual([]);
  });

  it('keeps every {placeholder} of the English text', () => {
    const wrong = Object.keys(english).filter(
      (k) => k in texts && placeholders(texts[k]).join() !== placeholders(english[k]).join(),
    );
    expect(wrong).toEqual([]);
  });

  it('names a BCP 47 locale for numbers and dates', () => {
    // A code with a region (pt-BR) is the locale itself.
    expect(locale === code || locale.startsWith(code + '-')).toBe(true);
    expect(() => new Intl.NumberFormat(locale)).not.toThrow();
  });
});

describe('using a locale', () => {
  it('shows translated text in the grid', () => {
    const el = document.createElement('div');
    document.body.appendChild(el);
    const grid = createGrid(el, {
      columns: [{ field: 'a' }],
      rowData: [],
      localeText: vi.vi,
      locale: vi.locale,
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
    grid.setOptions({ localeText: de.de, locale: de.locale });
    expect(search().placeholder).toBe('Suchen…');
    expect(pager()).toBe('Seite');
    grid.destroy();
    el.remove();
  });
});
