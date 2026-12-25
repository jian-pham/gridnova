import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const core = (path: string) => fileURLToPath(new URL(`../core/src/${path}`, import.meta.url));

export default defineConfig({
  // the core's sources, so a change there is tested without a build
  resolve: {
    alias: {
      'gridnova/internal': core('internal.ts'),
      'gridnova/lite': core('lite.ts'),
      gridnova: core('index.ts'),
    },
  },
  test: { environment: 'jsdom', include: ['test/**/*.test.ts'], setupFiles: ['test/setup.ts'] },
});
