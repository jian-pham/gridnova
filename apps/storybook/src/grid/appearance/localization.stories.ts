import type { Meta, StoryObj } from '@storybook/html-vite';
import { DEFAULT_LOCALE_TEXT, type LocaleText } from 'gridnova';
import { controlsFor, gridArgs } from '../../docs/controls';
import { makeOrders, mount, orderColumns, params, select, type Row } from '../../support';

// The guide is localization.mdx; these are the demos it shows.
const meta: Meta = { title: 'Data Grid/Appearance/Localization' };
export default meta;

// Some texts of an app in German: those it leaves out stay English.
const german: Partial<LocaleText> = {
  noRows: 'Keine Zeilen',
  total: 'Summe',
  filterPlaceholder: 'Filtern…',
  filterAll: 'Alle',
  toolbarSearch: 'Suchen…',
  pagerPage: 'Seite',
};

// the options on this page, as controls described from the core's comments
const tryControls = controlsFor('GridOptions', ['locale', 'rtl'], {
  args: { locale: 'de-DE' },
});

export const TryIt: StoryObj = {
  name: 'Try it',
  ...tryControls,
  parameters: params(
    'Type a locale in Controls (en-US, de-DE, vi-VN, ja-JP, ar-EG…): Qty, Price and Date are written its way. The texts stay English; rtl lays the grid out right to left.',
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
    'A few texts in German, with the locale de-DE for numbers and dates. The texts that are left out, such as those of the header menu, stay English.',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>({
        columns: orderColumns,
        rowData: makeOrders(100),
        getRowId: (r) => r.id,
        localeText: german,
        locale: 'de-DE',
        filterRow: true,
        statusBar: true,
      });
    }),
};

export const AtRunTime: StoryObj = {
  name: 'Switching at run time',
  parameters: params(
    'Pick a language: setOptions({ localeText, locale }) changes the texts and the number and date formats of a running grid.',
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
      select(bar, 'Language', ['English', 'Deutsch'], (name) => {
        const isGerman = name === 'Deutsch';
        const locale = isGerman ? 'de-DE' : 'en-US';
        grid.setOptions({ localeText: isGerman ? german : DEFAULT_LOCALE_TEXT, locale });
        s.log(`${name}: locale ${locale}`);
      });
    }),
};

export const Override: StoryObj = {
  name: 'Changing a few texts',
  parameters: params(
    'localeText over the English texts: here the empty grid says "No orders yet".',
  ),
  render: (_args, ctx) =>
    mount(ctx, (s) => {
      s.grid<Row>(
        {
          columns: orderColumns,
          rowData: [],
          getRowId: (r) => r.id,
          localeText: { noRows: 'No orders yet' },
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
