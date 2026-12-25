import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import { gridnovaApi } from './api/vite-plugin.ts';

const core = (path: string) =>
  fileURLToPath(new URL(`../../packages/core/${path}`, import.meta.url));
const charts = (path: string) =>
  fileURLToPath(new URL(`../../packages/charts/${path}`, import.meta.url));
const planner = (path: string) =>
  fileURLToPath(new URL(`../../packages/planner/${path}`, import.meta.url));

export default defineConfig({
  plugins: [gridnovaApi()],
  resolve: {
    alias: {
      'gridnova/style.css': core('src/styles/gridnova.css'),
      'gridnova/adapters': core('src/adapters/index.ts'),
      'gridnova/internal': core('src/internal.ts'),
      'gridnova-charts/style.css': charts('src/charts.css'),
      'gridnova-charts': charts('src/index.ts'),
      'gridnova-planner/style.css': planner('src/planner.css'),
      'gridnova-planner': planner('src/index.ts'),
      gridnova: core('src/index.ts'),
    },
  },
  test: {
    environment: 'jsdom',
    include: ['test/**/*.test.ts'],
  },
});
