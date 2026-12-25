// Public API report: one file per entry point under api/, written by API Extractor from the
// built declarations (dist/*.d.ts). The reports are committed, so a change to what users can
// import shows up in the diff of the pull request that makes it.
//
//   node scripts/check-api.mjs           check: fails when a report is out of date (CI)
//   node scripts/check-api.mjs --write   rewrite the reports after a deliberate change
//
// Works on the package it is run in (`pnpm api` of gridnova and gridnova-planner). Needs
// `pnpm build` first. Removing or changing anything in a report breaks apps that use it:
// that needs a major changeset, or a deprecation instead (see docs/MODULES.md, "Versions").
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Extractor, ExtractorConfig } from '@microsoft/api-extractor';

const root = process.cwd();
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const write = process.argv.includes('--write');
const reportFolder = join(root, 'api');
const tempFolder = join(tmpdir(), `${pkg.name}-api-report`);
rmSync(tempFolder, { recursive: true, force: true });
mkdirSync(reportFolder, { recursive: true });
mkdirSync(tempFolder, { recursive: true });

/** Every entry point with types in package.json's exports: `.` → index, `./lite` → lite… */
const entries = [];
for (const [path, target] of Object.entries(pkg.exports)) {
  // for the other packages of this repository, not an API users can build on
  if (path === './internal') continue;
  const types = target?.import?.types ?? target?.types;
  if (typeof types !== 'string' || !types.endsWith('.d.ts')) continue;
  const name = path === '.' ? pkg.name : `${pkg.name}${path.slice(1).replaceAll('/', '.')}`;
  entries.push({ name, dts: join(root, types) });
}

let failed = 0;
for (const { name, dts } of entries) {
  if (!existsSync(dts)) {
    console.error(`✗ ${name}: ${dts} is missing. Run pnpm build first.`);
    process.exit(1);
  }
  const config = ExtractorConfig.prepare({
    configObject: {
      projectFolder: root,
      mainEntryPointFilePath: dts,
      compiler: {
        overrideTsconfig: {
          compilerOptions: {
            target: 'ES2020',
            module: 'ESNext',
            moduleResolution: 'Bundler',
            lib: ['ES2022', 'DOM', 'DOM.Iterable'],
            strict: true,
            skipLibCheck: true,
            types: [],
          },
          files: [dts],
        },
      },
      apiReport: {
        enabled: true,
        reportFolder,
        reportTempFolder: tempFolder,
        reportFileName: name,
      },
      docModel: { enabled: false },
      dtsRollup: { enabled: false },
      tsdocMetadata: { enabled: false },
      newlineKind: 'lf',
      messages: {
        compilerMessageReporting: { default: { logLevel: 'warning' } },
        extractorMessageReporting: {
          default: { logLevel: 'warning' },
          // gridnova does not tag releases (@public / @beta): everything exported is public
          'ae-missing-release-tag': { logLevel: 'none' },
          // every member has a comment (apps/storybook/test/api-docs.test.ts checks it); this rule
          // also wants TSDoc details the comments do not use
          'ae-undocumented': { logLevel: 'none' },
          // a public type that is not exported by name: listed in the report, not an error
          'ae-forgotten-export': { logLevel: 'none', addToApiReportFile: true },
        },
        tsdocMessageReporting: { default: { logLevel: 'none' } },
      },
    },
    configObjectFullPath: undefined,
    packageJsonFullPath: join(root, 'package.json'),
  });
  const result = Extractor.invoke(config, {
    localBuild: write,
    messageCallback(message) {
      // API Extractor's own notices (compiler version, report written…): the summary says it
      if (message.messageId.startsWith('console-')) message.handled = true;
    },
  });
  const changed = result.apiReportChanged;
  if (!result.succeeded || (changed && !write)) failed++;
  console.log(`${changed ? (write ? '✎' : '✗') : '✓'} ${name}`);
}
rmSync(tempFolder, { recursive: true, force: true });

if (failed) {
  console.error(
    `\n${failed} API report(s) out of date: the public API changed. If the change is meant, ` +
      'run `pnpm api:update` and commit the reports in api/. Anything removed or changed ' +
      'in them needs a major changeset (or a deprecation instead).',
  );
  process.exit(1);
}
