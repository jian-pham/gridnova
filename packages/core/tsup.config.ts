import { defineConfig } from 'tsup';

// Each translation is its own entry point, so an app pays only for
// the language it imports: gridnova/locales/<code>.
const entry = {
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
  // data sources over OData, REST and GraphQL: gridnova/adapters
  adapters: 'src/adapters/index.ts',
};

// gridnova/lite: the grid without the heavy features, which are modules of their own
// (gridnova/modules/<name>, or all of them from gridnova/modules). ES modules only: they
// share their code with each other and with `gridnova` through chunks, which a CommonJS
// build cannot do (each file would hold its own grid, and modules would fill another copy's
// registry).
const lightEntry = {
  lite: 'src/lite.ts',
  modules: 'src/modules/index.ts',
  'modules/excel': 'src/modules/excel.ts',
  'modules/pdf': 'src/modules/pdf.ts',
  'modules/word': 'src/modules/word.ts',
  'modules/charts': 'src/modules/charts.ts',
  'modules/pivot': 'src/modules/pivot.ts',
  'modules/formulas': 'src/modules/formulas.ts',
  'modules/formula-engine': 'src/modules/formula-engine.ts',
  'modules/clipboard-html': 'src/modules/clipboard-html.ts',
  'modules/ai': 'src/modules/ai.ts',
  'modules/row-form': 'src/modules/row-form.ts',
  'modules/import': 'src/modules/import.ts',
  'modules/find': 'src/modules/find.ts',
  'modules/export': 'src/modules/export.ts',
  'modules/sheet': 'src/modules/sheet.ts',
  'modules/server-rows': 'src/modules/server-rows.ts',
  'modules/lazy-tree': 'src/modules/lazy-tree.ts',
  'modules/responsive': 'src/modules/responsive.ts',
  'modules/aligned-grids': 'src/modules/aligned-grids.ts',
  'modules/flash': 'src/modules/flash.ts',
  'modules/filter-builder': 'src/modules/filter-builder.ts',
  'modules/column-width': 'src/modules/column-width.ts',
  'modules/note-editor': 'src/modules/note-editor.ts',
  'modules/side-panel': 'src/modules/side-panel.ts',
  'modules/toolbar': 'src/modules/toolbar.ts',
  'modules/group-panel': 'src/modules/group-panel.ts',
  'modules/status-bar': 'src/modules/status-bar.ts',
  'modules/live-viewport': 'src/modules/live-viewport.ts',
  'modules/filter-menu': 'src/modules/filter-menu.ts',
  'modules/editors': 'src/modules/editors.ts',
  'modules/renderers': 'src/modules/renderers.ts',
  'modules/timeline': 'src/modules/timeline.ts',
  'modules/calendar': 'src/modules/calendar.ts',
  'modules/scheduler': 'src/modules/scheduler.ts',
  'modules/kanban': 'src/modules/kanban.ts',
};

export default defineConfig([
  {
    entry: { ...entry, ...lightEntry },
    format: ['esm'],
    dts: true,
    sourcemap: true,
    // no `clean`: each config's declaration build would delete the other's .d.ts / .d.cts;
    // `pnpm build` empties dist first
    target: 'es2020',
  },
  {
    entry,
    format: ['cjs'],
    outExtension: () => ({ js: '.cjs', dts: '.d.cts' }),
    dts: true,
    sourcemap: true,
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
