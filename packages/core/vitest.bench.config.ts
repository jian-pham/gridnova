import { defineConfig } from 'vitest/config';

/** `pnpm bench`: timings for the heavy paths on 100k rows. Not part of `pnpm test`. */
export default defineConfig({
  test: {
    environment: 'jsdom',
    include: ['bench/**/*.perf.ts'],
    setupFiles: ['test/setup.ts'],
    testTimeout: 600_000,
  },
});
