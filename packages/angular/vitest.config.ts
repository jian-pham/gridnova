import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'jsdom',
    include: ['test/**/*.test.ts'],
    // JIT: components in the tests are compiled at run time
    setupFiles: ['test/setup.ts'],
  },
});
