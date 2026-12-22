import { fileURLToPath } from 'node:url';
import { defineMain } from '@storybook/html-vite/node';

const core = (path: string) =>
  fileURLToPath(new URL(`../../../packages/core/${path}`, import.meta.url));

export default defineMain({
  framework: { name: '@storybook/html-vite', options: {} },
  // the guides (MDX, one beside each feature's stories) and the stories they show
  stories: ['../src/**/*.mdx', '../src/**/*.stories.ts'],
  addons: ['@storybook/addon-docs'],
  core: { disableTelemetry: true },
  // the core sources, as in the playground, so stories show edits without a build
  viteFinal: (config) => {
    config.resolve ??= {};
    const alias = {
      'gridnova/style.css': core('src/styles/gridnova.css'),
      'gridnova/locales': core('src/locales'),
      'gridnova/themes': core('src/styles/themes'),
      'gridnova/adapters': core('src/adapters/index.ts'),
      gridnova: core('src/index.ts'),
    };
    const existing = config.resolve.alias;
    config.resolve.alias = Array.isArray(existing)
      ? [
          ...existing,
          ...Object.entries(alias).map(([find, replacement]) => ({ find, replacement })),
        ]
      : { ...(existing as Record<string, string> | undefined), ...alias };
    // Storybook's own preview bundle is over the default 500 kB warning
    config.build = { ...config.build, chunkSizeWarningLimit: 2000 };
    return config;
  },
});
