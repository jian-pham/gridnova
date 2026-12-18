import { defineConfig } from 'tsup';

export default defineConfig([
  {
    // Each translation is its own entry point, so an app pays only for
    // the language it imports: gridnova/locales/<code>.
    entry: {
      index: 'src/index.ts',
      'locales/vi': 'src/locales/vi.ts',
      'locales/ja': 'src/locales/ja.ts',
      'locales/zh': 'src/locales/zh.ts',
      'locales/ko': 'src/locales/ko.ts',
      'locales/fr': 'src/locales/fr.ts',
      'locales/de': 'src/locales/de.ts',
      'locales/es': 'src/locales/es.ts',
      // data sources over OData, REST and GraphQL: gridnova/adapters
      adapters: 'src/adapters/index.ts',
    },
    format: ['esm', 'cjs'],
    dts: true,
    sourcemap: true,
    clean: true,
    target: 'es2020',
  },
  {
    // <script> build for CDN use: window.GridNova
    entry: { 'gridnova.global': 'src/index.ts' },
    format: ['iife'],
    globalName: 'GridNova',
    minify: true,
    sourcemap: true,
    target: 'es2020',
    outExtension: () => ({ js: '.js' }),
  },
]);
