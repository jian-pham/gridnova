import { copyFileSync } from 'node:fs';
import { defineConfig } from 'tsup';

// ES modules only, as `gridnova/modules`: they work on the grid that `gridnova` makes.
export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm'],
  dts: true,
  sourcemap: true,
  clean: true,
  target: 'es2020',
  external: [/^gridnova(\/|$)/],
  onSuccess: async () => copyFileSync('src/charts.css', 'dist/style.css'),
});
