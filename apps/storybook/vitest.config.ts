import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import { gridnovaApi } from './api/vite-plugin.ts';

const core = (path: string) =>
  fileURLToPath(new URL(`../../packages/core/${path}`, import.meta.url));

export default defineConfig({
  plugins: [gridnovaApi()],
  resolve: {
    alias: {
      'gridnova/style.css': core('src/styles/gridnova.css'),
      'gridnova/locales': core('src/locales'),
      'gridnova/adapters': core('src/adapters/index.ts'),
      gridnova: core('src/index.ts'),
    },
  },
  test: {
    environment: 'jsdom',
    include: ['test/**/*.test.ts'],
  },
});
