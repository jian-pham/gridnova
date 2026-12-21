// The module boundaries of docs/MODULES.md: the core never imports a feature or a module
// entry, and a feature never imports another feature. Imports are read from the source
// text, `import type` included: a feature's type reaches the core through FeatureServices.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const src = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name)) : e.name.endsWith('.ts') ? [join(dir, e.name)] : [],
  );
}

/** Path from src/, with forward slashes. */
const rel = (file: string) => relative(src, file).split(sep).join('/');

/** The relative imports of a file, as paths from src/ (without extension). */
function importsOf(file: string): string[] {
  const text = readFileSync(file, 'utf8');
  const specs = [
    ...text.matchAll(/(?:^|\n)\s*(?:import|export)\b[^'"]*?from\s+'(\.[^']+)'/g),
    ...text.matchAll(/(?:^|\n)\s*import\s+'(\.[^']+)'/g),
    ...text.matchAll(/import\(\s*'(\.[^']+)'\s*\)/g),
    ...text.matchAll(/declare module '(\.[^']+)'/g),
  ].map((m) => m[1]);
  return specs.map((s) => rel(resolve(dirname(file), s)));
}

/** `features/<name>` of a path, or null. */
const featureOf = (path: string) => /^features\/([^/]+)\//.exec(path)?.[1] ?? null;
const isModuleEntry = (path: string) => path === 'modules' || path.startsWith('modules/');
/** Files allowed to bring modules in: the entries that register them. */
const ENTRIES = new Set(['index.ts', 'lite.ts']);

const files = walk(src).map((f) => ({ path: rel(f), imports: importsOf(f) }));

describe('module boundaries', () => {
  it('finds the source files and their imports', () => {
    expect(files.length).toBeGreaterThan(100);
    expect(files.find((f) => f.path === 'core/GridCore.ts')?.imports.length).toBeGreaterThan(10);
  });

  it('the core imports no feature and no module entry', () => {
    const bad = files
      .filter((f) => !featureOf(f.path) && !isModuleEntry(f.path) && !ENTRIES.has(f.path))
      .flatMap((f) =>
        f.imports
          .filter((i) => featureOf(`${i}/`) || featureOf(i) || isModuleEntry(i))
          .map((i) => `${f.path} → ${i}`),
      );
    expect(bad).toEqual([]);
  });

  it('a feature imports no other feature and no module entry', () => {
    const bad = files.flatMap((f) => {
      const own = featureOf(f.path);
      if (!own) return [];
      return f.imports
        .filter((i) => {
          const other = featureOf(i);
          return (other && other !== own) || isModuleEntry(i);
        })
        .map((i) => `${f.path} → ${i}`);
    });
    expect(bad).toEqual([]);
  });

  it('the display grid registers no module', () => {
    const display = files.find((f) => f.path === 'display.ts')!;
    expect(display.imports.filter((i) => isModuleEntry(i) || featureOf(i))).toEqual([]);
  });
});
