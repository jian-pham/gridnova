import { defineConfig } from 'tsup';

const shared = {
  dts: true,
  sourcemap: true,
  external: ['vue', 'gridnova', 'gridnova-charts'],
};

export default defineConfig([
  { ...shared, entry: ['src/index.ts'], format: ['esm', 'cjs'] },
  // ES modules only, as gridnova-charts
  { ...shared, entry: ['src/chart.ts'], format: ['esm'] },
]);
