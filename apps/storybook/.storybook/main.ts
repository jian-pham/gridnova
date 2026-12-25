import { fileURLToPath } from 'node:url';
import { defineMain } from '@storybook/html-vite/node';
import remarkGfm from 'remark-gfm';
import { gridnovaApi } from '../api/vite-plugin.ts';

const core = (path: string) =>
  fileURLToPath(new URL(`../../../packages/core/${path}`, import.meta.url));
const charts = (path: string) =>
  fileURLToPath(new URL(`../../../packages/charts/${path}`, import.meta.url));
const planner = (path: string) =>
  fileURLToPath(new URL(`../../../packages/planner/${path}`, import.meta.url));

export default defineMain({
  framework: { name: '@storybook/html-vite', options: {} },
  // the guides (MDX, one beside each feature's stories) and the stories they show
  stories: ['../src/**/*.mdx', '../src/**/*.stories.ts'],
  addons: [
    {
      name: '@storybook/addon-docs',
      // GitHub-flavoured markdown: without it every table in the guides printed as raw pipes
      options: { mdxPluginOptions: { mdxCompileOptions: { remarkPlugins: [remarkGfm] } } },
    },
  ],
  core: { disableTelemetry: true },
  // the core sources, as in the playground, so stories show edits without a build
  viteFinal: (config) => {
    config.resolve ??= {};
    const alias = {
      'gridnova/style.css': core('src/styles/gridnova.css'),
      'gridnova/themes': core('src/styles/themes'),
      'gridnova/adapters': core('src/adapters/index.ts'),
      'gridnova/internal': core('src/internal.ts'),
      'gridnova-charts/style.css': charts('src/charts.css'),
      'gridnova-charts': charts('src/index.ts'),
      'gridnova-planner/style.css': planner('src/planner.css'),
      'gridnova-planner': planner('src/index.ts'),
      gridnova: core('src/index.ts'),
    };
    const existing = config.resolve.alias;
    config.resolve.alias = Array.isArray(existing)
      ? [
          ...existing,
          ...Object.entries(alias).map(([find, replacement]) => ({ find, replacement })),
        ]
      : { ...(existing as Record<string, string> | undefined), ...alias };
    // the API model the reference tables and controls are drawn from
    config.plugins = [...(config.plugins ?? []), gridnovaApi()];
    // Storybook's own preview bundle is over the default 500 kB warning
    config.build = { ...config.build, chunkSizeWarningLimit: 2000 };
    return config;
  },
});
