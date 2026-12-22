import type { Meta, StoryObj } from '@storybook/html-vite';
import { DEFAULT_LOCALE_TEXT } from 'gridnova';
import { ja, locale as jaLocale } from 'gridnova/locales/ja';
import { vi, locale as viLocale } from 'gridnova/locales/vi';
import { controlsFor, gridArgs } from '../../docs/controls';
import { LOCALES, makeOrders, mount, orderColumns, params, select, type Row } from '../../support';

// The guide is localization.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Appearance/Localization' };
export default meta;

// the options on this page, as controls described from the core's comments
const tryControls = controlsFor('GridOptions', ['locale', 'rtl'], {
  args: { locale: 'de-DE' },
});

export const TryIt: StoryObj = {
  name: 'Try it',
  ...tryControls,
  parameters: params(
    'Type a locale in Controls (en-US, de-DE, vi-VN, ja-JP, ar-EG…): Qty, Price and Date are written its way. The texts stay those of the Language picker; rtl lays the grid out right to left.',
    [{ locale: 'vi-VN', rtl: true }],
  ),
  render: (args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        ...gridArgs(args),
        columns: orderColumns,
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
      });
    }),
};

export const Basic: StoryObj = {
  parameters: params(
    'The Vietnamese translation from gridnova/locales/vi, with its locale vi-VN for numbers and dates. Open a header menu or a filter to see the texts.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
        localeText: vi,
        locale: viLocale,
        filterRow: true,
        statusBar: true,
      });
    }),
};

export const AtRunTime: StoryObj = {
  name: 'Switching at run time',
  parameters: params(
    'Pick a language: setOptions({ localeText, locale }) changes the texts and the number and date formats of a running grid. The Language picker in the Storybook toolbar does the same for every story.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const bar = s.toolbar();
      const grid = s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
        statusBar: true,
        pagination: true,
        pageSize: 20,
      });
      select(bar, 'Language', Object.keys(LOCALES), (code) => {
        const lang = LOCALES[code]!;
        grid.setOptions({ localeText: lang.text ?? DEFAULT_LOCALE_TEXT, locale: lang.locale });
        s.log(`${lang.name}: locale ${lang.locale}`);
      });
    }),
};

export const Override: StoryObj = {
  name: 'Changing a few texts',
  parameters: params(
    'A translation is a full LocaleText: spread it and change the texts you want. Here the empty grid says "まだ注文はありません" instead of the Japanese default.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>(
        {
          columns: orderColumns,
          rowData: [],
          getRowId: (r) => r.id,
          localeText: { ...ja, noRows: 'まだ注文はありません' },
          locale: jaLocale,
        },
        { height: 240 },
      );
    }),
};

export const NumberLocale: StoryObj = {
  name: 'Numbers and dates',
  parameters: params(
    'locale alone changes how numbers and dates are written, not the texts: de-DE on the left, en-IN on the right.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      const cols = s.columns();
      for (const locale of ['de-DE', 'en-IN'])
        s.grid<Row>(
          {
            columns: orderColumns.filter(
              (c) => 'field' in c && ['code', 'qty', 'price', 'date'].includes(String(c.field)),
            ),
            rowData: makeOrders(30).map((r) => ({ ...r, price: r.price * 1000 })),
            getRowId: (r) => r.id,
            locale,
            ariaLabel: locale,
          },
          { parent: cols, height: 280 },
        );
    }),
};
