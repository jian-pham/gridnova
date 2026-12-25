// Packs every published package with `pnpm pack` (as `pnpm publish` would) and checks the
// tarball: the files package.json points at (main, module, types, exports, …) are in it, plus
// types, README.md and LICENSE, CSS where the package ships CSS, the metadata npm shows
// (repository, homepage, bugs, license, keywords), and no `workspace:` version left.
//
//   node scripts/check-packs.mjs                  check
//   node scripts/check-packs.mjs --publish-dry-run  check, then `npm publish <tarball> --dry-run`
//
// Run after `pnpm build`. Exits 1 on the first package with problems listed.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';

const root = new URL('..', import.meta.url);
const packagesDir = new URL('packages/', root);

/**
 * What each package must ship beyond the common checks: [description, test on the file list
 * and the files' contents by path].
 */
const EXTRA = {
  gridnova: [
    ['the CSS (dist/gridnova.css)', (f) => f.has('dist/gridnova.css')],
    ['the script-tag build', (f) => f.has('dist/gridnova.global.js')],
    ...['ledger', 'paper', 'ticker'].map((t) => [
      `the ${t} theme (dist/themes/${t}.css)`,
      (f) => f.has(`dist/themes/${t}.css`),
    ]),
    ['the adapters entry (dist/adapters.js)', (f) => f.has('dist/adapters.js')],
    // gridnova/adapters is its own entry: the main bundle and the script-tag build leave it out
    [
      'a main bundle without the adapters (odataSource is in index.js or the script build)',
      (_, files) =>
        !['dist/index.js', 'dist/index.cjs', 'dist/gridnova.global.js'].some((p) =>
          files.get(p)?.toString('utf8').includes('odataSource'),
        ),
    ],
  ],
  'gridnova-charts': [['the CSS (dist/style.css)', (f) => f.has('dist/style.css')]],
  'gridnova-planner': [['the CSS (dist/style.css)', (f) => f.has('dist/style.css')]],
  'gridnova-element': [['the script-tag build', (f) => f.has('dist/gridnova-element.global.js')]],
  'gridnova-svelte': [['the component', (f) => f.has('dist/GridNova.svelte')]],
};

const REQUIRED_FIELDS = [
  'name',
  'version',
  'description',
  'license',
  'repository',
  'homepage',
  'bugs',
  'keywords',
];

/** Files and their contents in a .tgz (ustar, as npm and pnpm write it). */
function readTarball(file) {
  const data = gunzipSync(readFileSync(file));
  const files = new Map();
  let offset = 0;
  while (offset + 512 <= data.length) {
    const header = data.subarray(offset, offset + 512);
    const name = header.subarray(0, 100).toString('utf8').replace(/\0.*$/s, '');
    if (!name) break;
    const prefix = header.subarray(345, 500).toString('utf8').replace(/\0.*$/s, '');
    const size = parseInt(header.subarray(124, 136).toString('utf8').trim() || '0', 8);
    const type = String.fromCharCode(header[156] || 48);
    const full = (prefix ? `${prefix}/${name}` : name).replace(/^package\//, '');
    if (type === '0' || type === '\0') {
      files.set(full, data.subarray(offset + 512, offset + 512 + size));
    }
    offset += 512 + Math.ceil(size / 512) * 512;
  }
  return files;
}

/** Every file path a package.json points at (exports leaves included). */
function targets(pkg) {
  const out = new Set();
  for (const key of ['main', 'module', 'types', 'typings', 'svelte', 'unpkg', 'jsdelivr']) {
    if (typeof pkg[key] === 'string') out.add(pkg[key]);
  }
  const walk = (v) => {
    if (typeof v === 'string') out.add(v);
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  walk(pkg.exports);
  return [...out].filter((p) => !p.includes('*')).map((p) => p.replace(/^\.\//, ''));
}

function check(dir, out) {
  const json = execFileSync('pnpm', ['pack', '--json', '--pack-destination', out], {
    cwd: dir,
    encoding: 'utf8',
    shell: process.platform === 'win32', // pnpm is a .cmd file there
  });
  const info = JSON.parse(json.slice(json.indexOf('{')));
  const files = readTarball(info.filename);
  const names = new Set(files.keys());
  const pkg = JSON.parse(files.get('package.json').toString('utf8'));
  const problems = [];
  for (const f of ['README.md', 'LICENSE', 'package.json']) {
    if (!names.has(f)) problems.push(`missing ${f}`);
  }
  for (const t of targets(pkg))
    if (!names.has(t)) problems.push(`package.json points at ${t}, not in the tarball`);
  if (![...names].some((n) => n.endsWith('.d.ts'))) problems.push('no type declarations (.d.ts)');
  for (const field of REQUIRED_FIELDS) {
    const v = pkg[field];
    if (v === undefined || v === '' || (Array.isArray(v) && !v.length))
      problems.push(`package.json has no "${field}"`);
  }
  if (!pkg.exports) problems.push('package.json has no "exports" map');
  const raw = files.get('package.json').toString('utf8');
  if (raw.includes('workspace:')) problems.push('a "workspace:" version is left in package.json');
  for (const [what, test] of EXTRA[pkg.name] ?? [])
    if (!test(names, files)) problems.push(`missing ${what}`);
  return { name: pkg.name, file: info.filename, count: names.size, problems };
}

const publish = process.argv.includes('--publish-dry-run');
const out = mkdtempSync(join(tmpdir(), 'gridnova-pack-'));
let failed = 0;
try {
  for (const entry of readdirSync(packagesDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const dir = new URL(`${entry.name}/`, packagesDir);
    const manifest = JSON.parse(readFileSync(new URL('package.json', dir), 'utf8'));
    if (manifest.private) continue;
    const r = check(dir, out);
    if (r.problems.length) {
      failed++;
      console.error(`✗ ${r.name}`);
      for (const p of r.problems) console.error(`    ${p}`);
      continue;
    }
    console.log(`✓ ${r.name} (${r.count} files)`);
    if (publish) {
      try {
        execFileSync('npm', ['publish', r.file, '--dry-run', '--access', 'public'], {
          stdio: 'pipe',
          shell: process.platform === 'win32', // npm is a .cmd file there
        });
        console.log('  npm publish --dry-run ok');
      } catch (error) {
        failed++;
        console.error(`  npm publish --dry-run failed:\n${error.stderr ?? error.message}`);
      }
    }
  }
} finally {
  rmSync(out, { recursive: true, force: true });
}
if (failed) {
  console.error(`${failed} package(s) with problems`);
  process.exit(1);
}
