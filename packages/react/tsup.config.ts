import { defineConfig } from 'tsup';

const shared = {
  dts: true,
  sourcemap: true,
  external: ['react', 'gridnova', 'gridnova-charts'],
};

export default defineConfig([
  { ...shared, entry: ['src/index.tsx'], format: ['esm', 'cjs'] },
  // ES modules only, as gridnova-charts
  { ...shared, entry: ['src/chart.tsx'], format: ['esm'] },
]);
