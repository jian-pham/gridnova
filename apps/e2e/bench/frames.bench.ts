import { writeFileSync } from 'node:fs';
import { test, type Page } from '@playwright/test';

// Frame times while the grid scrolls in Chromium, one step per frame. The page (bench/page)
// builds the rows and the grid; this drives it and reads Chromium's own counters of script,
// style and layout time. ROWS and COLS set the size (default 1,000,000 × 6).

const ROWS = Number(process.env.ROWS ?? 1_000_000);
const FRAMES = Number(process.env.FRAMES ?? 300);

interface Result {
  case: string;
  frames: number;
  'median ms': number;
  'p95 ms': number;
  'max ms': number;
  'dropped (> 25 ms)': number;
  'blank frames': number;
  'script ms/frame': number;
  'layout+style ms/frame': number;
}

const results: Result[] = [];
const setup: Record<string, number> = {};

async function run(page: Page, name: string, kind: string): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  const metric = async () => {
    const { metrics } = await cdp.send('Performance.getMetrics');
    const get = (n: string) => (metrics.find((m) => m.name === n)?.value ?? 0) * 1000;
    return {
      script: get('ScriptDuration'),
      layout: get('LayoutDuration') + get('RecalcStyleDuration'),
    };
  };
  // one short run first, so the code is warm
  await page.evaluate((k) => (window as any).bench.scroll(k, 30), kind);
  const before = await metric();
  const { gaps, misses } = await page.evaluate(([k, n]) => (window as any).bench.scroll(k, n), [
    kind,
    FRAMES,
  ] as const);
  const after = await metric();
  const sorted = [...gaps].sort((a: number, b: number) => a - b);
  const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
  const r1 = (v: number) => Math.round(v * 10) / 10;
  results.push({
    case: name,
    frames: gaps.length,
    'median ms': r1(at(0.5)),
    'p95 ms': r1(at(0.95)),
    'max ms': r1(sorted[sorted.length - 1]),
    // a frame that took more than one and a half display frames (60 Hz): one was skipped
    'dropped (> 25 ms)': gaps.filter((g: number) => g > 25).length,
    'blank frames': misses,
    'script ms/frame': r1((after.script - before.script) / gaps.length),
    'layout+style ms/frame': r1((after.layout - before.layout) / gaps.length),
  });
}

test('scroll frame times', async ({ page }) => {
  await page.goto(`/__bench/index.html?rows=${ROWS}`);
  await page.waitForFunction(() => (window as any).benchReady, null, { timeout: 240_000 });
  Object.assign(
    setup,
    await page.evaluate(() => ({
      rows: (window as any).bench.rows,
      'make rows ms': Math.round((window as any).bench.dataMs),
      'create grid ms': Math.round((window as any).bench.createMs),
    })),
  );
  await run(page, 'smooth (100 px a frame)', 'smooth');
  await run(page, 'fling (3,000 px a frame)', 'fling');
  await run(page, 'jump (random place each frame)', 'jump');
  await page.goto(`/__bench/index.html?rows=${ROWS}&cols=40`);
  await page.waitForFunction(() => (window as any).benchReady, null, { timeout: 240_000 });
  await run(page, 'sideways, 40 columns (120 px a frame)', 'sideways');
});

test.afterAll(() => {
  console.log(`\nsetup: ${JSON.stringify(setup)}`);
  console.table(results);
  if (process.env.BENCH_OUT)
    writeFileSync(process.env.BENCH_OUT, JSON.stringify({ setup, results }, null, 2));
});
