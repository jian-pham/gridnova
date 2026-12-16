import type { Meta, StoryObj } from '@storybook/html-vite';
import type { ColumnDef, LocaleText } from 'gridnova';
import * as de from 'gridnova/locales/de';
import * as es from 'gridnova/locales/es';
import * as fr from 'gridnova/locales/fr';
import * as ja from 'gridnova/locales/ja';
import * as ko from 'gridnova/locales/ko';
import * as vi from 'gridnova/locales/vi';
import * as zh from 'gridnova/locales/zh';
import { describe, makeOrders, money, mount, PRODUCTS, REGIONS, type Row } from '../support';

const LOCALES: Record<string, { text?: LocaleText; locale: string }> = {
  en: { locale: 'en-US' },
  vi: { text: vi.vi, locale: vi.locale },
  ja: { text: ja.ja, locale: ja.locale },
  zh: { text: zh.zh, locale: zh.locale },
  ko: { text: ko.ko, locale: ko.locale },
  fr: { text: fr.fr, locale: fr.locale },
  de: { text: de.de, locale: de.locale },
  es: { text: es.es, locale: es.locale },
};

const columns: ColumnDef<Row>[] = [
  { field: 'code', header: 'Order', width: 120 },
  { field: 'customer', header: 'Customer', width: 160, editable: true },
  { field: 'region', header: 'Region', width: 100, type: 'select', options: REGIONS },
  { field: 'product', header: 'Product', width: 120, type: 'select', options: PRODUCTS },
  { field: 'qty', header: 'Qty', width: 80, type: 'number', editable: true },
  { field: 'price', header: 'Price', width: 120, type: 'number', numberFormat: money },
  { field: 'date', header: 'Date', width: 120, type: 'date' },
];

interface TranslationArgs {
  language: string;
}

const meta: Meta<TranslationArgs> = { title: 'Translations' };
export default meta;

export const BuiltIn: StoryObj<TranslationArgs> = {
  name: 'Built-in translations',
  args: { language: 'vi' },
  argTypes: {
    language: { control: 'select', options: Object.keys(LOCALES) },
  },
  parameters: describe(
    "Each translation is its own entry point: import { vi, locale } from 'gridnova/locales/vi', then pass localeText: vi and locale. Pick a language: the toolbar, menus, filters, pager and status bar change, and so do number and date formats.",
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      const pick = LOCALES[args.language] ?? LOCALES.en;
      s.grid({
        columns,
        rowData: makeOrders(500),
        getRowId: (r) => r.id,
        localeText: pick.text,
        locale: pick.locale,
        toolbar: true,
        pagination: true,
        statusBar: true,
        filterRow: true,
      });
    }),
};
