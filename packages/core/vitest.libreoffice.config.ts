import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

/**
 * `pnpm check:libreoffice`: opens the exported .xlsx files in LibreOffice (`SOFFICE`, else
 * `soffice` on the PATH; skipped without it). Not part of `pnpm test`.
 */
export default defineConfig({
  // the native charts are drawn by gridnova-charts, from its source
  resolve: {
    alias: {
      'gridnova/internal': fileURLToPath(new URL('./src/internal.ts', import.meta.url)),
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    include: ['test/libreoffice/**/*.check.ts'],
    setupFiles: ['test/setup.ts'],
    testTimeout: 120_000,
    hookTimeout: 900_000,
  },
});
