import type { Preview } from '@storybook/html-vite';
import 'gridnova/style.css';
import '../src/stories.css';
import { cleanupStory } from '../src/support';

const preview: Preview = {
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
    controls: { expanded: true, sort: 'requiredFirst' },
    docs: {
      story: { inline: true },
      // the story source, not the default dump of the rendered grid DOM, which is huge and
      // re-highlighted on every render (the code panel lagged)
      source: { type: 'code', language: 'ts' },
    },
    options: {
      storySort: {
        order: [
          'Basics',
          'Layout',
          'Editing & validation',
          'Data',
          'Filtering',
          'Grouping & pivot',
          'Spreadsheet',
          'Export & print',
          'Collaboration',
          'Theming',
          'Frameworks',
        ],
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
        ],
      },
    },
  },
  initialGlobals: { gridTheme: '' },
  // grids, timers and channels of a story are torn down when it unmounts
  beforeEach:
    ({ canvasElement }) =>
    () =>
      cleanupStory(canvasElement),
};

export default preview;
