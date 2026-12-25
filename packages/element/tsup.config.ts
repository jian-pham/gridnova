import { defineConfig } from 'tsup';

export default defineConfig([
  {
    entry: ['src/index.ts', 'src/define.ts'],
    format: ['esm', 'cjs'],
    dts: true,
    sourcemap: true,
    // define.js reuses the class from index.js instead of bundling a second copy
    splitting: true,
    target: 'es2020',
    external: ['gridnova', 'gridnova-charts'],
  },
  {
    // ES modules only, as gridnova-charts
    entry: ['src/chart.ts', 'src/define-chart.ts'],
    format: ['esm'],
    dts: true,
    sourcemap: true,
    splitting: true,
    target: 'es2020',
    external: ['gridnova', 'gridnova-charts'],
  },
  {
    // <script> build for CDN use: gridnova with its charts, the elements and the CSS in one file, window.GridNova
    entry: { 'gridnova-element.global': 'src/cdn.ts' },
    format: ['iife'],
    globalName: 'GridNova',
    noExternal: ['gridnova', 'gridnova-charts'],
    loader: { '.css': 'text' },
    minify: true,
    sourcemap: true,
    target: 'es2020',
    outExtension: () => ({ js: '.js' }),
  },
]);
