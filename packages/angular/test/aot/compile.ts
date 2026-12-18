// Vitest global setup: compiles the fixtures in this folder with `ngc` (full AOT, as an app's
// build would) into test/aot/dist, which signals.test.ts imports. The rest of the adapter tests
// run JIT; signal inputs need the compiler, so these cannot.
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export default function compileAot(): void {
  const here = dirname(fileURLToPath(import.meta.url));
  const require = createRequire(import.meta.url);
  const cli = dirname(require.resolve('@angular/compiler-cli/package.json'));
  const ngc = join(cli, 'bundles/src/bin/ngc.js');
  const run = spawnSync(process.execPath, [ngc, '-p', join(here, 'tsconfig.json')], {
    encoding: 'utf8',
  });
  if (run.status !== 0) {
    throw new Error(`ngc failed on test/aot:\n${run.stdout}${run.stderr}`);
  }
}
