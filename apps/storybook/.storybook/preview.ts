import type { Preview } from '@storybook/html-vite';
import 'gridnova/style.css';
import 'gridnova/themes/ledger.css';
import 'gridnova/themes/paper.css';
import 'gridnova/themes/ticker.css';
import '../src/stories.css';
import { cleanupStory, gridSource, LOCALES } from '../src/support';

const preview: Preview = {
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
    controls: { expanded: true, sort: 'requiredFirst' },
    docs: {
      story: { inline: true },
      // the createGrid call with the options the grids got from the current controls, not the
      // rendered DOM (huge, the code panel lagged) nor the story file (it branches on every control)
      source: {
        type: 'dynamic',
        language: 'ts',
        transform: (code: string, ctx: { id: string }) => gridSource(ctx.id) ?? code,
      },
    },
    options: {
      storySort: {
        order: ['Grid', 'Editing', 'Data', 'Spreadsheet', 'More'],
      },
    },
  },
  globalTypes: {
    gridTheme: {
      description: 'Theme classes added to every grid',
      toolbar: {
        title: 'Grid theme',
        icon: 'paintbrush',
        dynamicTitle: true,
        items: [
          { value: '', title: 'Light' },
          { value: 'gn-theme-dark', title: 'Dark' },
          { value: 'gn-theme-striped', title: 'Striped' },
          { value: 'gn-theme-dark gn-theme-striped', title: 'Dark striped' },
          { value: 'gn-theme-borderless', title: 'Borderless' },
          // the presets (gridnova/themes/*.css), light and dark
          { value: 'gn-theme-ledger', title: 'Ledger' },
          { value: 'gn-theme-ledger gn-theme-dark', title: 'Ledger dark' },
          { value: 'gn-theme-paper', title: 'Paper' },
          { value: 'gn-theme-paper gn-theme-dark', title: 'Paper dark' },
          { value: 'gn-theme-ticker', title: 'Ticker' },
          { value: 'gn-theme-ticker gn-theme-dark', title: 'Ticker dark' },
        ],
      },
    },
    gridLocale: {
      description: 'Built-in translation (localeText and locale) of every grid',
      toolbar: {
        title: 'Language',
        icon: 'globe',
        dynamicTitle: true,
        items: Object.entries(LOCALES).map(([value, l]) => ({ value, title: l.name })),
      },
    },
    gridDir: {
      description: 'Text direction of every story (rtl: true on the grids)',
      toolbar: {
        title: 'Direction',
        icon: 'transfer',
        dynamicTitle: true,
        items: [
          { value: 'ltr', title: 'Left to right' },
          { value: 'rtl', title: 'Right to left' },
        ],
      },
    },
  },
  initialGlobals: { gridTheme: '', gridLocale: 'en', gridDir: 'ltr' },
  // grids, timers and channels of a story are torn down when it unmounts
  beforeEach:
    ({ canvasElement }) =>
    () =>
      cleanupStory(canvasElement),
};

export default preview;
