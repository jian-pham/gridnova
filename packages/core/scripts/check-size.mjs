// Bundle size budget (item 102). Bundles a minimal app per entry point with esbuild (as an
// app's bundler would: ES modules, tree-shaken, minified), measures it minified and gzipped,
// and fails when one is over its budget in size-budget.json.
//
//   node scripts/check-size.mjs           check (runs in `pnpm test`)
//   node scripts/check-size.mjs --write   set every budget to the size now plus the margin
//
// The apps import the source (src/), not dist/, so the check needs no build: tsup builds
// dist/ with the same esbuild, and the two measure within a few hundred bytes.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const budgetFile = join(root, 'size-budget.json');
const budget = JSON.parse(readFileSync(budgetFile, 'utf8'));
const write = process.argv.includes('--write');

/** `gridnova/...` in an app's code, to the source file of that entry point. */
const SOURCES = {
  gridnova: 'src/index.ts',
  'gridnova/lite': 'src/lite.ts',
  // not published yet: the future gridnova/core (src/display.ts)
  'gridnova/display': 'src/display.ts',
  'gridnova/modules': 'src/modules/index.ts',
  'gridnova/internal': 'src/internal.ts',
  'gridnova-charts': '../charts/src/index.ts',
};
const sourceOf = (path) =>
  SOURCES[path] ??
  (path.startsWith('gridnova/modules/')
    ? `src/modules/${path.slice('gridnova/modules/'.length)}.ts`
    : path.startsWith('gridnova-planner/')
      ? `../planner/src/${path.slice('gridnova-planner/'.length)}.ts`
      : null);

const resolveGridnova = {
  name: 'gridnova',
  setup(b) {
    b.onResolve({ filter: /^gridnova(-planner|-charts)?(\/|$)/ }, (args) => {
      const src = sourceOf(args.path);
      if (!src) return { errors: [{ text: `no entry point ${args.path}` }] };
      return { path: join(root, src) };
    });
  },
};

async function measure(code) {
  const out = await build({
    stdin: { contents: code, resolveDir: root, loader: 'js' },
    bundle: true,
    minify: true,
    format: 'esm',
    target: 'es2020',
    platform: 'browser',
    write: false,
    logLevel: 'silent',
    plugins: [resolveGridnova],
  });
  const bytes = out.outputFiles[0].contents;
  return { minified: bytes.length, gzip: gzipSync(bytes, { level: 9 }).length };
}

const kb = (n) => `${(n / 1024).toFixed(1)} KB`.padStart(9);
let failed = 0;
for (const entry of budget.entries) {
  const size = await measure(entry.code);
  if (write) {
    const up = (n) => Math.ceil((n * (1 + budget.margin)) / 1024) * 1024;
    entry.maxMinified = up(size.minified);
    entry.maxGzip = up(size.gzip);
  }
  const over = size.minified > entry.maxMinified || size.gzip > entry.maxGzip;
  if (over) failed++;
  console.log(
    `${over ? '✗' : '✓'} ${entry.name.padEnd(40)} ${kb(size.minified)} min ${kb(size.gzip)} gzip` +
      `   (budget ${kb(entry.maxMinified).trim()} / ${kb(entry.maxGzip).trim()})`,
  );
}
if (write) writeFileSync(budgetFile, `${JSON.stringify(budget, null, 2)}\n`);
if (failed) {
  console.error(
    `\n${failed} entry point(s) over budget (packages/core/size-budget.json). If the growth is ` +
      'meant, raise the budget in the same commit and say why.',
  );
  process.exit(1);
}
