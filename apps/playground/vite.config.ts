import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

// use the core sources directly so edits show up without a rebuild
export default defineConfig({
  resolve: {
    alias: {
      'gridnova/style.css': fileURLToPath(
        new URL('../../packages/core/src/styles/gridnova.css', import.meta.url),
      ),
      'gridnova/internal': fileURLToPath(
        new URL('../../packages/core/src/internal.ts', import.meta.url),
      ),
      'gridnova-charts/style.css': fileURLToPath(
        new URL('../../packages/charts/src/charts.css', import.meta.url),
      ),
      'gridnova-charts': fileURLToPath(
        new URL('../../packages/charts/src/index.ts', import.meta.url),
      ),
      gridnova: fileURLToPath(new URL('../../packages/core/src/index.ts', import.meta.url)),
    },
  },
});
