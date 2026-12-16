import { defineConfig } from 'tsup';

export default defineConfig([
  {
    entry: ['src/index.ts', 'src/define.ts'],
    format: ['esm', 'cjs'],
    dts: true,
    sourcemap: true,
    clean: true,
    // define.js reuses the class from index.js instead of bundling a second copy
    splitting: true,
    target: 'es2020',
    external: ['gridnova'],
  },
  {
    // <script> build for CDN use: gridnova, the element and its CSS in one file, window.GridNova
    entry: { 'gridnova-element.global': 'src/cdn.ts' },
    format: ['iife'],
    globalName: 'GridNova',
    noExternal: ['gridnova'],
    loader: { '.css': 'text' },
    minify: true,
    sourcemap: true,
    target: 'es2020',
    outExtension: () => ({ js: '.js' }),
  },
]);
