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
      'locales/pt-BR': 'src/locales/pt-BR.ts',
      'locales/it': 'src/locales/it.ts',
      'locales/nl': 'src/locales/nl.ts',
      'locales/pl': 'src/locales/pl.ts',
      'locales/ru': 'src/locales/ru.ts',
      'locales/tr': 'src/locales/tr.ts',
      'locales/id': 'src/locales/id.ts',
      'locales/th': 'src/locales/th.ts',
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
