import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const core = (path: string) =>
  fileURLToPath(new URL(`../../packages/core/${path}`, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      'gridnova/style.css': core('src/styles/gridnova.css'),
      gridnova: core('src/index.ts'),
    },
  },
  test: {
    environment: 'jsdom',
    include: ['test/**/*.test.ts'],
  },
});
